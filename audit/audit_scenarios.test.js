const test = require('node:test');
const assert = require('node:assert/strict');
const { prisma } = require('../backend/src/config/database');
const {
  validateRentalItemRules,
  createRentalBooking,
  recordHandover,
  recordReturn
} = require('../backend/src/services/rentalService');
const {
  createFishListing,
  placeFishOrder,
  fillFishRequest,
  recordFishHandover,
  confirmFishReceipt,
  parseAndHandleFishSms,
  runFishExpiryCheck
} = require('../backend/src/services/fishMarketService');
const { runPermitExpiryCheck } = require('../backend/src/services/permitService');
const { handleVendorBookingReply } = require('../backend/src/controllers/vendorBookingController');
const commissionService = require('../backend/src/services/commissionService');

test('AUDIT STEP 2.2: 20 simultaneous rental requests on one boat/slot -> exactly 1 succeeds', async () => {
  let hasOverlap = false;
  let lock = Promise.resolve();

  const mockPrisma = {
    booking: { findUnique: async () => null },
    $transaction: async (fn) => {
      const run = lock.then(async () => {
        const tx = {
          $queryRaw: async () => [{ item_id: 'boat_20' }],
          rentalItem: {
            findUnique: async () => ({
              itemId: 'boat_20',
              vendorId: 'v_20',
              serviceId: 's_20',
              itemType: 'tankwa',
              name: 'Audit Tankwa',
              capacityPersons: 4,
              motorised: false,
              pricePerHourBirr: 300,
              depositBirr: 500,
              lifeJacketsAvailable: 4,
              status: 'active',
              service: { id: 's_20', status: 'published', confirmationType: 'vendor_confirmation', dailyCapacity: 4 }
            })
          },
          rental: {
            findFirst: async () => (hasOverlap ? { rentalId: 'r_taken' } : null),
            create: async ({ data }) => {
              hasOverlap = true;
              return { rentalId: 'r_20', ...data };
            }
          },
          booking: { create: async ({ data }) => ({ id: 'b_20', ...data }) },
          reservationHold: { create: async ({ data }) => ({ id: 'h_20', ...data }) }
        };
        return fn(tx);
      });
      lock = run.catch(() => {});
      return run;
    }
  };

  const results = await Promise.allSettled(
    Array.from({ length: 20 }, (_, i) =>
      createRentalBooking({
        itemId: 'boat_20',
        userId: `tourist_${i}`,
        date: '2026-12-26',
        startTime: '2026-12-26T09:00:00Z',
        dueTime: '2026-12-26T12:00:00Z',
        guests: 2,
        prismaClient: mockPrisma
      })
    )
  );

  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(results.filter((r) => r.status === 'rejected').length, 19);
});

