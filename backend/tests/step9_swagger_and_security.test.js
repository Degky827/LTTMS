process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-at-least-32-characters-long-key';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-chars-long';
process.env.JWT_BLACKLIST_ENABLED = 'false';
process.env.CHAPA_WEBHOOK_SECRET = 'test-chapa-webhook-secret-key-32chars';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const app = require('../src/app');
const { prisma } = require('../src/config/database');
const { swaggerSpec } = require('../src/config/swagger');
const { convertToCSV } = require('../src/utils/csvExportUtil');
const { FIXTURE_IDS, TOKENS, TEST_USERS } = require('./setup/test-helpers');

const orig = {
  userFindUnique: prisma.user.findUnique,
  userUpdate: prisma.user.update,
  userCount: prisma.user.count,
  vendorFindUnique: prisma.vendor.findUnique,
  vendorGroupBy: prisma.vendor.groupBy,
  serviceCount: prisma.service.count,
  bookingFindUnique: prisma.booking.findUnique,
  bookingGroupBy: prisma.booking.groupBy,
  paymentAggregate: prisma.payment.aggregate,
  commissionAggregate: prisma.commissionTransaction.aggregate,
  settlementGroupBy: prisma.settlement.groupBy,
  refundCount: prisma.refundRequest.count,
  supportFindMany: prisma.supportTicket.findMany,
  supportCount: prisma.supportTicket.count,
  supportGroupBy: prisma.supportTicket.groupBy,
  reviewGroupBy: prisma.review.groupBy,
  auditFindMany: prisma.auditLog.findMany
};

test.beforeEach(() => {
  prisma.user.findUnique = async ({ where }) => {
    const id = where?.id ? String(where.id) : null;
    if (!id) return null;
    if (id === FIXTURE_IDS.tourist) return { ...TEST_USERS.tourist };
    if (id === FIXTURE_IDS.otherTourist) return { ...TEST_USERS.tourist, _id: FIXTURE_IDS.otherTourist, id: FIXTURE_IDS.otherTourist, email: 'other@example.com' };
    if (id === FIXTURE_IDS.vendorUser) return { ...TEST_USERS.vendorUser };
    if (id === FIXTURE_IDS.support) return { ...TEST_USERS.support };
    if (id === FIXTURE_IDS.admin) return { ...TEST_USERS.admin };
    if (id === FIXTURE_IDS.superAdmin) return { ...TEST_USERS.superAdmin };
    return null;
  };

  prisma.vendor.findUnique = async ({ where }) => {
    if (where?.userId === FIXTURE_IDS.vendorUser) {
      return {
        id: FIXTURE_IDS.vendorProfile,
        _id: FIXTURE_IDS.vendorProfile,
        userId: FIXTURE_IDS.vendorUser,
        businessName: 'Lake Tana Eco Charters',
        status: 'approved'
      };
    }
    return null;
  };
});

test.afterEach(() => {
  prisma.user.findUnique = orig.userFindUnique;
  prisma.user.update = orig.userUpdate;
  prisma.user.count = orig.userCount;
  prisma.vendor.findUnique = orig.vendorFindUnique;
  prisma.vendor.groupBy = orig.vendorGroupBy;
  prisma.service.count = orig.serviceCount;
  prisma.booking.findUnique = orig.bookingFindUnique;
  prisma.booking.groupBy = orig.bookingGroupBy;
  prisma.payment.aggregate = orig.paymentAggregate;
  prisma.commissionTransaction.aggregate = orig.commissionAggregate;
  prisma.settlement.groupBy = orig.settlementGroupBy;
  prisma.refundRequest.count = orig.refundCount;
  prisma.supportTicket.findMany = orig.supportFindMany;
  prisma.supportTicket.count = orig.supportCount;
  prisma.supportTicket.groupBy = orig.supportGroupBy;
  prisma.review.groupBy = orig.reviewGroupBy;
  prisma.auditLog.findMany = orig.auditFindMany;
});

