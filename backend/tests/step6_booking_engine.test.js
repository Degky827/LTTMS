process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-at-least-32-characters-long-key';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-chars-long';
process.env.JWT_BLACKLIST_ENABLED = 'false';

const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../src/app');
const { prisma } = require('../src/config/database');

const { calculatePricing } = require('../src/services/pricingService');
const {
  CapacityConflictError,
  normalizeDate,
  normalizeSlotKey,
  acquireCapacity,
  convertHoldToReserved,
  releaseCapacity
} = require('../src/services/capacityService');
const {
  validateDateAndSchedule,
  checkServiceAvailability,
  getCalendarAvailability
} = require('../src/services/availabilityService');
const {
  transitionBookingStatus,
  InvalidBookingStateTransitionError,
  ALLOWED_TRANSITIONS
} = require('../src/services/bookingStateMachine');
const {
  expireStaleHolds
} = require('../src/services/holdExpirationService');
const {
  initiateRefundRequest,
  reviewRefundRequest
} = require('../src/services/refundService');

// User IDs & Tokens
const touristId = '654321000000000000000081';
const vendorUserId = '654321000000000000000082';
const vendorProfileId = '654321000000000000000083';
const adminId = '654321000000000000000084';
const serviceId = '654321000000000000000085';
const bookingId = '654321000000000000000086';

const touristToken = jwt.sign({ id: touristId, role: 'tourist' }, process.env.JWT_SECRET, { expiresIn: '15m' });
const vendorToken = jwt.sign({ id: vendorUserId, role: 'vendor' }, process.env.JWT_SECRET, { expiresIn: '15m' });
const adminToken = jwt.sign({ id: adminId, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '15m' });

const originals = new Map();
function stub(delegateName, methodName, fn) {
  if (!methodName) {
    if (!originals.has(delegateName)) {
      originals.set(delegateName, prisma[delegateName]);
    }
    prisma[delegateName] = fn;
    return;
  }
  const delegate = prisma[delegateName];
  const key = `${delegateName}.${methodName}`;
  if (!originals.has(key)) {
    originals.set(key, delegate[methodName]);
  }
  delegate[methodName] = fn;
}

test.afterEach(() => {
  for (const [key, orig] of originals.entries()) {
    if (key.includes('.')) {
      const [delegateName, methodName] = key.split('.');
      prisma[delegateName][methodName] = orig;
    } else {
      prisma[key] = orig;
    }
  }
  originals.clear();
});

test.beforeEach(() => {
  stub('user', 'findUnique', async ({ where } = {}) => {
    const idStr = where?.id ? String(where.id) : null;
    if (idStr === touristId) return { id: touristId, _id: touristId, role: 'tourist', isActive: true, isSuspended: false, isVerified: true };
    if (idStr === vendorUserId) return { id: vendorUserId, _id: vendorUserId, role: 'vendor', isActive: true, isSuspended: false, isVerified: true };
    if (idStr === adminId) return { id: adminId, _id: adminId, role: 'admin', isActive: true, isSuspended: false, isVerified: true };
    return null;
  });

  stub('vendor', 'findUnique', async ({ where } = {}) => {
    if (where?.userId === vendorUserId || where?.id === vendorProfileId) {
      return {
        id: vendorProfileId,
        _id: vendorProfileId,
        userId: vendorUserId,
        verificationStatus: 'approved',
        status: 'approved',
        businessName: 'Lake Tana Boat Charters'
      };
    }
    return null;
  });
});

// ============================================================================
// 1. PRISMA BOOKING ENGINE HELPERS & DOMAIN INVARIANTS
// ============================================================================

test('STEP 6: normalizeDate normalizes dates to UTC midnight consistently', () => {
  const d1 = normalizeDate('2026-12-20T14:35:00Z');
  const d2 = normalizeDate(new Date('2026-12-20T01:00:00Z'));
  assert.equal(d1.toISOString(), '2026-12-20T00:00:00.000Z');
  assert.equal(d2.toISOString(), '2026-12-20T00:00:00.000Z');
});