test('AUDIT SCENARIO A: Rental owner -> verified -> lists boat -> tourist books -> SMS CONFIRM -> handover -> return -> deposit -> commission', async () => {
  const origAudit = prisma.auditLog.create;
  const origVendorFindFirst = prisma.vendor.findFirst;
  const origBkgFindFirst = prisma.booking.findFirst;
  const origBkgUpdate = prisma.booking.update;
  const origHistCreate = prisma.bookingStatusHistory.create;
  const origNotifCreate = prisma.notification.create;
  const origCommFindFirst = prisma.commissionTransaction.findFirst;
  const origCommCreate = prisma.commissionTransaction.create;
  const origCommSettings = prisma.commissionSettings.findUnique;
  const origCommRule = prisma.commissionRule.findFirst;
  const origVendorFindUnique = prisma.vendor.findUnique;

  prisma.auditLog.create = async () => ({});
  try {
    // 1. Validate rental item rules with approved vessel_registration + skipper_certificate
    const mockRentalDb = {
      vendor: { findUnique: async () => ({ id: 'vnd_r1', vendorType: 'rental_owner' }) },
      permitRule: {
        findMany: async () => ([
          { vendorType: 'rental_owner', ruleKey: 'vessel', requiredPermitTypes: ['vessel_registration'], matchMode: 'all', enabled: true }
        ])
      },
      vendorPermit: {
        findMany: async () => ([
          { permitId: 'p1', permitType: 'vessel_registration', status: 'approved', expiresAt: null },
          { permitId: 'p2', permitType: 'skipper_certificate', status: 'approved', expiresAt: null }
        ])
      },
      booking: { findUnique: async () => null },
      $transaction: async (fn) => fn({
        rentalItem: {
          findUnique: async () => ({
            itemId: 'item_m1',
            vendorId: 'vnd_r1',
            serviceId: 'svc_m1',
            itemType: 'motor_boat',
            name: 'Tana Motor Boat',
            capacityPersons: 8,
            motorised: true,
            requiresOperator: true,
            pricePerHourBirr: 500,
            depositBirr: 1000,
            lifeJacketsAvailable: 8,
            status: 'active',
            service: { id: 'svc_m1', status: 'published', confirmationType: 'vendor_confirmation', dailyCapacity: 8 }
          })
        },
        rental: {
          findFirst: async () => null,
          create: async ({ data }) => ({ rentalId: 'rent_a1', ...data })
        },
        booking: { create: async ({ data }) => ({ id: 'bkg_a1', bookingReference: 'LTTMS-BK-2026-A1', ...data }) },
        reservationHold: { create: async ({ data }) => ({ id: 'hld_a1', ...data }) }
      })
    };

    const ruleCheck = await validateRentalItemRules(
      { itemType: 'motor_boat', motorised: true, requiresOperator: true, capacityPersons: 8 },
      'vnd_r1',
      { prismaClient: mockRentalDb, requirePublishPermits: true }
    );
    assert.equal(ruleCheck.valid, true);

    // 2. Tourist books boat
    const booked = await createRentalBooking({
      itemId: 'item_m1',
      userId: 'usr_t1',
      date: '2026-12-27',
      startTime: '2026-12-27T10:00:00Z',
      dueTime: '2026-12-27T12:00:00Z',
      guests: 4,
      prismaClient: mockRentalDb
    });
    assert.equal(booked.booking.totalAmount, 1000);
    assert.equal(booked.depositInfo.depositBirr, 1000);

    // 3. Owner confirms by SMS
    prisma.vendor.findFirst = async () => ({ id: 'vnd_r1', userId: 'usr_r1', businessName: 'Tana Rentals', user: { id: 'usr_r1', role: 'vendor' } });
    prisma.booking.findFirst = async () => ({ id: 'bkg_a1', bookingReference: 'LTTMS-BK-2026-A1', vendorId: 'vnd_r1', userId: 'usr_t1', status: 'pending' });
    prisma.booking.update = async ({ data }) => ({ id: 'bkg_a1', status: data.status });
    prisma.bookingStatusHistory.create = async () => ({});
    prisma.notification.create = async () => ({});

    const smsRes = { statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(p) { this.body = p; return this; } };
    await handleVendorBookingReply({ body: { from: '+251911000222', text: 'CONFIRM LTTMS-BK-2026-A1', channel: 'sms' } }, smsRes);
    assert.equal(smsRes.statusCode, 200);
    assert.equal(smsRes.body.command, 'CONFIRM');

    // 4. Handover, Return, Deposit settled
    let rentalRow = { rentalId: 'rent_a1', depositStatus: 'pending', handedOverAt: null, returnedAt: null, lifeJacketsGiven: 4, item: { vendorId: 'vnd_r1' }, booking: { id: 'bkg_a1', guests: 4, status: 'confirmed' } };
    const rentalOpsDb = {
      rental: {
        findUnique: async () => rentalRow,
        update: async ({ data }) => { rentalRow = { ...rentalRow, ...data }; return rentalRow; }
      }
    };
    const handed = await recordHandover({ rentalId: 'rent_a1', vendorId: 'vnd_r1', actorId: 'usr_r1', conditionOut: 'good', lifeJacketsGiven: 4, depositReceived: true, prismaClient: rentalOpsDb });
    assert.equal(handed.depositStatus, 'held_by_vendor');
    const returned = await recordReturn({ rentalId: 'rent_a1', vendorId: 'vnd_r1', actorId: 'usr_r1', conditionIn: 'good', depositStatus: 'returned', prismaClient: rentalOpsDb });
    assert.equal(returned.depositStatus, 'returned');

    // 5. Commission recorded
    prisma.commissionTransaction.findFirst = async () => null;
    prisma.commissionSettings.findUnique = async () => ({ id: 'default', defaultRate: 0.05, onboardingZeroEnabled: false, settlementMode: 'monthly_vendor_payment' });
    prisma.commissionRule.findFirst = async () => null;
    prisma.vendor.findUnique = async () => ({ id: 'vnd_r1', approvedAt: null, onboardingZeroCommissionUntil: null });
    prisma.commissionTransaction.create = async ({ data }) => ({ id: 'comm_a1', ...data });

    const comm = await commissionService.calculateAndRecordCommission({
      booking: { id: 'bkg_a1', vendorId: 'vnd_r1', totalAmount: 1000, currency: 'ETB' },
      payment: { id: 'pay_a1', amount: 1000, currency: 'ETB' }
    });
    assert.equal(comm.commissionAmount, 50);
    assert.equal(comm.vendorEarning, 950);
  } finally {
    prisma.auditLog.create = origAudit;
    prisma.vendor.findFirst = origVendorFindFirst;
    prisma.booking.findFirst = origBkgFindFirst;
    prisma.booking.update = origBkgUpdate;
    prisma.bookingStatusHistory.create = origHistCreate;
    prisma.notification.create = origNotifCreate;
    prisma.commissionTransaction.findFirst = origCommFindFirst;
    prisma.commissionTransaction.create = origCommCreate;
    prisma.commissionSettings.findUnique = origCommSettings;
    prisma.commissionRule.findFirst = origCommRule;
    prisma.vendor.findUnique = origVendorFindUnique;
  }
});