// ============================================================================
// 1. SWAGGER UI & OPENAPI 3.0.3 COMPLIANCE
// ============================================================================

test('STEP 9 SWAGGER: /api-docs and /api/v1/api-docs serve Swagger UI HTML', async () => {
  const resRoot = await request(app).get('/api-docs/');
  assert.equal(resRoot.status, 200);
  assert.ok(resRoot.text.includes('Swagger UI') || resRoot.text.includes('swagger-ui'));

  const resV1 = await request(app).get('/api/v1/api-docs/');
  assert.equal(resV1.status, 200);
  assert.ok(resV1.text.includes('Swagger UI') || resV1.text.includes('swagger-ui'));
});

test('STEP 9 SWAGGER: /api-docs.json and /swagger.json return complete OpenAPI 3.0.3 spec', async () => {
  const res = await request(app).get('/api-docs.json');
  assert.equal(res.status, 200);
  assert.equal(res.body.openapi, '3.0.3');
  assert.equal(res.body.info.title, 'Lake Tana Tourism Management System (LTTMS) API');

  const sec = res.body.components.securitySchemes;
  assert.ok(sec.bearerAuth, 'Must define bearerAuth security scheme');
  assert.equal(sec.bearerAuth.type, 'http');
  assert.equal(sec.bearerAuth.scheme, 'bearer');
  assert.equal(sec.bearerAuth.bearerFormat, 'JWT');
  assert.ok(sec.cookieAuth, 'Must define cookieAuth security scheme');

  const tags = res.body.tags.map(t => t.name);
  const requiredTags = [
    'Authentication', 'User Management', 'Vendors', 'Destinations',
    'Categories', 'Services', 'Eco-Tourism', 'Bookings', 'Payments',
    'Vendor Finance', 'Admin Finance', 'Reviews', 'Notifications',
    'Support', 'Administration', 'Admin Dashboard', 'Admin Exports'
  ];
  requiredTags.forEach(tag => {
    assert.ok(tags.includes(tag), `OpenAPI spec must contain '${tag}' tag`);
  });

  const pathsCount = Object.keys(res.body.paths).length;
  assert.ok(pathsCount >= 140, `Expected at least 140 documented paths, found ${pathsCount}`);
});

test('STEP 9 SWAGGER: Component schemas are complete and strongly typed', () => {
  const schemas = swaggerSpec.components.schemas;
  assert.ok(schemas.BookingInput);
  assert.ok(schemas.BookingResponse);
  assert.ok(schemas.PaymentResponse);
  assert.ok(schemas.ReceiptResponse);
  assert.ok(schemas.VendorFinanceOverview);
  assert.ok(schemas.SettlementRequest);
  assert.ok(schemas.CommissionRuleInput);
  assert.ok(schemas.ReviewInput);
  assert.ok(schemas.ReviewResponse);
  assert.ok(schemas.NotificationResponse);
  assert.ok(schemas.SupportTicketInput);
  assert.ok(schemas.SupportTicketResponse);
  assert.ok(schemas.DashboardOverviewResponse);
});

// ============================================================================
// 2. JWT AUTHORIZATION MATRIX ACROSS ALL 5 ROLES
// ============================================================================

test('STEP 9 RBAC: Access without token is rejected with 401', async () => {
  const res = await request(app).get('/api/v1/auth/me');
  assert.equal(res.status, 401);
  assert.equal(res.body.success, false);
});

test('STEP 9 RBAC: Access with invalid or expired token is rejected with 401', async () => {
  const resInvalid = await request(app)
    .get('/api/v1/auth/me')
    .set('Authorization', `Bearer ${TOKENS.invalid}`);
  assert.equal(resInvalid.status, 401);

  const resExpired = await request(app)
    .get('/api/v1/auth/me')
    .set('Authorization', `Bearer ${TOKENS.expired}`);
  assert.equal(resExpired.status, 401);

  const resTampered = await request(app)
    .get('/api/v1/auth/me')
    .set('Authorization', `Bearer ${TOKENS.tampered}`);
  assert.equal(resTampered.status, 401);
});