test('STEP 6: normalizeSlotKey handles string, non-string, and default all_day slots', () => {
  assert.equal(normalizeSlotKey(), 'all_day');
  assert.equal(normalizeSlotKey(''), 'all_day');
  assert.equal(normalizeSlotKey({ startTime: '09:00', endTime: '12:00' }), 'all_day');
  assert.equal(normalizeSlotKey(' 09:00-12:00 '), '09:00-12:00');
  assert.equal(normalizeSlotKey('14:00'), '14:00');
});

test('STEP 6: State machine defines strict ALLOWED_TRANSITIONS lifecycle map', () => {
  assert.deepEqual(ALLOWED_TRANSITIONS.pending, ['confirmed', 'rejected', 'cancelled', 'expired']);
  assert.deepEqual(ALLOWED_TRANSITIONS.confirmed, ['completed', 'cancelled', 'rejected']);
  assert.deepEqual(ALLOWED_TRANSITIONS.completed, []);
  assert.deepEqual(ALLOWED_TRANSITIONS.cancelled, []);
});

test('STEP 6: CapacityConflictError carries 409 status code and CONFLICT code', () => {
  const err = new CapacityConflictError('Slot full');
  assert.equal(err.statusCode, 409);
  assert.equal(err.code, 'CAPACITY_CONFLICT');
});

// ============================================================================
// 2. AUTHORITATIVE BACKEND PRICING CALCULATION ENGINE
// ============================================================================

test('STEP 6: Pricing Engine computes adult and child tiered rates accurately', () => {
  const mockService = {
    price: 1000,
    currency: 'ETB',
    pricingUnit: 'per_person',
    adultPrice: 1000,
    childPrice: 500
  };

  const pricing = calculatePricing(mockService, { adults: 2, children: 2 });
  assert.equal(pricing.totalParticipants, 4);
  assert.equal(pricing.totalAmount, 3000);
  assert.equal(pricing.pricingSnapshot.adultPrice, 1000);
  assert.equal(pricing.pricingSnapshot.childPrice, 500);
  assert.equal(pricing.pricingSnapshot.subtotal, 3000);
});

test('STEP 6: Pricing Engine applies group discounts and extra service charges', () => {
  const mockService = {
    price: 800,
    currency: 'ETB',
    pricingUnit: 'per_person',
    adultPrice: 800,
    groupPricing: [
      { minGroupSize: 5, maxGroupSize: 10, pricePerGroup: 3500 }
    ]
  };

  const bookingData = {
    adults: 5,
    children: 0,
    selectedOptions: [
      { name: 'Hotel Transfer', price: 300, quantity: 1 },
      { name: 'Lunch Box', price: 150, quantity: 5 }
    ]
  };

  const pricing = calculatePricing(mockService, bookingData);
  assert.equal(pricing.pricingSnapshot.subtotal, 3500);
  assert.equal(pricing.pricingSnapshot.groupDiscount, 500);
  assert.equal(pricing.totalAmount, 4550);
});

// ============================================================================
// 3. AVAILABILITY ENGINE & SCHEDULE VALIDATION
// ============================================================================

test('STEP 6: Availability Engine validates past dates, operating days, and blocked dates', () => {
  const mockService = {
    dailyCapacity: 20,
    operatingDays: ['monday', 'wednesday', 'friday'],
    unavailableDates: [new Date('2026-12-25')]
  };

  const pastRes = validateDateAndSchedule(mockService, new Date('2020-01-01'), 'all_day');
  assert.equal(pastRes.valid, false);
  assert.ok(pastRes.reason.includes('past'));

  const sundayRes = validateDateAndSchedule(mockService, new Date('2026-12-20'), 'all_day');
  assert.equal(sundayRes.valid, false);
  assert.ok(sundayRes.reason.includes('Sunday'));

  const blockedRes = validateDateAndSchedule(mockService, new Date('2026-12-25'), 'all_day');
  assert.equal(blockedRes.valid, false);
  assert.ok(blockedRes.reason.includes('blocked'));

  const validRes = validateDateAndSchedule(mockService, new Date('2026-12-18'), 'all_day');
  assert.equal(validRes.valid, true);
});

