const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');
const jwt = require('jsonwebtoken');

const app = require('../src/app');
const { prisma } = require('../src/config/database');
const authService = require('../src/services/authService');
const { setKycStorageOverride, createLocalStorageDriver } = require('../src/storage');
const { KYC_UPLOAD_DIR } = require('../src/utils/fileUploadSecurity');

function signTestAccessToken(payload) {
  return jwt.sign(
    payload,
    process.env.JWT_SECRET || 'default-dev-secret-key-change-in-production-64char',
    { expiresIn: '15m' }
  );
}

test('STEP 5 PRIVACY: GET /api/v1/auth/me/export returns JSON export and writes AuditLog', async () => {
  const origUserFindUnique = prisma.user.findUnique;
  const origConsentFindMany = prisma.consent.findMany;
  const origVendorFindUnique = prisma.vendor.findUnique;
  const origBookingFindMany = prisma.booking.findMany;
  const origReviewFindMany = prisma.review.findMany;
  const origTicketFindMany = prisma.supportTicket.findMany;
  const origAuditCreate = prisma.auditLog.create;

  const auditCalls = [];

  prisma.user.findUnique = async () => ({
    id: 'user_exp_1',
    name: 'Abebe Export',
    email: 'export@example.com',
    phone: '+251911223344',
    role: 'tourist',
    languagePreference: 'am',
    isActive: true,
    isVerified: true,
    isSuspended: false,
    passwordChangedAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });
  prisma.consent.findMany = async () => [{ id: 'c1', purpose: 'terms_and_privacy', granted: true }];
  prisma.vendor.findUnique = async () => null;
  prisma.booking.findMany = async () => [{ id: 'b1', bookingNumber: 'LT-101', totalAmount: 1200 }];
  prisma.review.findMany = async () => [];
  prisma.supportTicket.findMany = async () => [];
  prisma.auditLog.create = async ({ data }) => {
    auditCalls.push(data);
    return { id: 'a_exp', ...data };
  };

  try {
    const token = signTestAccessToken({ id: 'user_exp_1', role: 'tourist' });
    const res = await request(app)
      .get('/api/v1/auth/me/export')
      .set('Cookie', [`accessToken=${token}`]);

    assert.equal(res.status, 200);
    assert.match(res.headers['content-disposition'] || '', /attachment; filename="lttms-my-data-user_exp_1\.json"/);
    assert.equal(res.body.user.email, 'export@example.com');
    assert.equal(res.body.consents.length, 1);
    assert.equal(res.body.bookings.length, 1);
    assert.equal(auditCalls.some((a) => a.action === 'user.data.export'), true);
  } finally {
    setKycStorageOverride(null);
    prisma.user.findUnique = origUserFindUnique;
    prisma.consent.findMany = origConsentFindMany;
    prisma.vendor.findUnique = origVendorFindUnique;
    prisma.booking.findMany = origBookingFindMany;
    prisma.review.findMany = origReviewFindMany;
    prisma.supportTicket.findMany = origTicketFindMany;
    prisma.auditLog.create = origAuditCreate;
  }
});

test('STEP 5 PRIVACY: POST /api/v1/auth/me/deletion-request creates request, logs audit, and blocks duplicates', async () => {
  const origUserFindUnique = prisma.user.findUnique;
  const origDeletionRequest = prisma.deletionRequest;
  prisma.deletionRequest = prisma.deletionRequest || {};
  const origDelFindFirst = prisma.deletionRequest.findFirst;
  const origDelCreate = prisma.deletionRequest.create;
  const origAuditCreate = prisma.auditLog.create;

  const auditCalls = [];
  let pendingRow = null;

  prisma.user.findUnique = async () => ({
    id: 'user_del_1',
    role: 'tourist',
    isActive: true,
    isSuspended: false,
    passwordChangedAt: null
  });
  prisma.deletionRequest.findFirst = async () => pendingRow;
  prisma.deletionRequest.create = async ({ data }) => {
    pendingRow = { id: 'del_req_1', ...data };
    return pendingRow;
  };
  prisma.auditLog.create = async ({ data }) => {
    auditCalls.push(data);
    return { id: 'a_del', ...data };
  };

  try {
    const token = signTestAccessToken({ id: 'user_del_1', role: 'tourist' });

    const firstRes = await request(app)
      .post('/api/v1/auth/me/deletion-request')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', [`accessToken=${token}`])
      .send({ reason: 'No longer travelling' });
    assert.equal(firstRes.status, 201);
    assert.equal(auditCalls.some((a) => a.action === 'user.deletion.requested'), true);

    const dupRes = await request(app)
      .post('/api/v1/auth/me/deletion-request')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', [`accessToken=${token}`])
      .send({ reason: 'Again' });
    assert.equal(dupRes.status, 409);
  } finally {
    setKycStorageOverride(null);
    prisma.user.findUnique = origUserFindUnique;
    if (origDeletionRequest) {
      prisma.deletionRequest.findFirst = origDelFindFirst;
      prisma.deletionRequest.create = origDelCreate;
    } else {
      delete prisma.deletionRequest;
    }
    prisma.auditLog.create = origAuditCreate;
  }
});