test('STEP 9 RBAC: Tourist can access tourist endpoints, blocked from vendor and admin', async () => {
  const resMe = await request(app)
    .get('/api/v1/auth/me')
    .set('Authorization', `Bearer ${TOKENS.tourist}`);
  assert.equal(resMe.status, 200);
  assert.equal(resMe.body.data.role, 'tourist');

  const resVendor = await request(app)
    .get('/api/v1/vendor/finance/overview')
    .set('Authorization', `Bearer ${TOKENS.tourist}`);
  assert.equal(resVendor.status, 403);

  const resAdmin = await request(app)
    .get('/api/v1/admin/dashboard/overview')
    .set('Authorization', `Bearer ${TOKENS.tourist}`);
  assert.equal(resAdmin.status, 403);
});

test('STEP 9 RBAC: Vendor can access vendor finance, blocked from admin dashboard', async () => {
  const vendorLedgerService = require('../src/services/vendorLedgerService');
  const origOverview = vendorLedgerService.getFinancialOverview;
  vendorLedgerService.getFinancialOverview = async () => ({
    currency: 'ETB',
    currentBalance: 9200,
    availableBalance: 7200
  });

  try {
    const resVendor = await request(app)
      .get('/api/v1/vendor/finance/overview')
      .set('Authorization', `Bearer ${TOKENS.vendor}`);
    assert.equal(resVendor.status, 200);

    const resAdmin = await request(app)
      .get('/api/v1/admin/dashboard/overview')
      .set('Authorization', `Bearer ${TOKENS.vendor}`);
    assert.equal(resAdmin.status, 403);
  } finally {
    vendorLedgerService.getFinancialOverview = origOverview;
  }
});

test('STEP 9 RBAC: Vendor role is blocked from admin role assignment', async () => {
  const resRole = await request(app)
    .put(`/api/v1/admin/users/${FIXTURE_IDS.tourist}/role`)
    .set('Authorization', `Bearer ${TOKENS.vendor}`)
    .send({ role: 'admin' });
  assert.equal(resRole.status, 403);
});

test('STEP 9 RBAC: Unified admin can view admin dashboard and assign roles', async () => {
  prisma.user.count = async () => 10;
  prisma.vendor.groupBy = async () => [];
  prisma.service.count = async () => 5;
  prisma.booking.groupBy = async () => [];
  prisma.payment.aggregate = async () => ({ _sum: { amount: 0 }, _count: { _all: 0 } });
  prisma.commissionTransaction.aggregate = async () => ({ _sum: { commissionAmount: 0, vendorEarning: 0 } });
  prisma.settlement.groupBy = async () => [];
  prisma.refundRequest.count = async () => 0;
  prisma.supportTicket.groupBy = async () => [];
  prisma.review.groupBy = async () => [];
  prisma.auditLog.findMany = async () => [];
  const targetUser = {
    id: FIXTURE_IDS.tourist,
    _id: FIXTURE_IDS.tourist,
    name: 'Target Tourist',
    email: 'tourist@example.com',
    role: 'tourist'
  };
  prisma.user.findUnique = async ({ where }) => {
    if (where.id === FIXTURE_IDS.admin) return { ...TEST_USERS.admin };
    if (where.id === FIXTURE_IDS.tourist) return targetUser;
    return null;
  };
  prisma.user.update = async ({ data }) => ({ ...targetUser, ...data });

  const resDash = await request(app)
    .get('/api/v1/admin/dashboard/overview')
    .set('Authorization', `Bearer ${TOKENS.admin}`);
  assert.equal(resDash.status, 200);
  assert.equal(resDash.body.success, true);

  const resAssign = await request(app)
    .put(`/api/v1/admin/users/${FIXTURE_IDS.tourist}/role`)
    .set('Authorization', `Bearer ${TOKENS.admin}`)
    .send({ role: 'admin' });
  assert.equal(resAssign.status, 200);
  assert.equal(resAssign.body.success, true);
});