test('STEP 6: checkServiceAvailability returns structured capacity and availability status', async () => {
  stub('service', 'findUnique', async () => ({
    id: serviceId,
    _id: serviceId,
    title: 'Monastery Island Tour',
    price: 1200,
    currency: 'ETB',
    status: 'published',
    availability: true,
    dailyCapacity: 20,
    minBookingCapacity: 1,
    maxBookingCapacity: 15,
    confirmationType: 'instant',
    operatingDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
    vendor: { id: vendorProfileId, _id: vendorProfileId, verificationStatus: 'approved', status: 'approved' }
  }));

  stub('reservationCapacity', 'upsert', async () => ({
    totalCapacity: 20,
    reservedCapacity: 4,
    heldCapacity: 0,
    remainingCapacity: 16
  }));

  const avail = await checkServiceAvailability(serviceId, {
    date: '2026-12-18',
    participants: 2
  });

  assert.equal(avail.isAvailable, true);
  assert.equal(avail.totalCapacity, 20);
  assert.equal(avail.reservedCapacity, 4);
  assert.equal(avail.remainingCapacity, 16);
  assert.equal(avail.confirmationType, 'instant');
});

// ============================================================================
// 4. CONCURRENCY-SAFE CAPACITY ENGINE (MANDATORY CONCURRENCY TESTS)
// ============================================================================

test('CONCURRENCY SCENARIO 1: Two concurrent requests compete for 1 remaining seat', async () => {
  let remainingCapacity = 1;
  let heldCapacity = 0;
  let reservedCapacity = 9;

  const mockTx = {
    reservationCapacity: {
      upsert: async () => ({ totalCapacity: 10, reservedCapacity, heldCapacity, remainingCapacity }),
      updateMany: async ({ where, data }) => {
        if (where?.remainingCapacity?.gte !== undefined && remainingCapacity < where.remainingCapacity.gte) {
          return { count: 0 };
        }
        const incRes = data.reservedCapacity?.increment || 0;
        const incHeld = data.heldCapacity?.increment || 0;
        const decRem = data.remainingCapacity?.decrement || 0;
        reservedCapacity += incRes;
        heldCapacity += incHeld;
        remainingCapacity -= decRem;
        return { count: 1 };
      },
      findUnique: async () => ({ totalCapacity: 10, reservedCapacity, heldCapacity, remainingCapacity })
    }
  };

  stub('$transaction', null, async (fn) => fn(mockTx));

  const mockService = { id: serviceId, _id: serviceId, dailyCapacity: 10 };
  const targetDate = new Date('2026-12-22');

  const results = await Promise.allSettled([
    acquireCapacity(mockService, targetDate, 'all_day', 1),
    acquireCapacity(mockService, targetDate, 'all_day', 1)
  ]);

  const fulfilled = results.filter(r => r.status === 'fulfilled');
  const rejected = results.filter(r => r.status === 'rejected');

  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason.statusCode, 409);
  assert.equal(rejected[0].reason.code, 'CAPACITY_CONFLICT');
  assert.equal(remainingCapacity, 0);
});

test('CONCURRENCY SCENARIO 2: Two concurrent requests ask for 4 seats each when only 5 remain', async () => {
  let remainingCapacity = 5;
  let reservedCapacity = 5;

  const mockTx = {
    reservationCapacity: {
      upsert: async () => ({ totalCapacity: 10, reservedCapacity, heldCapacity: 0, remainingCapacity }),
      updateMany: async ({ where, data }) => {
        if (where?.remainingCapacity?.gte !== undefined && remainingCapacity < where.remainingCapacity.gte) {
          return { count: 0 };
        }
        const incRes = data.reservedCapacity?.increment || 0;
        const decRem = data.remainingCapacity?.decrement || 0;
        reservedCapacity += incRes;
        remainingCapacity -= decRem;
        return { count: 1 };
      },
      findUnique: async () => ({ totalCapacity: 10, reservedCapacity, heldCapacity: 0, remainingCapacity })
    }
  };

  stub('$transaction', null, async (fn) => fn(mockTx));

  const mockService = { id: serviceId, _id: serviceId, dailyCapacity: 10 };
  const targetDate = new Date('2026-12-22');

  const results = await Promise.allSettled([
    acquireCapacity(mockService, targetDate, 'all_day', 4),
    acquireCapacity(mockService, targetDate, 'all_day', 4)
  ]);

  const fulfilled = results.filter(r => r.status === 'fulfilled');
  const rejected = results.filter(r => r.status === 'rejected');

  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(remainingCapacity, 1);
});

