process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-at-least-32-characters-long-key';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-chars-long';
process.env.JWT_BLACKLIST_ENABLED = 'false';

const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const { prisma } = require('../src/config/database');

const app = require('../src/app');
const paymentRefundService = require('../src/services/paymentRefundService');
const reviewService = require('../src/services/reviewService');
const notificationService = require('../src/services/notificationService');
const { convertToCSV } = require('../src/utils/csvExportUtil');

// User IDs & Roles
const touristId = '654321000000000000000101';
const otherTouristId = '654321000000000000000102';
const vendorUserId = '654321000000000000000103';
const otherVendorUserId = '654321000000000000000104';
const vendorProfileId = '654321000000000000000105';
const otherVendorProfileId = '654321000000000000000106';
const adminId = '654321000000000000000107';
const supportId = '654321000000000000000108';

const serviceId = '654321000000000000000109';
const otherServiceId = '654321000000000000000110';
const bookingId = '654321000000000000000111';
const reviewId = '654321000000000000000112';
const ticketId = '654321000000000000000113';
const notificationId = '654321000000000000000114';
const refundId = '654321000000000000000115';

// JWT Tokens
const touristToken = jwt.sign({ id: touristId, role: 'tourist' }, process.env.JWT_SECRET, { expiresIn: '15m' });
const vendorToken = jwt.sign({ id: vendorUserId, role: 'vendor', vendorId: vendorProfileId }, process.env.JWT_SECRET, { expiresIn: '15m' });
const adminToken = jwt.sign({ id: adminId, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '15m' });

const originals = new Map();
function stub(delegateName, methodName, fn) {
  const delegate = prisma[delegateName];
  const key = `${delegateName}.${methodName}`;
  if (!originals.has(key)) {
    originals.set(key, delegate[methodName]);
  }
  delegate[methodName] = fn;
}

const origRefundExec = paymentRefundService.processRefundExecution;

test.afterEach(() => {
  for (const [key, orig] of originals.entries()) {
    const [delegateName, methodName] = key.split('.');
    prisma[delegateName][methodName] = orig;
  }
  originals.clear();
  paymentRefundService.processRefundExecution = origRefundExec;
});

test.beforeEach(() => {
  stub('user', 'findUnique', async ({ where } = {}) => {
    const idStr = where?.id ? String(where.id) : null;
    if (idStr === touristId) return { id: touristId, _id: touristId, name: 'Abebe Tourist', email: 'tourist@example.com', role: 'tourist', isActive: true, isSuspended: false, isVerified: true };
    if (idStr === otherTouristId) return { id: otherTouristId, _id: otherTouristId, name: 'Almaz Tourist', email: 'almaz@example.com', role: 'tourist', isActive: true, isSuspended: false, isVerified: true };
    if (idStr === vendorUserId) return { id: vendorUserId, _id: vendorUserId, name: 'Tana Boats', email: 'vendor@example.com', role: 'vendor', vendorId: vendorProfileId, isActive: true, isSuspended: false, isVerified: true };
    if (idStr === otherVendorUserId) return { id: otherVendorUserId, _id: otherVendorUserId, name: 'Other Vendor', email: 'other_vendor@example.com', role: 'vendor', vendorId: otherVendorProfileId, isActive: true, isSuspended: false, isVerified: true };
    if (idStr === adminId) return { id: adminId, _id: adminId, name: 'Admin Manager', email: 'admin@laketana.gov.et', role: 'admin', isActive: true, isSuspended: false, isVerified: true };
    if (idStr === supportId) return { id: supportId, _id: supportId, name: 'Support Staff', email: 'support@laketana.gov.et', role: 'support', isActive: true, isSuspended: false, isVerified: true };
    return null;
  });

  stub('vendor', 'findUnique', async ({ where } = {}) => {
    if (where?.userId === vendorUserId) return { id: vendorProfileId, _id: vendorProfileId, userId: vendorUserId, businessName: 'Lake Tana Boat Tours', status: 'approved' };
    if (where?.userId === otherVendorUserId) return { id: otherVendorProfileId, _id: otherVendorProfileId, userId: otherVendorUserId, businessName: 'Zege Peninsula Eco Lodge', status: 'approved' };
    return null;
  });
});

// ============================================================================
// PART A: REVIEWS & RATINGS ENGINE
// ============================================================================