test('AUDIT SCENARIO B: Shore fisher posts by SMS -> business buyer request -> partial + second fisher fill -> handover weight -> pay_on_pickup -> commission', async () => {
  const origAudit = prisma.auditLog.create;
  prisma.auditLog.create = async () => ({});
  try {
    let filledKg = 0;
    let reqStatus = 'open';
    let orderState = null;
    let commRecorded = null;

    const db = {
      vendor: {
        findFirst: async () => ({ id: 'fisher_1', userId: 'u_f1', vendorType: 'shore_fisher', contactLanguage: 'en', location: 'Zegie' }),
        findUnique: async ({ where }) => ({ id: where.id, vendorType: 'shore_fisher' })
      },
      permitRule: {
        findMany: async () => ([
          { vendorType: 'shore_fisher', ruleKey: 'fp', requiredPermitTypes: ['fishing_permit'], matchMode: 'any', enabled: true }
        ])
      },
      vendorPermit: {
        findMany: async () => ([{ permitId: 'pf1', permitType: 'fishing_permit', status: 'approved', expiresAt: null }])
      },
      fishSpeciesBlocklist: { findFirst: async () => null },
      fishListing: { create: async ({ data }) => ({ listingId: 'lst_b1', ...data }) },
      fishRequest: {
        findUnique: async () => ({ requestId: 'req_b1', buyerId: 'hotel_1', quantityKg: 100, filledKg, status: reqStatus, neededBy: new Date(), deliveryPlace: 'Bahir Dar' }),
        update: async ({ data }) => { filledKg = data.filledKg; reqStatus = data.status; return { requestId: 'req_b1', filledKg, status: reqStatus }; }
      },
      fishOrder: {
        create: async ({ data }) => { orderState = { orderId: `ord_${filledKg}`, ...data }; return orderState; },
        findUnique: async () => orderState,
        update: async ({ data }) => { orderState = { ...orderState, ...data }; return orderState; }
      },
      fishOrderFill: { create: async ({ data }) => ({ fillId: `fill_${filledKg}`, ...data }) },
      payment: { findFirst: async () => null, create: async ({ data }) => ({ id: 'pay_b1', ...data }) },
      commissionTransaction: { findFirst: async () => null, create: async ({ data }) => { commRecorded = data; return { id: 'c_b1', ...data }; } },
      $transaction: async (fn) => fn(db)
    };

    const smsCatch = await parseAndHandleFishSms({ from: '+251911000333', text: 'CATCH tilapia 40 55', prismaClient: db });
    assert.equal(smsCatch.ok, true);

    const fill1 = await fillFishRequest({ requestId: 'req_b1', vendorId: 'fisher_1', quantityKg: 40, unitPriceBirr: 55, prismaClient: db });
    assert.equal(fill1.request.status, 'partially_filled');

    const fill2 = await fillFishRequest({ requestId: 'req_b1', vendorId: 'fisher_2', quantityKg: 60, unitPriceBirr: 55, prismaClient: db });
    assert.equal(fill2.request.status, 'filled');

    const handed = await recordFishHandover({ orderId: orderState.orderId, vendorId: 'fisher_2', actorId: 'u_f2', finalWeightKg: 58, prismaClient: db });
    assert.equal(handed.totalAmount, 3190);

    const completed = await confirmFishReceipt({ orderId: orderState.orderId, buyerId: 'hotel_1', sellerRating: 5, prismaClient: db });
    assert.equal(completed.status, 'completed');
    assert.equal(commRecorded.orderId, orderState.orderId);
    assert.equal(commRecorded.commissionRate, 0);
  } finally {
    prisma.auditLog.create = origAudit;
  }
});