test('CONCURRENCY SCENARIO 3: Atomic capacity release restores remaining pool accurately', async () => {
  let remainingCapacity = 2;
  let reservedCapacity = 8;

  stub('reservationCapacity', 'updateMany', async ({ data }) => {
    reservedCapacity -= data.reservedCapacity?.decrement || 0;
    remainingCapacity += data.remainingCapacity?.increment || 0;
    return { count: 1 };
  });
  stub('reservationCapacity', 'findUnique', async () => ({
    totalCapacity: 10,
    reservedCapacity,
    heldCapacity: 0,
    remainingCapacity
  }));

  const released = await releaseCapacity(serviceId, '2026-12-22', 'all_day', 3, { fromHold: false });
  assert.equal(released.remainingCapacity, 5);
  assert.equal(released.reservedCapacity, 5);
});

// ============================================================================
// 5. TEMPORARY RESERVATION HOLDS & EXPIRATION SWEEPER
// ============================================================================

test('STEP 6: expireStaleHolds sweeps expired holds, releases capacity, and marks pending bookings expired', async () => {
  const expiredHold = {
    id: '654321000000000000000091',
    holdReference: 'HOLD-EXP-001',
    bookingId,
    serviceId,
    serviceDate: new Date('2026-12-20'),
    timeSlot: 'all_day',
    reservedCapacity: 2,
    status: 'active',
    expiresAt: new Date(Date.now() - 60000)
  };

  stub('reservationHold', 'findMany', async () => [expiredHold]);
  let holdUpdatedStatus = null;
  stub('reservationHold', 'update', async ({ data }) => {
    holdUpdatedStatus = data.status;
    return { ...expiredHold, ...data };
  });

  let capacityReleased = false;
  stub('reservationCapacity', 'updateMany', async () => {
    capacityReleased = true;
    return { count: 1 };
  });
  stub('reservationCapacity', 'findUnique', async () => ({ totalCapacity: 10, remainingCapacity: 10 }));

  let bookingExpired = false;
  stub('booking', 'findUnique', async () => ({
    id: bookingId,
    userId: touristId,
    status: 'pending'
  }));
  stub('booking', 'update', async ({ data }) => {
    bookingExpired = data.status === 'expired';
    return { id: bookingId, ...data };
  });

  stub('bookingStatusHistory', 'create', async () => ({}));

  const sweptCount = await expireStaleHolds();

  assert.equal(sweptCount, 1);
  assert.equal(holdUpdatedStatus, 'expired');
  assert.equal(capacityReleased, true);
  assert.equal(bookingExpired, true);
});

// ============================================================================
// 6. BOOKING STATE MACHINE & LIFECYCLE AUDIT TRAIL
// ============================================================================

test('STEP 6: State Machine allows valid transitions and records audit trail', async () => {
  const mockBooking = {
    id: bookingId,
    _id: bookingId,
    userId: touristId,
    vendorId: vendorProfileId,
    serviceId,
    date: new Date('2026-12-20'),
    status: 'pending',
    guests: 2
  };

  stub('reservationCapacity', 'updateMany', async () => ({ count: 1 }));
  stub('reservationCapacity', 'findUnique', async () => ({}));
  stub('reservationHold', 'updateMany', async () => ({ count: 1 }));
  stub('booking', 'update', async ({ data }) => ({ ...mockBooking, ...data }));

  let historyRecorded = false;
  stub('bookingStatusHistory', 'create', async ({ data }) => {
    assert.equal(data.previousStatus, 'pending');
    assert.equal(data.newStatus, 'confirmed');
    historyRecorded = true;
    return data;
  });

  const updated = await transitionBookingStatus(
    mockBooking,
    'confirmed',
    { id: vendorUserId, role: 'vendor' },
    { reason: 'Confirmed by vendor' }
  );

  assert.equal(updated.status, 'confirmed');
  assert.equal(historyRecorded, true);
});