test('STEP 9 RBAC: Admin can promote user roles', async () => {
  const targetUser = {
    id: FIXTURE_IDS.tourist,
    _id: FIXTURE_IDS.tourist,
    name: 'Target Tourist',
    email: 'tourist@example.com',
    role: 'tourist'
  };
  prisma.user.findUnique = async ({ where }) => {
    if (where.id === FIXTURE_IDS.admin) return { ...TEST_USERS.admin };
    if (where.id === FIXTURE_IDS.tourist) return targetUser;
    return null;
  };
  prisma.user.update = async ({ data }) => {
    Object.assign(targetUser, data);
    return { ...targetUser };
  };

  const resAssign = await request(app)
    .put(`/api/v1/admin/users/${FIXTURE_IDS.tourist}/role`)
    .set('Authorization', `Bearer ${TOKENS.admin}`)
    .send({ role: 'vendor' });

  assert.equal(resAssign.status, 200);
  assert.equal(targetUser.role, 'vendor');
});

// ============================================================================
// 3. SECURITY & INJECTION DEFENSE
// ============================================================================

test('STEP 9 SECURITY: CSV Formula Injection (DDE) values are sanitized with leading quote', () => {
  const records = [
    { name: '=cmd|"/C calc"!A0', price: '+100-50', note: '@SUM(A1:A10)', code: '-99' }
  ];
  const fields = [
    { label: 'Name', value: 'name' },
    { label: 'Price', value: 'price' },
    { label: 'Note', value: 'note' },
    { label: 'Code', value: 'code' }
  ];

  const csv = convertToCSV(records, fields);
  const rows = csv.split('\r\n');

  assert.ok(rows[1].includes(`"'=cmd|""/C calc""!A0"`));
  assert.ok(rows[1].includes(`"'+100-50"`));
  assert.ok(rows[1].includes(`"'@SUM(A1:A10)"`));
  assert.ok(rows[1].includes(`"'-99"`));
});

test('STEP 9 SECURITY: NoSQL object injection in string inputs is rejected with 400', async () => {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({
      email: { $gt: '' },
      password: 'password123'
    });

  assert.equal(res.status, 400);
  assert.equal(res.body.success, false);
});

test('STEP 9 SECURITY: Mass assignment attack attempting to elevate role in register is ignored or rejected', async () => {
  const res = await request(app)
    .post('/api/v1/auth/register')
    .send({
      name: 'Hacker User',
      email: 'hacker@example.com',
      password: 'Password123!',
      role: 'super_admin'
    });

  assert.equal(res.status, 400);
});

test('STEP 9 SECURITY: IDOR defense - Tourist cannot cancel another tourist booking', async () => {
  prisma.booking.findUnique = async () => ({
    id: FIXTURE_IDS.booking,
    _id: FIXTURE_IDS.booking,
    userId: FIXTURE_IDS.otherTourist,
    status: 'confirmed'
  });

  const res = await request(app)
    .post(`/api/v1/bookings/${FIXTURE_IDS.booking}/cancel`)
    .set('Authorization', `Bearer ${TOKENS.tourist}`)
    .send({ reason: 'Malicious cancellation attempt' });

  assert.equal(res.status, 403);
  assert.equal(res.body.success, false);
});

test('STEP 9 SECURITY: Sensitive authentication fields are omitted from profile responses', async () => {
  const res = await request(app)
    .get('/api/v1/auth/me')
    .set('Authorization', `Bearer ${TOKENS.tourist}`);

  assert.equal(res.status, 200);
  assert.equal(res.body.data.password, undefined);
  assert.equal(res.body.data.resetPasswordToken, undefined);
  assert.equal(res.body.data.emailVerificationToken, undefined);
});
