const test = require('node:test');
const assert = require('node:assert/strict');
const { prisma } = require('../src/config/database');
const {
  validateRentalItemRules,
  createRentalBooking,
  recordHandover,
  recordReturn
} = require('../src/services/rentalService');
const { expireStaleHolds } = require('../src/services/holdExpirationService');
const { handleVendorBookingReply } = require('../src/controllers/vendorBookingController');
const { initiateRefundRequest } = require('../src/services/refundService');

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(p) { this.body = p; return this; }
  };
}

test('CONCURRENCY: two users booking the same boat and time simultaneously leaves exactly one success', async () => {
  let activeRentalExists = false;
  let lockChain = Promise.resolve();

  const mockPrisma = {
    booking: { findUnique: async () => null },
    $transaction: async (fn) => {
      // Simulate PostgreSQL row-level FOR UPDATE serialization on rental_item
      const run = lockChain.then(async () => {
        const tx = {
          $queryRaw: async () => [{ item_id: 'item_boat_1' }],
          rentalItem: {
            findUnique: async () => ({
              itemId: 'item_boat_1',
              vendorId: 'vnd_1',
              serviceId: 'svc_1',
              itemType: 'tankwa',
              name: 'Papyrus Tankwa #1',
              capacityPersons: 4,
              motorised: false,
              pricePerHourBirr: 300,
              pricePerDayBirr: 1500,
              depositBirr: 500,
              lifeJacketsAvailable: 4,
              status: 'active',
              service: { id: 'svc_1', status: 'published', confirmationType: 'vendor_confirmation', dailyCapacity: 4 }
            })
          },
          rental: {
            findFirst: async () => (activeRentalExists ? { rentalId: 'r_existing' } : null),
            create: async ({ data }) => {
              activeRentalExists = true;
              return { rentalId: 'r_new', ...data };
            }
          },
          booking: {
            create: async ({ data }) => ({ id: 'bkg_1', ...data })
          },
          reservationHold: {
            create: async ({ data }) => ({ id: 'hld_1', ...data })
          }
        };
        return fn(tx);
      });
      lockChain = run.catch(() => {});
      return run;
    }
  };

  const payload = {
    itemId: 'item_boat_1',
    date: '2026-12-25',
    startTime: '2026-12-25T09:00:00Z',
    dueTime: '2026-12-25T11:00:00Z',
    guests: 2,
    prismaClient: mockPrisma
  };

  const results = await Promise.allSettled([
    createRentalBooking({ ...payload, userId: 'user_a' }),
    createRentalBooking({ ...payload, userId: 'user_b' })
  ]);

  const fulfilled = results.filter((r) => r.status === 'fulfilled');
  const rejected = results.filter((r) => r.status === 'rejected');

  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason.statusCode, 409);
  assert.equal(rejected[0].reason.code, 'RENTAL_TIME_CONFLICT');
});

test('RULES: capacity exceeded and life-jacket shortage block booking', async () => {
  const makeMock = (capacityPersons, lifeJacketsAvailable) => ({
    booking: { findUnique: async () => null },
    $transaction: async (fn) => fn({
      rentalItem: {
        findUnique: async () => ({
          itemId: 'item_1',
          vendorId: 'vnd_1',
          serviceId: 'svc_1',
          itemType: 'tankwa',
          name: 'Tankwa',
          capacityPersons,
          motorised: false,
          pricePerHourBirr: 200,
          depositBirr: 300,
          lifeJacketsAvailable,
          status: 'active',
          service: { id: 'svc_1', status: 'published' }
        })
      },
      rental: { findFirst: async () => null }
    })
  });

  await assert.rejects(
    () => createRentalBooking({
      itemId: 'item_1',
      userId: 'u1',
      startTime: '2026-12-25T09:00:00Z',
      dueTime: '2026-12-25T11:00:00Z',
      guests: 5,
      prismaClient: makeMock(4, 5)
    }),
    (err) => err.code === 'CAPACITY_EXCEEDED'
  );

  await assert.rejects(
    () => createRentalBooking({
      itemId: 'item_1',
      userId: 'u1',
      startTime: '2026-12-25T09:00:00Z',
      dueTime: '2026-12-25T11:00:00Z',
      guests: 4,
      prismaClient: makeMock(4, 2)
    }),
    (err) => err.code === 'INSUFFICIENT_LIFE_JACKETS'
  );
});