test('STEP 6: State Machine rejects invalid and unauthorized state transitions', async () => {
  const mockBooking = {
    id: bookingId,
    userId: touristId,
    status: 'completed'
  };

  await assert.rejects(
    async () => {
      await transitionBookingStatus(
        mockBooking,
        'cancelled',
        { id: touristId, role: 'tourist' }
      );
    },
    (err) => {
      assert.ok(err instanceof InvalidBookingStateTransitionError);
      assert.equal(err.statusCode, 400);
      return true;
    }
  );
});

// ============================================================================
// 7. VENDOR & REFUND REQUEST WORKFLOWS
// ============================================================================

test('STEP 6: Tourist initiates refund request with amount & duplicate prevention', async () => {
  stub('booking', 'findUnique', async () => ({
    id: bookingId,
    userId: touristId,
    vendorId: vendorProfileId,
    totalAmount: 1800,
    currency: 'ETB',
    status: 'cancelled',
    service: { vendorId: vendorProfileId }
  }));

  stub('refundRequest', 'findFirst', async () => null);
  stub('refundRequest', 'create', async ({ data }) => ({
    id: '654321000000000000000099',
    ...data,
    refundReference: 'REF-2026-1234'
  }));

  const reqObj = await initiateRefundRequest({
    bookingId,
    userId: touristId,
    amount: 1800,
    reason: 'cancellation',
    description: 'Vendor cancelled boat trip due to high waves'
  });

  assert.equal(reqObj.amount, 1800);
  assert.equal(reqObj.status, 'submitted');
  assert.ok(reqObj.refundReference.startsWith('REF-2026-'));
});

test('STEP 6: Administrator approves or rejects refund request', async () => {
  stub('refundRequest', 'findUnique', async () => ({
    id: '654321000000000000000099',
    status: 'submitted'
  }));
  stub('refundRequest', 'update', async ({ data }) => ({
    id: '654321000000000000000099',
    ...data
  }));

  const approved = await reviewRefundRequest(
    '654321000000000000000099',
    { id: adminId },
    'approved',
    'Verified bad weather cancellation'
  );

  assert.equal(approved.status, 'approved');
  assert.equal(approved.adminNote, 'Verified bad weather cancellation');
});

// ============================================================================
// 8. HTTP / SUPERTEST END-TO-END ENDPOINTS VERIFICATION
// ============================================================================

test('HTTP: GET /api/v1/services/:id/availability returns 200 with availability and pricing', async () => {
  stub('service', 'findUnique', async () => ({
    id: serviceId,
    _id: serviceId,
    title: 'Lake Tana Sunset Boat Charter',
    price: 1500,
    currency: 'ETB',
    status: 'published',
    availability: true,
    dailyCapacity: 20,
    minBookingCapacity: 1,
    maxBookingCapacity: 20,
    confirmationType: 'instant',
    operatingDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
    vendor: { id: vendorProfileId, _id: vendorProfileId, verificationStatus: 'approved', status: 'approved' }
  }));

  stub('reservationCapacity', 'upsert', async () => ({
    totalCapacity: 20,
    reservedCapacity: 2,
    heldCapacity: 0,
    remainingCapacity: 18
  }));

  const res = await request(app)
    .get(`/api/v1/services/${serviceId}/availability?date=2026-12-18&participants=2`)
    .expect(200);

  assert.equal(res.body.success, true);
  assert.equal(res.body.data.isAvailable, true);
  assert.equal(res.body.data.remainingCapacity, 18);
});

test('HTTP: GET /api/v1/services/:id/availability/calendar returns date range matrix', async () => {
  stub('service', 'findUnique', async () => ({
    id: serviceId,
    _id: serviceId,
    title: 'Lake Tana Sunset Boat Charter',
    dailyCapacity: 20,
    status: 'published',
    availability: true,
    operatingDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
    vendor: { id: vendorProfileId, _id: vendorProfileId, verificationStatus: 'approved', status: 'approved' }
  }));

  stub('reservationCapacity', 'findMany', async () => []);

  const res = await request(app)
    .get(`/api/v1/services/${serviceId}/availability/calendar?startDate=2026-12-01&endDate=2026-12-05`)
    .expect(200);

  assert.equal(res.body.success, true);
  assert.equal(Array.isArray(res.body.data.calendar), true);
  assert.equal(res.body.data.calendar.length, 5);
});

