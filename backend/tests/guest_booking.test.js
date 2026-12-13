const test = require('node:test');
const assert = require('node:assert/strict');
const { prisma } = require('../src/config/database');
const bookingController = require('../src/controllers/bookingController');
const { createGuestBookingSchema } = require('../src/validators/bookingSchemas');

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
}

test('GUEST BOOKING SCHEMA: requires consentAccepted=true and email or phone', () => {
  const noConsent = createGuestBookingSchema.safeParse({
    body: {
      service: 'svc_1',
      date: '2026-12-20',
      guests: 2,
      guestName: 'Abebe Bikila',
      guestEmail: 'abebe@example.com',
      consentAccepted: false
    }
  });
  assert.equal(noConsent.success, false);

  const noContact = createGuestBookingSchema.safeParse({
    body: {
      service: 'svc_1',
      date: '2026-12-20',
      guests: 2,
      guestName: 'Abebe Bikila',
      consentAccepted: true
    }
  });
  assert.equal(noContact.success, false);

  const validPhoneOnly = createGuestBookingSchema.safeParse({
    body: {
      service: 'svc_1',
      date: '2026-12-20',
      guests: 2,
      guestName: 'Abebe Bikila',
      guestPhone: '+251911223344',
      consentAccepted: true
    }
  });
  assert.equal(validPhoneOnly.success, true);
});

test('GUEST BOOKING CONTROLLER: creates guest reservation with 15-minute hold and lookup', async () => {
  const origServiceFindUnique = prisma.service.findUnique;
  const origBookingAggregate = prisma.booking.aggregate;
  const origBookingFindUnique = prisma.booking.findUnique;
  const origBookingCreate = prisma.booking.create;
  const origHoldCreate = prisma.reservationHold.create;
  const origHistoryCreate = prisma.bookingStatusHistory.create;
  const origCapacityUpsert = prisma.reservationCapacity.upsert;
  const origCapacityFindUnique = prisma.reservationCapacity.findUnique;
  const origCapacityUpdateMany = prisma.reservationCapacity.updateMany;
  const origTransaction = prisma.$transaction;

  let createdBookingData = null;
  let createdHoldData = null;

  const mockService = {
    id: 'svc_guest_1',
    vendorId: 'vnd_1',
    destinationId: 'dst_1',
    title: 'Zege Monastery Boat Tour',
    price: 1500,
    currency: 'ETB',
    status: 'published',
    availability: true,
    confirmationType: 'instant',
    dailyCapacity: 10,
    minBookingCapacity: 1,
    maxBookingCapacity: 10,
    operatingDays: [],
    unavailableDates: [],
    vendor: { id: 'vnd_1', verificationStatus: 'approved', status: 'approved' }
  };

  prisma.service.findUnique = async () => mockService;
  prisma.booking.aggregate = async () => ({ _sum: { guests: 0 } });
  prisma.reservationCapacity.upsert = async () => ({
    id: 'cap_1',
    serviceId: mockService.id,
    maxCapacity: 10,
    bookedCapacity: 0,
    heldCapacity: 0
  });
  prisma.reservationCapacity.findUnique = async () => ({
    id: 'cap_1',
    serviceId: mockService.id,
    maxCapacity: 10,
    bookedCapacity: 0,
    heldCapacity: 0
  });
  prisma.reservationCapacity.updateMany = async () => ({ count: 1 });
  prisma.$transaction = async (fn) => fn(prisma);
  prisma.booking.create = async ({ data }) => {
    createdBookingData = { id: 'bk_guest_1', ...data };
    return createdBookingData;
  };
  prisma.reservationHold.create = async ({ data }) => {
    createdHoldData = { id: 'hld_1', ...data };
    return createdHoldData;
  };
  prisma.bookingStatusHistory.create = async ({ data }) => data;

  try {
    const req = {
      body: {
        service: 'svc_guest_1',
        date: '2026-12-25',
        adults: 2,
        children: 0,
        guests: 2,
        guestName: 'Selamawit Tadesse',
        guestEmail: 'selam@example.com',
        consentAccepted: true
      },
      headers: {},
      app: { get: () => null }
    };
    const res = createMockRes();
    await bookingController.createGuestBooking(req, res);

    assert.equal(res.statusCode, 201);
    assert.equal(res.body.success, true);
    assert.ok(res.body.guestAccessToken);
    assert.ok(res.body.lookupUrl.includes('/booking/lookup'));
    assert.equal(createdBookingData.isGuest, true);
    assert.equal(createdBookingData.userId, null);
    assert.equal(createdBookingData.guestName, 'Selamawit Tadesse');
    assert.ok(createdBookingData.holdExpiresAt instanceof Date);
    assert.ok(createdHoldData);
    assert.equal(createdHoldData.reservedCapacity, 2);

    // Lookup by reference + email
    prisma.booking.findUnique = async ({ where }) => {
      if (where.bookingReference === createdBookingData.bookingReference) {
        return createdBookingData;
      }
      return null;
    };
    const lookupRes = createMockRes();
    await bookingController.lookupGuestBooking(
      { query: { reference: createdBookingData.bookingReference, contact: 'selam@example.com' } },
      lookupRes
    );
    assert.equal(lookupRes.statusCode, 200);
    assert.equal(lookupRes.body.data.bookingReference, createdBookingData.bookingReference);
    assert.equal(lookupRes.body.data.guestAccessToken, undefined);
  } finally {
    prisma.service.findUnique = origServiceFindUnique;
    prisma.booking.aggregate = origBookingAggregate;
    prisma.booking.findUnique = origBookingFindUnique;
    prisma.booking.create = origBookingCreate;
    prisma.reservationHold.create = origHoldCreate;
    prisma.bookingStatusHistory.create = origHistoryCreate;
    prisma.reservationCapacity.upsert = origCapacityUpsert;
    prisma.reservationCapacity.findUnique = origCapacityFindUnique;
    prisma.reservationCapacity.updateMany = origCapacityUpdateMany;
    prisma.$transaction = origTransaction;
  }
});