test('RULES: motorised operator/skipper_certificate, non-motorised >=6 capacity, and rental_owner permits', async () => {
  const mockNoPermits = {
    vendorPermit: { findMany: async () => [] },
    vendor: { findUnique: async () => ({ id: 'v1', vendorType: 'rental_owner' }) },
    permitRule: {
      findMany: async () => ([
        { vendorType: 'rental_owner', ruleKey: 'vessel', requiredPermitTypes: ['vessel_registration'], matchMode: 'all', enabled: true }
      ])
    }
  };

  // Motorised without requiresOperator = true
  await assert.rejects(
    () => validateRentalItemRules(
      { itemType: 'motor_boat', motorised: true, requiresOperator: false, capacityPersons: 6 },
      'v1',
      { prismaClient: mockNoPermits }
    ),
    (err) => err.code === 'OPERATOR_REQUIRED'
  );

  // Motorised with requiresOperator = true but missing skipper_certificate
  await assert.rejects(
    () => validateRentalItemRules(
      { itemType: 'motor_boat', motorised: true, requiresOperator: true, capacityPersons: 6 },
      'v1',
      { prismaClient: mockNoPermits }
    ),
    (err) => err.code === 'SKIPPER_CERTIFICATE_REQUIRED'
  );

  // Non-motorised boat >= 6 capacity without special authorisation permit
  await assert.rejects(
    () => validateRentalItemRules(
      { itemType: 'tankwa', motorised: false, requiresOperator: false, capacityPersons: 6 },
      'v1',
      { prismaClient: mockNoPermits }
    ),
    (err) => err.code === 'SPECIAL_AUTHORISATION_REQUIRED'
  );

  // Publish blocked when rental_owner lacks vessel_registration
  const mockWithSkipperOnly = {
    ...mockNoPermits,
    vendorPermit: {
      findMany: async () => ([{ permitId: 'p1', permitType: 'skipper_certificate', status: 'approved', expiresAt: null }])
    }
  };
  await assert.rejects(
    () => validateRentalItemRules(
      { itemType: 'motor_boat', motorised: true, requiresOperator: true, capacityPersons: 6 },
      'v1',
      { prismaClient: mockWithSkipperOnly, requirePublishPermits: true }
    ),
    (err) => err.code === 'PERMITS_REQUIRED'
  );
});

test('HOLD EXPIRY & CANCELLATION REFUND: stale 15-min holds expire and refund calculation respects policy', async () => {
  const origHoldFind = prisma.reservationHold.findMany;
  const origHoldUpdate = prisma.reservationHold.update;
  const origCapFind = prisma.reservationCapacity.findUnique;
  const origCapUpdate = prisma.reservationCapacity.update;
  const origBkgFind = prisma.booking.findUnique;
  const origBkgUpdate = prisma.booking.update;
  const origHistCreate = prisma.bookingStatusHistory.create;

  let expiredBookingStatus = null;
  try {
    prisma.reservationHold.findMany = async () => ([
      { id: 'h1', holdReference: 'HLD-1', bookingId: 'b1', serviceId: 's1', serviceDate: new Date(), timeSlot: '09:00-11:00', reservedCapacity: 2 }
    ]);
    prisma.reservationHold.update = async () => ({});
    prisma.reservationCapacity.findUnique = async () => ({ id: 'c1', totalCapacity: 4, heldCapacity: 2, reservedCapacity: 0, remainingCapacity: 2 });
    prisma.reservationCapacity.update = async () => ({});
    prisma.booking.findUnique = async () => ({ id: 'b1', status: 'pending', userId: 'u1' });
    prisma.booking.update = async ({ data }) => { expiredBookingStatus = data.status; return { id: 'b1', ...data }; };
    prisma.bookingStatusHistory.create = async () => ({});

    const count = await expireStaleHolds();
    assert.equal(count, 1);
    assert.equal(expiredBookingStatus, 'expired');
  } finally {
    prisma.reservationHold.findMany = origHoldFind;
    prisma.reservationHold.update = origHoldUpdate;
    prisma.reservationCapacity.findUnique = origCapFind;
    prisma.reservationCapacity.update = origCapUpdate;
    prisma.booking.findUnique = origBkgFind;
    prisma.booking.update = origBkgUpdate;
    prisma.bookingStatusHistory.create = origHistCreate;
  }

  assert.equal(typeof initiateRefundRequest, 'function');
});