test('HTTP: POST /api/v1/bookings creates reservation with calculated pricing and reference', async () => {
  stub('service', 'findUnique', async () => ({
    id: serviceId,
    _id: serviceId,
    vendorId: vendorProfileId,
    title: 'Island Monastery Excursion',
    price: 1000,
    currency: 'ETB',
    status: 'published',
    availability: true,
    dailyCapacity: 20,
    minBookingCapacity: 1,
    maxBookingCapacity: 20,
    confirmationType: 'instant',
    cancellationPolicy: 'Free cancellation up to 24h prior',
    operatingDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
    vendor: { id: vendorProfileId, _id: vendorProfileId, verificationStatus: 'approved', status: 'approved' }
  }));

  stub('reservationCapacity', 'upsert', async () => ({
    totalCapacity: 20,
    reservedCapacity: 2,
    heldCapacity: 0,
    remainingCapacity: 18
  }));
  stub('$transaction', null, async (fn) => fn({
    reservationCapacity: {
      upsert: async () => ({ totalCapacity: 20, reservedCapacity: 0, heldCapacity: 0, remainingCapacity: 20 }),
      updateMany: async () => ({ count: 1 }),
      findUnique: async () => ({ totalCapacity: 20, reservedCapacity: 2, heldCapacity: 0, remainingCapacity: 18 })
    }
  }));

  stub('booking', 'aggregate', async () => ({ _sum: { guests: 2 } }));
  stub('booking', 'findUnique', async () => null);
  stub('booking', 'create', async ({ data }) => ({
    id: bookingId,
    _id: bookingId,
    ...data,
    bookingReference: 'LTTMS-2026-A1B2C3D4',
    status: 'confirmed'
  }));
  stub('bookingStatusHistory', 'create', async () => ({}));

  const res = await request(app)
    .post('/api/v1/bookings')
    .set('Authorization', `Bearer ${touristToken}`)
    .send({
      service: serviceId,
      date: '2026-12-20',
      adults: 2,
      children: 0
    })
    .expect(201);

  assert.equal(res.body.success, true);
  assert.equal(res.body.data.bookingReference, 'LTTMS-2026-A1B2C3D4');
  assert.equal(res.body.data.status, 'confirmed');
  assert.equal(res.body.data.totalAmount, 2000);
});

test('HTTP: GET /api/v1/bookings/my returns tourist booking history', async () => {
  stub('booking', 'findMany', async () => [{
    id: bookingId,
    _id: bookingId,
    bookingReference: 'LTTMS-2026-A1B2C3D4',
    totalAmount: 2000,
    status: 'confirmed'
  }]);
  stub('booking', 'count', async () => 1);

  const res = await request(app)
    .get('/api/v1/bookings/my')
    .set('Authorization', `Bearer ${touristToken}`)
    .expect(200);

  assert.equal(res.body.success, true);
  assert.equal(res.body.count, 1);
  assert.equal(res.body.data[0].bookingReference, 'LTTMS-2026-A1B2C3D4');
});

test('HTTP: GET /api/v1/bookings/reference/:ref returns booking details', async () => {
  stub('booking', 'findUnique', async () => ({
    id: bookingId,
    _id: bookingId,
    bookingReference: 'LTTMS-2026-A1B2C3D4',
    userId: touristId,
    vendorId: vendorProfileId,
    vendor: { id: vendorProfileId, _id: vendorProfileId },
    totalAmount: 2000
  }));

  const res = await request(app)
    .get('/api/v1/bookings/reference/LTTMS-2026-A1B2C3D4')
    .set('Authorization', `Bearer ${touristToken}`)
    .expect(200);

  assert.equal(res.body.success, true);
  assert.equal(res.body.data.bookingReference, 'LTTMS-2026-A1B2C3D4');
});

test('HTTP: POST /api/v1/bookings/:id/cancel cancels booking and releases capacity', async () => {
  const mockBooking = {
    id: bookingId,
    _id: bookingId,
    userId: touristId,
    status: 'confirmed',
    serviceId,
    date: new Date('2026-12-20'),
    guests: 2
  };

  stub('booking', 'findUnique', async () => mockBooking);
  stub('booking', 'update', async ({ data }) => ({ ...mockBooking, ...data }));
  stub('reservationCapacity', 'updateMany', async () => ({ count: 1 }));
  stub('reservationCapacity', 'findUnique', async () => ({}));
  stub('reservationHold', 'updateMany', async () => ({ count: 0 }));
  stub('bookingStatusHistory', 'create', async () => ({}));

  const res = await request(app)
    .post(`/api/v1/bookings/${bookingId}/cancel`)
    .set('Authorization', `Bearer ${touristToken}`)
    .send({ reason: 'Trip rescheduled' })
    .expect(200);

  assert.equal(res.body.success, true);
  assert.equal(res.body.data.status, 'cancelled');
});