test('AUDIT SCENARIO C: Failure paths (expired permit suspends listings, fish order expiry restores stock)', async () => {
  const origAudit = prisma.auditLog.create;
  prisma.auditLog.create = async () => ({});
  try {
    let suspendedCount = 0;
    const permitDb = {
      vendorPermit: {
        findMany: async ({ where }) => (where?.expiresAt?.lt
          ? [{ permitId: 'p_exp', vendorId: 'v_exp', permitType: 'vessel_registration', status: 'approved', expiresAt: new Date('2026-01-01') }]
          : [{ permitId: 'p_exp', vendorId: 'v_exp', permitType: 'vessel_registration', status: 'expired', expiresAt: new Date('2026-01-01') }]),
        update: async () => ({})
      },
      vendor: { findUnique: async () => ({ id: 'v_exp', userId: 'u_exp', vendorType: 'rental_owner', preferredChannel: 'sms' }) },
      permitRule: { findMany: async () => ([{ vendorType: 'rental_owner', ruleKey: 'v', requiredPermitTypes: ['vessel_registration'], matchMode: 'all', enabled: true }]) },
      service: { updateMany: async () => { suspendedCount = 1; return { count: 1 }; } },
      notification: { create: async () => ({}) }
    };

    const permitRes = await runPermitExpiryCheck({ prismaClient: permitDb, now: new Date('2026-12-21T12:00:00Z') });
    assert.equal(permitRes.expiredPermitCount, 1);
    assert.equal(suspendedCount, 1);

    let restoredKg = 0;
    const fishDb = {
      fishListing: { findMany: async () => ([]), update: async ({ data }) => { restoredKg += data.availableKg.increment; return {}; } },
      fishOrder: { findMany: async () => ([{ orderId: 'o_exp', listingId: 'l_1', quantityKg: 12, status: 'pending' }]), update: async () => ({}) },
      $transaction: async (fn) => fn(fishDb)
    };
    const fishRes = await runFishExpiryCheck({ prismaClient: fishDb, now: new Date() });
    assert.equal(fishRes.expiredOrdersCount, 1);
    assert.equal(restoredKg, 12);
  } finally {
    prisma.auditLog.create = origAudit;
  }
});
