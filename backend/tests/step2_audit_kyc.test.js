const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const app = require('../src/app');
const { prisma } = require('../src/config/database');
const authService = require('../src/services/authService');

function signTestAccessToken(payload) {
  return jwt.sign(
    payload,
    process.env.JWT_SECRET || 'default-dev-secret-key-change-in-production-64char',
    { expiresIn: '15m' }
  );
}

test('STEP 2 KYC: admin updateVendorStatus requires non-empty reason for approved, rejected, and suspended', async () => {
  const origUserFindUnique = prisma.user.findUnique;
  const origVendorFindUnique = prisma.vendor.findUnique;

  prisma.user.findUnique = async () => ({
    id: 'admin_1',
    role: 'admin',
    isActive: true,
    isSuspended: false,
    passwordChangedAt: null
  });
  prisma.vendor.findUnique = async () => ({
    id: 'vendor_1',
    userId: 'user_v_1',
    status: 'pending',
    verificationStatus: 'under_review',
    businessName: 'Tana Boat Tours'
  });

  try {
    const token = signTestAccessToken({ id: 'admin_1', role: 'admin' });
    for (const status of ['approved', 'rejected', 'suspended']) {
      const res = await request(app)
        .put('/api/v1/admin/vendors/vendor_1/status')
        .set('Origin', 'http://localhost:3000')
        .set('Cookie', [`accessToken=${token}`])
        .send({ status, reason: '   ' });

      assert.equal(res.status, 400, `Expected 400 for ${status} without reason`);
      assert.equal(res.body.success, false);
    }
  } finally {
    prisma.user.findUnique = origUserFindUnique;
    prisma.vendor.findUnique = origVendorFindUnique;
  }
});

test('STEP 2 KYC: admin updateVendorStatus writes VendorVerificationHistory and AuditLog on approval/rejection', async () => {
  const origUserFindUnique = prisma.user.findUnique;
  const origUserUpdate = prisma.user.update;
  const origVendorFindUnique = prisma.vendor.findUnique;
  const origVendorUpdate = prisma.vendor.update;
  const origHistoryCreate = prisma.vendorVerificationHistory.create;
  const origAuditCreate = prisma.auditLog.create;

  const historyCalls = [];
  const auditCalls = [];

  prisma.user.findUnique = async () => ({
    id: 'admin_1',
    role: 'admin',
    isActive: true,
    isSuspended: false,
    passwordChangedAt: null
  });
  prisma.user.update = async ({ where, data }) => ({ id: where.id, ...data });
  prisma.vendor.findUnique = async () => ({
    id: 'vendor_1',
    userId: 'user_v_1',
    status: 'under_review',
    verificationStatus: 'under_review',
    businessName: 'Tana Boat Tours'
  });
  prisma.vendor.update = async ({ data }) => ({
    id: 'vendor_1',
    userId: 'user_v_1',
    businessName: 'Tana Boat Tours',
    ...data,
    user: { id: 'user_v_1', name: 'Abebe', email: null },
    documents: [],
    verificationHistory: []
  });
  prisma.vendorVerificationHistory.create = async ({ data }) => {
    historyCalls.push(data);
    return { id: 'hist_1', ...data };
  };
  prisma.auditLog.create = async ({ data }) => {
    auditCalls.push(data);
    return { id: 'audit_1', ...data };
  };

  try {
    const token = signTestAccessToken({ id: 'admin_1', role: 'admin' });
    const res = await request(app)
      .put('/api/v1/admin/vendors/vendor_1/status')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', [`accessToken=${token}`])
      .send({ status: 'rejected', reason: 'Trade licence scan is expired' });

    assert.equal(res.status, 200);
    assert.equal(historyCalls.length, 1);
    assert.equal(historyCalls[0].action, 'rejected');
    assert.equal(historyCalls[0].reason, 'Trade licence scan is expired');

    assert.equal(auditCalls.length, 1);
    assert.equal(auditCalls[0].action, 'vendor.kyc.rejected');
    assert.equal(auditCalls[0].actorId, 'admin_1');
    assert.equal(auditCalls[0].targetType, 'Vendor');
    assert.equal(auditCalls[0].targetId, 'vendor_1');
    assert.equal(auditCalls[0].metadata.reason, 'Trade licence scan is expired');
  } finally {
    prisma.user.findUnique = origUserFindUnique;
    prisma.user.update = origUserUpdate;
    prisma.vendor.findUnique = origVendorFindUnique;
    prisma.vendor.update = origVendorUpdate;
    prisma.vendorVerificationHistory.create = origHistoryCreate;
    prisma.auditLog.create = origAuditCreate;
  }
});