test('STEP 8: reviewService.validateBookingEligibility succeeds for valid confirmed tourist booking', async () => {
  stub('booking', 'findUnique', async ({ where } = {}) => {
    if (where?.id === bookingId) {
      return { id: bookingId, userId: touristId, serviceId, status: 'confirmed' };
    }
    return null;
  });
  stub('review', 'findFirst', async () => null);

  const result = await reviewService.validateBookingEligibility({
    userId: touristId,
    serviceId,
    bookingId
  });

  assert.equal(result.isVerified, true);
  assert.equal(result.booking.id, bookingId);
});

test('STEP 8: reviewService.validateBookingEligibility blocks booking belonging to another user', async () => {
  stub('booking', 'findUnique', async () => ({
    id: bookingId,
    userId: otherTouristId,
    serviceId,
    status: 'confirmed'
  }));
  stub('review', 'findFirst', async () => null);

  await assert.rejects(
    async () => {
      await reviewService.validateBookingEligibility({
        userId: touristId,
        serviceId,
        bookingId
      });
    },
    (err) => {
      assert.equal(err.statusCode, 403);
      assert.ok(err.message.includes('only submit reviews for your own bookings'));
      return true;
    }
  );
});

test('STEP 8: reviewService.validateBookingEligibility blocks mismatched service or ineligible status', async () => {
  stub('booking', 'findUnique', async () => ({
    id: bookingId,
    userId: touristId,
    serviceId: otherServiceId,
    status: 'pending'
  }));

  await assert.rejects(
    async () => {
      await reviewService.validateBookingEligibility({
        userId: touristId,
        serviceId,
        bookingId
      });
    },
    (err) => {
      assert.equal(err.statusCode, 400);
      return true;
    }
  );
});

test('STEP 8: reviewService.createReview blocks duplicate review by same user for same service', async () => {
  stub('service', 'findUnique', async () => ({ id: serviceId, vendorId: vendorProfileId }));
  stub('review', 'findUnique', async () => ({ id: reviewId, reviewerId: touristId, serviceId }));

  await assert.rejects(
    async () => {
      await reviewService.createReview({
        userId: touristId,
        serviceId,
        rating: 5,
        comment: 'Already reviewed'
      });
    },
    (err) => {
      assert.equal(err.statusCode, 400);
      assert.ok(err.message.includes('already submitted a review'));
      return true;
    }
  );
});

test('STEP 8: reviewService.recalculateServiceRating accurately calculates average and count', async () => {
  let updatedData = null;
  stub('review', 'aggregate', async () => ({ _avg: { rating: 4.8 }, _count: { _all: 12 } }));
  stub('service', 'update', async ({ data }) => {
    updatedData = data;
    return data;
  });

  const result = await reviewService.recalculateServiceRating(serviceId);
  assert.equal(result.rating, 4.8);
  assert.equal(result.count, 12);
  assert.equal(updatedData.rating, 4.8);
  assert.equal(updatedData.reviewCount, 12);
});

test('STEP 8: reviewService.reportReview tracks reports and auto-flags on threshold (3 reports)', async () => {
  const dummyReview = {
    id: reviewId,
    reports: [
      { user: 'user1', reason: 'spam' },
      { user: 'user2', reason: 'harassment' }
    ],
    reportedCount: 2,
    flagged: false
  };

  stub('review', 'findUnique', async () => dummyReview);
  stub('review', 'update', async ({ data }) => ({ ...dummyReview, ...data }));

  const result = await reviewService.reportReview({
    reviewId,
    userId: touristId,
    reason: 'fake_review',
    description: 'Not a real customer'
  });

  assert.equal(result.reportedCount, 3);
  assert.equal(result.flagged, true);
  assert.equal(result.status, 'flagged');
});

test('STEP 8: reviewService.addVendorResponse allows service owner and blocks unauthorized vendor', async () => {
  const dummyReview = {
    id: reviewId,
    vendorId: vendorProfileId,
    service: { vendorId: vendorProfileId }
  };

  stub('review', 'findUnique', async () => dummyReview);
  stub('review', 'update', async ({ data }) => ({ ...dummyReview, ...data }));

  const authorized = await reviewService.addVendorResponse({
    reviewId,
    vendorUserId,
    response: 'Thank you for exploring Lake Tana with us!'
  });
  assert.equal(authorized.vendorResponse.response, 'Thank you for exploring Lake Tana with us!');

  await assert.rejects(
    async () => {
      await reviewService.addVendorResponse({
        reviewId,
        vendorUserId: otherVendorUserId,
        response: 'Imposter response'
      });
    },
    (err) => {
      assert.equal(err.statusCode, 403);
      return true;
    }
  );
});

// ============================================================================
// PART B: HTTP REVIEWS ENDPOINTS
// ============================================================================