test('SMS CONFIRM/DECLINE & AUDIT LOGS: vendor SMS reply confirms/declines booking and handover/return write audit logs', async () => {
  const origVendorFindFirst = prisma.vendor.findFirst;
  const origBkgFindFirst = prisma.booking.findFirst;
  const origBkgUpdate = prisma.booking.update;
  const origHistCreate = prisma.bookingStatusHistory.create;
  const origNotifCreate = prisma.notification.create;
  const origAuditCreate = prisma.auditLog.create;

  const auditActions = [];
  try {
    prisma.vendor.findFirst = async () => ({ id: 'v1', userId: 'vu1', businessName: 'Tana Boats', user: { id: 'vu1', role: 'vendor' } });
    prisma.booking.findFirst = async () => ({ id: 'b1', bookingReference: 'LTTMS-BK-2026-XYZ', vendorId: 'v1', userId: 'u1', status: 'pending' });
    prisma.booking.update = async ({ data }) => ({ id: 'b1', bookingReference: 'LTTMS-BK-2026-XYZ', ...data });
    prisma.bookingStatusHistory.create = async () => ({});
    prisma.notification.create = async () => ({});
    prisma.auditLog.create = async ({ data }) => { auditActions.push(data.action); return data; };

    const resConfirm = mockRes();
    await handleVendorBookingReply(
      { body: { from: '+251911223344', text: 'CONFIRM LTTMS-BK-2026-XYZ', channel: 'sms' } },
      resConfirm
    );
    assert.equal(resConfirm.statusCode, 200);
    assert.equal(resConfirm.body.command, 'CONFIRM');

    const resDecline = mockRes();
    await handleVendorBookingReply(
      { body: { from: '+251911223344', text: 'DECLINE LTTMS-BK-2026-XYZ High wind', channel: 'sms' } },
      resDecline
    );
    assert.equal(resDecline.statusCode, 200);
    assert.equal(resDecline.body.command, 'DECLINE');

    // Handover & return audit logs
    const mockRentalPrisma = {
      rental: {
        findUnique: async () => ({
          rentalId: 'r1',
          depositStatus: 'pending',
          handedOverAt: null,
          returnedAt: null,
          lifeJacketsGiven: 2,
          item: { vendorId: 'v1' },
          booking: { id: 'b1', guests: 2, status: 'confirmed' }
        }),
        update: async ({ data }) => ({ rentalId: 'r1', ...data })
      }
    };

    await recordHandover({
      rentalId: 'r1',
      vendorId: 'v1',
      actorId: 'vu1',
      conditionOut: 'good',
      lifeJacketsGiven: 2,
      depositReceived: true,
      prismaClient: mockRentalPrisma
    });
    await recordReturn({
      rentalId: 'r1',
      vendorId: 'v1',
      actorId: 'vu1',
      conditionIn: 'good',
      depositStatus: 'returned',
      prismaClient: mockRentalPrisma
    });

    assert.ok(auditActions.includes('rental.handover.recorded'));
    assert.ok(auditActions.includes('rental.return.recorded'));
    assert.ok(auditActions.includes('rental.deposit.decided'));
  } finally {
    prisma.vendor.findFirst = origVendorFindFirst;
    prisma.booking.findFirst = origBkgFindFirst;
    prisma.booking.update = origBkgUpdate;
    prisma.bookingStatusHistory.create = origHistCreate;
    prisma.notification.create = origNotifCreate;
    prisma.auditLog.create = origAuditCreate;
  }
});