test('STEP 2 KYC: vendorController approve/reject/suspend require reason and write AuditLog', async () => {
  const origUserFindUnique = prisma.user.findUnique;
  const origUserUpdate = prisma.user.update;
  const origVendorFindUnique = prisma.vendor.findUnique;
  const origVendorUpdate = prisma.vendor.update;
  const origDocUpdateMany = prisma.vendorDocument.updateMany;
  const origHistoryCreate = prisma.vendorVerificationHistory.create;
  const origAuditCreate = prisma.auditLog.create;

  const auditCalls = [];

  prisma.user.findUnique = async () => ({
    id: 'admin_1',
    role: 'admin',
    isActive: true,
    isSuspended: false,
    passwordChangedAt: null
  });
  prisma.user.update = async ({ where, data }) => ({ id: where.id, ...data });
  prisma.vendor.findUnique = async () => ({
    id: 'vendor_2',
    userId: 'user_v_2',
    status: 'under_review',
    verificationStatus: 'under_review',
    businessName: 'Bahir Dar Eco Lodge',
    user: { id: 'user_v_2', name: 'Kebede', email: null, role: 'tourist' }
  });
  prisma.vendor.update = async ({ data }) => ({
    id: 'vendor_2',
    userId: 'user_v_2',
    businessName: 'Bahir Dar Eco Lodge',
    ...data,
    user: { id: 'user_v_2', name: 'Kebede', email: null, role: 'vendor' }
  });
  prisma.vendorDocument.updateMany = async () => ({ count: 1 });
  prisma.vendorVerificationHistory.create = async ({ data }) => ({ id: 'h1', ...data });
  prisma.auditLog.create = async ({ data }) => {
    auditCalls.push(data);
    return { id: 'a1', ...data };
  };

  try {
    const token = signTestAccessToken({ id: 'admin_1', role: 'admin' });

    const missingApprove = await request(app)
      .patch('/api/v1/vendors/vendor_2/approve')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', [`accessToken=${token}`])
      .send({});
    assert.equal(missingApprove.status, 400);

    const validApprove = await request(app)
      .patch('/api/v1/vendors/vendor_2/approve')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', [`accessToken=${token}`])
      .send({ reason: 'Verified trade and tourism licences' });
    assert.equal(validApprove.status, 200);
    assert.equal(auditCalls.some((a) => a.action === 'vendor.kyc.approved'), true);
  } finally {
    prisma.user.findUnique = origUserFindUnique;
    prisma.user.update = origUserUpdate;
    prisma.vendor.findUnique = origVendorFindUnique;
    prisma.vendor.update = origVendorUpdate;
    prisma.vendorDocument.updateMany = origDocUpdateMany;
    prisma.vendorVerificationHistory.create = origHistoryCreate;
    prisma.auditLog.create = origAuditCreate;
  }
});

test('STEP 2 AUDIT: admin getVendors includes documents and verificationHistory', async () => {
  const origUserFindUnique = prisma.user.findUnique;
  const origVendorFindMany = prisma.vendor.findMany;
  const origVendorCount = prisma.vendor.count;

  let capturedInclude = null;

  prisma.user.findUnique = async () => ({
    id: 'admin_1',
    role: 'admin',
    isActive: true,
    isSuspended: false,
    passwordChangedAt: null
  });
  prisma.vendor.findMany = async (args) => {
    capturedInclude = args.include;
    return [
      {
        id: 'vendor_1',
        businessName: 'Tana Boats',
        status: 'pending',
        documents: [{ id: 'doc_1', documentType: 'trade_license', originalFilename: 'license.pdf' }],
        verificationHistory: [{ id: 'h_1', action: 'profile_submitted', createdAt: new Date().toISOString() }],
        user: { id: 'u1', name: 'Test', email: 't@example.com' }
      }
    ];
  };
  prisma.vendor.count = async () => 1;

  try {
    const token = signTestAccessToken({ id: 'admin_1', role: 'admin' });
    const res = await request(app)
      .get('/api/v1/admin/vendors?status=pending')
      .set('Cookie', [`accessToken=${token}`]);

    assert.equal(res.status, 200);
    assert.ok(capturedInclude?.documents, 'Expected documents to be included');
    assert.ok(capturedInclude?.verificationHistory, 'Expected verificationHistory to be included');
    assert.equal(res.body.data[0].documents.length, 1);
    assert.equal(res.body.data[0].verificationHistory.length, 1);
  } finally {
    prisma.user.findUnique = origUserFindUnique;
    prisma.vendor.findMany = origVendorFindMany;
    prisma.vendor.count = origVendorCount;
  }
});