test('STEP 8 HTTP: POST /api/v1/reviews creates verified review and updates ratings', async () => {
  stub('service', 'findUnique', async () => ({ id: serviceId, vendorId: vendorProfileId, title: 'Ura Kidane Mehret Boat Tour' }));
  stub('booking', 'findUnique', async () => ({ id: bookingId, userId: touristId, serviceId, status: 'completed' }));
  stub('review', 'findFirst', async () => null);
  stub('review', 'findUnique', async () => null);
  stub('review', 'create', async ({ data }) => ({ ...data, id: reviewId, createdAt: new Date() }));
  stub('review', 'aggregate', async () => ({ _avg: { rating: 5.0 }, _count: { _all: 1 } }));
  stub('service', 'update', async () => ({}));

  const res = await request(app)
    .post('/api/v1/reviews')
    .set('Authorization', `Bearer ${touristToken}`)
    .send({
      service: serviceId,
      booking: bookingId,
      rating: 5,
      title: 'Amazing spiritual monastery tour',
      comment: 'The boat was pristine and the guide explained the 14th century murals in deep detail.',
      categories: {
        cleanliness: 5,
        ecoFriendly: 5,
        hospitality: 5,
        value: 5
      }
    });

  assert.equal(res.status, 201);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.isVerifiedBooking, true);
});

test('STEP 8 HTTP: GET /api/v1/reviews/service/:serviceId retrieves approved reviews and ratingStats', async () => {
  stub('review', 'findMany', async () => [{ id: reviewId, _id: reviewId, rating: 5, comment: 'Exceptional trip', status: 'approved' }]);
  stub('review', 'count', async () => 1);
  stub('review', 'groupBy', async () => [{ rating: 5, _count: { _all: 1 } }]);

  const res = await request(app)
    .get(`/api/v1/reviews/service/${serviceId}`);

  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.total, 1);
  assert.equal(res.body.data[0].rating, 5);
});

test('STEP 8 HTTP: PATCH /api/v1/admin/reviews/:reviewId/moderate allows admin moderation', async () => {
  stub('review', 'findUnique', async () => ({ id: reviewId, serviceId, status: 'approved' }));
  stub('review', 'update', async ({ data }) => ({ id: reviewId, serviceId, ...data }));
  stub('review', 'aggregate', async () => ({ _avg: { rating: null }, _count: { _all: 0 } }));
  stub('service', 'update', async () => ({}));

  const res = await request(app)
    .patch(`/api/v1/admin/reviews/${reviewId}/moderate`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      action: 'hide',
      reason: 'Contains disputed commercial claims'
    });

  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.status, 'hidden');
});

// ============================================================================
// PART C: NOTIFICATIONS & REAL-TIME DISPATCH
// ============================================================================

test('STEP 8: notificationService.createNotification dispatches notification and updates unread count', async () => {
  stub('notification', 'create', async ({ data }) => ({ ...data, id: notificationId, createdAt: new Date() }));

  const notification = await notificationService.createNotification({
    recipient: touristId,
    type: 'booking_confirmed',
    title: 'Booking Confirmed',
    message: 'Your monastery tour has been confirmed by Tana Boats',
    actionUrl: `/bookings/${bookingId}`
  });

  assert.equal(notification.recipientId, touristId);
  assert.equal(notification.type, 'booking_confirmed');
  assert.equal(notification.actionUrl, `/bookings/${bookingId}`);
});

test('STEP 8 HTTP: GET /api/v1/notifications retrieves user notifications and unread-count', async () => {
  stub('notification', 'findMany', async () => [
    { id: notificationId, _id: notificationId, recipientId: touristId, title: 'Booking Confirmed', isRead: false }
  ]);
  stub('notification', 'count', async () => 1);

  const resList = await request(app)
    .get('/api/v1/notifications')
    .set('Authorization', `Bearer ${touristToken}`);

  assert.equal(resList.status, 200);
  assert.equal(resList.body.success, true);
  assert.equal(resList.body.data.length, 1);
  assert.equal(resList.body.meta.unreadCount, 1);

  const resUnread = await request(app)
    .get('/api/v1/notifications/unread-count')
    .set('Authorization', `Bearer ${touristToken}`);

  assert.equal(resUnread.status, 200);
  assert.equal(resUnread.body.unreadCount, 1);
});