test('STEP 5 PRIVACY: Admin approves deletion request, deletes KYC object, anonymizes user, and writes AuditLog', async () => {
  setKycStorageOverride(createLocalStorageDriver());
  const origUserFindUnique = prisma.user.findUnique;
  const origUserUpdate = prisma.user.update;
  const origDeletionRequest = prisma.deletionRequest;
  prisma.deletionRequest = prisma.deletionRequest || {};
  const origDelFindUnique = prisma.deletionRequest.findUnique;
  const origDelUpdate = prisma.deletionRequest.update;
  const origVendorFindUnique = prisma.vendor.findUnique;
  const origDocDeleteMany = prisma.vendorDocument.deleteMany;
  const origRevokeAll = authService.revokeAllUserTokens;
  const origAuditCreate = prisma.auditLog.create;

  fs.mkdirSync(KYC_UPLOAD_DIR, { recursive: true });
  const kycFilename = 'step5-delete-test.pdf';
  const kycPath = path.join(KYC_UPLOAD_DIR, kycFilename);
  fs.writeFileSync(kycPath, '%PDF-1.4\n%test\n');

  let updatedUser = null;
  const auditCalls = [];

  prisma.user.findUnique = async () => ({
    id: 'admin_1',
    role: 'admin',
    isActive: true,
    isSuspended: false,
    passwordChangedAt: null
  });
  prisma.deletionRequest.findUnique = async () => ({
    id: 'del_req_99',
    userId: 'user_vendor_del',
    status: 'pending',
    user: { id: 'user_vendor_del', email: 'v@example.com', role: 'vendor' }
  });
  prisma.vendor.findUnique = async () => ({
    id: 'vendor_del_1',
    userId: 'user_vendor_del',
    documents: [{ id: 'doc_del_1', fileUrl: `kyc://${kycFilename}` }]
  });
  prisma.vendorDocument.deleteMany = async () => ({ count: 1 });
  prisma.user.update = async ({ data }) => {
    updatedUser = data;
    return { id: 'user_vendor_del', ...data };
  };
  authService.revokeAllUserTokens = async () => {};
  prisma.deletionRequest.update = async ({ data }) => ({ id: 'del_req_99', ...data });
  prisma.auditLog.create = async ({ data }) => {
    auditCalls.push(data);
    return { id: 'a_del_app', ...data };
  };

  try {
    const token = signTestAccessToken({ id: 'admin_1', role: 'admin' });

    const missingNotes = await request(app)
      .put('/api/v1/admin/privacy/deletion-requests/del_req_99')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', [`accessToken=${token}`])
      .send({ decision: 'approved', notes: '  ' });
    assert.equal(missingNotes.status, 400);

    const approveRes = await request(app)
      .put('/api/v1/admin/privacy/deletion-requests/del_req_99')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', [`accessToken=${token}`])
      .send({ decision: 'approved', notes: 'Verified identity and fulfilled Proclamation 1321/2024 erasure' });
    assert.equal(approveRes.status, 200);
    assert.equal(fs.existsSync(kycPath), false, 'Expected KYC file to be deleted from storage');
    assert.equal(updatedUser.isActive, false);
    assert.equal(updatedUser.name, 'Deleted User');
    assert.equal(auditCalls.some((a) => a.action === 'user.deletion.approved'), true);
  } finally {
    if (fs.existsSync(kycPath)) fs.unlinkSync(kycPath);
    prisma.user.findUnique = origUserFindUnique;
    prisma.user.update = origUserUpdate;
    if (origDeletionRequest) {
      prisma.deletionRequest.findUnique = origDelFindUnique;
      prisma.deletionRequest.update = origDelUpdate;
    } else {
      delete prisma.deletionRequest;
    }
    prisma.vendor.findUnique = origVendorFindUnique;
    prisma.vendorDocument.deleteMany = origDocDeleteMany;
    authService.revokeAllUserTokens = origRevokeAll;
    prisma.auditLog.create = origAuditCreate;
  }
});