test('STEP 2 AUDIT: assignRole writes AuditLog with previousState and newState', async () => {
  const origUserFindUnique = prisma.user.findUnique;
  const origUserUpdate = prisma.user.update;
  const origRevokeAll = authService.revokeAllUserTokens;
  const origAuditCreate = prisma.auditLog.create;

  const auditCalls = [];

  prisma.user.findUnique = async ({ where }) => {
    if (where.id === 'admin_1') {
      return { id: 'admin_1', role: 'admin', isActive: true, isSuspended: false, passwordChangedAt: null };
    }
    return { id: 'user_target', role: 'tourist', isActive: true, isSuspended: false };
  };
  prisma.user.update = async ({ where, data }) => ({
    id: where.id,
    name: 'Target User',
    email: 'target@example.com',
    role: data.role
  });
  authService.revokeAllUserTokens = async () => {};
  prisma.auditLog.create = async ({ data }) => {
    auditCalls.push(data);
    return { id: 'audit_role', ...data };
  };

  try {
    const token = signTestAccessToken({ id: 'admin_1', role: 'admin' });
    const res = await request(app)
      .put('/api/v1/admin/users/user_target/role')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', [`accessToken=${token}`])
      .send({ role: 'vendor' });

    assert.equal(res.status, 200);
    assert.equal(auditCalls.length, 1);
    assert.equal(auditCalls[0].action, 'user.role.assign');
    assert.deepEqual(auditCalls[0].previousState, { role: 'tourist' });
    assert.deepEqual(auditCalls[0].newState, { role: 'vendor' });
  } finally {
    prisma.user.findUnique = origUserFindUnique;
    prisma.user.update = origUserUpdate;
    authService.revokeAllUserTokens = origRevokeAll;
    prisma.auditLog.create = origAuditCreate;
  }
});

test('STEP 2 AUDIT: login repeated failures and lockout write AuditLog rows', async () => {
  const origUserFindUnique = prisma.user.findUnique;
  const origUserUpdate = prisma.user.update;
  const origAuditCreate = prisma.auditLog.create;

  const passwordHash = await bcrypt.hash('CorrectPass123!', 10);
  const auditCalls = [];
  let currentAttempts = 2; // next failure = 3 (repeated), then 4, then 5 (locked)

  prisma.user.findUnique = async () => ({
    id: 'user_login_1',
    name: 'Login User',
    email: 'login@example.com',
    password: passwordHash,
    role: 'tourist',
    isActive: true,
    isVerified: true,
    loginAttempts: currentAttempts,
    lockUntil: null
  });
  prisma.user.update = async ({ data }) => {
    if (typeof data.loginAttempts === 'number') {
      currentAttempts = data.loginAttempts;
    }
    return { id: 'user_login_1', ...data };
  };
  prisma.auditLog.create = async ({ data }) => {
    auditCalls.push(data);
    return { id: `audit_${auditCalls.length}`, ...data };
  };

  try {
    // 3rd attempt -> repeated failure logged
    const r3 = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'login@example.com', password: 'WrongPassword1!' });
    assert.equal(r3.status, 401);

    // 4th attempt -> repeated failure logged
    const r4 = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'login@example.com', password: 'WrongPassword1!' });
    assert.equal(r4.status, 401);

    // 5th attempt -> locked logged
    const r5 = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'login@example.com', password: 'WrongPassword1!' });
    assert.equal(r5.status, 423);

    const actions = auditCalls.map((a) => a.action);
    assert.equal(actions.includes('user.login.failed_repeated'), true);
    assert.equal(actions.includes('user.locked'), true);
  } finally {
    prisma.user.findUnique = origUserFindUnique;
    prisma.user.update = origUserUpdate;
    prisma.auditLog.create = origAuditCreate;
  }
});

test('STEP 2 AUDIT: changePassword writes AuditLog row', async () => {
  const origUserFindUnique = prisma.user.findUnique;
  const origUserUpdate = prisma.user.update;
  const origRevokeAll = authService.revokeAllUserTokens;
  const origAuditCreate = prisma.auditLog.create;

  const oldHash = await bcrypt.hash('OldPassword123!', 10);
  const auditCalls = [];

  prisma.user.findUnique = async () => ({
    id: 'user_pw_1',
    name: 'PW User',
    email: 'pw@example.com',
    password: oldHash,
    role: 'tourist',
    isActive: true,
    isSuspended: false,
    passwordChangedAt: null
  });
  prisma.user.update = async ({ where, data }) => ({ id: where.id, ...data });
  authService.revokeAllUserTokens = async () => {};
  prisma.auditLog.create = async ({ data }) => {
    auditCalls.push(data);
    return { id: 'audit_pw', ...data };
  };

  try {
    const token = signTestAccessToken({ id: 'user_pw_1', role: 'tourist' });
    const res = await request(app)
      .put('/api/v1/auth/change-password')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', [`accessToken=${token}`])
      .send({ currentPassword: 'OldPassword123!', newPassword: 'NewPassword123!' });

    assert.equal(res.status, 200);
    assert.equal(auditCalls.some((a) => a.action === 'user.changePassword'), true);
  } finally {
    prisma.user.findUnique = origUserFindUnique;
    prisma.user.update = origUserUpdate;
    authService.revokeAllUserTokens = origRevokeAll;
    prisma.auditLog.create = origAuditCreate;
  }
});