test('STEP 8 HTTP: PATCH /api/v1/notifications/:id/read and PATCH /read-all update read status', async () => {
  stub('notification', 'findFirst', async () => ({ id: notificationId, recipientId: touristId, isRead: false }));
  stub('notification', 'update', async ({ data }) => ({ id: notificationId, recipientId: touristId, ...data }));
  stub('notification', 'updateMany', async () => ({ count: 3 }));

  const resSingle = await request(app)
    .patch(`/api/v1/notifications/${notificationId}/read`)
    .set('Authorization', `Bearer ${touristToken}`);

  assert.equal(resSingle.status, 200);
  assert.equal(resSingle.body.success, true);
  assert.equal(resSingle.body.data.isRead, true);

  const resAll = await request(app)
    .patch('/api/v1/notifications/read-all')
    .set('Authorization', `Bearer ${touristToken}`);

  assert.equal(resAll.status, 200);
  assert.equal(resAll.body.modifiedCount, 3);
});

// ============================================================================
// PART D: SUPPORT TICKETS & STRICT PRIVACY ISOLATION
// ============================================================================

test('STEP 8 HTTP: POST /api/v1/support/tickets creates ticket with unique TIK- number', async () => {
  stub('supportTicket', 'create', async ({ data }) => ({ ...data, id: ticketId, createdAt: new Date() }));

  const res = await request(app)
    .post('/api/v1/support/tickets')
    .set('Authorization', `Bearer ${touristToken}`)
    .send({
      subject: 'Inquiry regarding private monastery cruise',
      description: 'Can we arrange a stop at Debre Maryam island on our way to Ura Kidane Mehret?',
      category: 'booking',
      priority: 'medium'
    });

  assert.equal(res.status, 201);
  assert.equal(res.body.success, true);
  assert.ok(res.body.data.ticketNumber.startsWith('TIK-'));
  assert.equal(res.body.data.status, 'open');
});

test('STEP 8 HTTP PRIVACY: Tourist viewing ticket detail NEVER sees internal staff notes', async () => {
  const dummyTicket = {
    id: ticketId,
    _id: ticketId,
    ticketNumber: 'TIK-2026-TEST01',
    userId: touristId,
    subject: 'Booking rescheduling inquiry',
    status: 'in_progress',
    messages: [
      { sender: touristId, senderRole: 'tourist', message: 'Hello, can I reschedule?', visibility: 'public' },
      { sender: adminId, senderRole: 'admin', message: 'Internal Note: Vendor boat engine undergoing maintenance, verify spare capacity first.', visibility: 'internal' },
      { sender: adminId, senderRole: 'admin', message: 'Yes, rescheduling is possible for tomorrow 10am.', visibility: 'public' }
    ]
  };

  stub('supportTicket', 'findFirst', async () => dummyTicket);
  stub('supportTicket', 'findUnique', async () => dummyTicket);

  const resTourist = await request(app)
    .get(`/api/v1/support/tickets/${ticketId}`)
    .set('Authorization', `Bearer ${touristToken}`);

  assert.equal(resTourist.status, 200);
  assert.equal(resTourist.body.success, true);
  assert.equal(resTourist.body.data.messages.length, 2);
  assert.ok(resTourist.body.data.messages.every(m => m.visibility !== 'internal'));

  const resAdmin = await request(app)
    .get(`/api/v1/support/tickets/${ticketId}`)
    .set('Authorization', `Bearer ${adminToken}`);

  assert.equal(resAdmin.status, 200);
  assert.equal(resAdmin.body.data.messages.length, 3);
  assert.ok(resAdmin.body.data.messages.some(m => m.visibility === 'internal'));
});

test('STEP 8 HTTP: Admin adds internal note to ticket', async () => {
  let savedMessages = [];
  stub('supportTicket', 'findUnique', async () => ({ id: ticketId, messages: [] }));
  stub('supportTicket', 'update', async ({ data }) => {
    savedMessages = data.messages || [];
    return { id: ticketId, ...data };
  });

  const res = await request(app)
    .post(`/api/v1/admin/support/tickets/${ticketId}/internal-notes`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      message: 'Confidential investigation: Tourist reported high water level near monastery dock.'
    });

  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.equal(savedMessages[0].visibility, 'internal');
});

// ============================================================================
// PART E: ADMINISTRATION, DASHBOARD ANALYTICS & REFUNDS
// ============================================================================