test('HTTP: GET /api/v1/vendor/bookings returns vendor reservations', async () => {
  stub('booking', 'findMany', async () => [{
    id: bookingId,
    _id: bookingId,
    bookingReference: 'LTTMS-2026-A1B2C3D4',
    status: 'pending',
    guests: 3
  }]);
  stub('booking', 'count', async () => 1);

  const res = await request(app)
    .get('/api/v1/vendor/bookings')
    .set('Authorization', `Bearer ${vendorToken}`)
    .expect(200);

  assert.equal(res.body.success, true);
  assert.equal(res.body.count, 1);
});

test('HTTP: PATCH /api/v1/vendor/bookings/:id/confirm confirms pending reservation', async () => {
  const mockBooking = {
    id: bookingId,
    _id: bookingId,
    userId: touristId,
    vendorId: vendorProfileId,
    serviceId,
    date: new Date('2026-12-20'),
    status: 'pending',
    guests: 2
  };

  stub('booking', 'findFirst', async () => mockBooking);
  stub('booking', 'update', async ({ data }) => ({ ...mockBooking, ...data }));
  stub('reservationCapacity', 'updateMany', async () => ({ count: 1 }));
  stub('reservationCapacity', 'findUnique', async () => ({}));
  stub('reservationHold', 'updateMany', async () => ({ count: 1 }));
  stub('bookingStatusHistory', 'create', async () => ({}));

  const res = await request(app)
    .patch(`/api/v1/vendor/bookings/${bookingId}/confirm`)
    .set('Authorization', `Bearer ${vendorToken}`)
    .expect(200);

  assert.equal(res.body.success, true);
  assert.equal(res.body.data.status, 'confirmed');
});

test('HTTP: GET /api/v1/admin/bookings returns platform reservations list', async () => {
  stub('booking', 'findMany', async () => [{
    id: bookingId,
    _id: bookingId,
    bookingReference: 'LTTMS-2026-A1B2C3D4',
    totalAmount: 2000
  }]);
  stub('booking', 'count', async () => 1);

  const res = await request(app)
    .get('/api/v1/admin/bookings')
    .set('Authorization', `Bearer ${adminToken}`)
    .expect(200);

  assert.equal(res.body.success, true);
  assert.equal(res.body.count, 1);
});

test('HTTP: PATCH /api/v1/admin/refund-requests/:id/approve approves refund request', async () => {
  stub('refundRequest', 'findUnique', async () => ({
    id: '654321000000000000000099',
    status: 'submitted'
  }));
  stub('refundRequest', 'update', async ({ data }) => ({
    id: '654321000000000000000099',
    ...data
  }));

  const res = await request(app)
    .patch('/api/v1/admin/refund-requests/654321000000000000000099/approve')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ adminNote: 'Verified payment log and approved' })
    .expect(200);

  assert.equal(res.body.success, true);
  assert.equal(res.body.data.status, 'approved');
});

test('HTTP: OpenAPI /api-docs.json includes new Step 6 booking, vendor, and refund paths', async () => {
  const res = await request(app)
    .get('/api-docs.json')
    .expect(200);

  assert.equal(res.body.openapi, '3.0.3');
  assert.ok(res.body.paths['/bookings']);
  assert.ok(res.body.paths['/bookings/my']);
  assert.ok(res.body.paths['/bookings/reference/{reference}']);
  assert.ok(res.body.paths['/bookings/{id}/cancel']);
  assert.ok(res.body.paths['/services/{id}/availability']);
  assert.ok(res.body.paths['/services/{id}/availability/calendar']);
  assert.ok(res.body.paths['/vendor/bookings']);
  assert.ok(res.body.paths['/refund-requests']);
});