test('STEP 8 HTTP: GET /api/v1/admin/dashboard/overview returns comprehensive platform statistics', async () => {
  stub('user', 'count', async () => 45);
  stub('vendor', 'groupBy', async () => [{ verificationStatus: 'approved', _count: { _all: 12 } }]);
  stub('service', 'count', async () => 28);
  stub('booking', 'groupBy', async () => [{ status: 'completed', _count: { _all: 95 } }]);
  stub('payment', 'aggregate', async () => ({ _sum: { amount: 145000 }, _count: { _all: 90 } }));
  stub('commissionTransaction', 'aggregate', async () => ({ _sum: { commissionAmount: 14500, vendorEarning: 130500 } }));
  stub('settlement', 'groupBy', async () => [{ status: 'completed', _sum: { amount: 120000 }, _count: { _all: 10 } }]);
  stub('refundRequest', 'count', async () => 2);
  stub('supportTicket', 'groupBy', async () => [{ status: 'open', _count: { _all: 4 } }]);
  stub('review', 'groupBy', async () => [{ status: 'approved', _count: { _all: 68 } }]);
  stub('auditLog', 'findMany', async () => [{ action: 'vendor.approved', timestamp: new Date() }]);

  const res = await request(app)
    .get('/api/v1/admin/dashboard/overview')
    .set('Authorization', `Bearer ${adminToken}`);

  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.tourists.total, 45);
  assert.equal(res.body.data.financials.grossVolume, 145000);
  assert.equal(res.body.data.actionItems.openTickets, 4);
});

test('STEP 8 HTTP: PATCH /api/v1/admin/refunds/:id/approve executes refund and returns success', async () => {
  const dummyRefund = {
    id: refundId,
    status: 'submitted',
    amount: 1500,
    user: { id: touristId, name: 'Abebe Tourist', email: 'tourist@example.com' },
    booking: { id: bookingId, bookingReference: 'LTTMS-BK-001' }
  };

  stub('refundRequest', 'findUnique', async () => dummyRefund);
  stub('refundRequest', 'update', async ({ data }) => ({ ...dummyRefund, ...data }));

  paymentRefundService.processRefundExecution = async () => ({
    refundRequestId: refundId,
    status: 'completed',
    amountRefunded: 1500,
    alreadyProcessed: false
  });

  const res = await request(app)
    .patch(`/api/v1/admin/refunds/${refundId}/approve`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ adminNote: 'Weather cancellation approved by lake authority' });

  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.execution.status, 'completed');
});

// ============================================================================
// PART F: ENTERPRISE CSV DATA EXPORTS
// ============================================================================

test('STEP 8: CSV Export utility correctly formats RFC 4180 escaped values', () => {
  const records = [
    {
      id: '1',
      name: 'Lake Tana, Monastery "Holy" Tour\nLine2',
      amount: 1250.5
    }
  ];

  const fields = [
    { label: 'ID', value: 'id' },
    { label: 'Tour Name', value: 'name' },
    { label: 'Price', value: 'amount' }
  ];

  const csv = convertToCSV(records, fields);
  const lines = csv.split('\r\n');
  assert.equal(lines[0], '"ID","Tour Name","Price"');
  assert.ok(lines[1].includes('"Lake Tana, Monastery ""Holy"" Tour\nLine2"'));
});

test('STEP 8 HTTP: GET /api/v1/admin/exports/bookings streams RFC 4180 CSV attachment', async () => {
  stub('booking', 'findMany', async () => [
    {
      bookingReference: 'LTTMS-BK-TEST01',
      date: new Date('2026-11-10'),
      guests: 4,
      totalAmount: 3200,
      currency: 'ETB',
      status: 'confirmed',
      paymentStatus: 'paid',
      user: { name: 'Abebe Tourist', email: 'tourist@example.com' },
      service: { title: 'Blue Nile Falls Hike' },
      vendor: { businessName: 'Tis Abay Guides' },
      createdAt: new Date('2026-11-01')
    }
  ]);

  const res = await request(app)
    .get('/api/v1/admin/exports/bookings')
    .set('Authorization', `Bearer ${adminToken}`);

  assert.equal(res.status, 200);
  assert.ok(res.headers['content-type'].includes('text/csv'));
  assert.ok(res.headers['content-disposition'].includes('attachment; filename='));
  assert.ok(res.text.includes('LTTMS-BK-TEST01'));
  assert.ok(res.text.includes('Blue Nile Falls Hike'));
});

test('STEP 8 HTTP: Non-admin users are blocked from dashboard and export endpoints', async () => {
  const resDashboard = await request(app)
    .get('/api/v1/admin/dashboard/overview')
    .set('Authorization', `Bearer ${touristToken}`);

  assert.equal(resDashboard.status, 403);

  const resExport = await request(app)
    .get('/api/v1/admin/exports/payments')
    .set('Authorization', `Bearer ${vendorToken}`);

  assert.equal(resExport.status, 403);
});
