process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-at-least-32-characters-long-key';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-chars-long';
process.env.JWT_ISSUER = 'lttms-api';
process.env.JWT_AUDIENCE = 'lttms-client';
process.env.JWT_BLACKLIST_ENABLED = 'true';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const { prisma } = require('../src/config/database');
const authMiddleware = require('../src/middlewares/auth');
const permissions = require('../src/middlewares/permissions');
const authController = require('../src/controllers/authController');
const adminController = require('../src/controllers/adminController');
const serviceController = require('../src/controllers/serviceController');
const authService = require('../src/services/authService');
const sendEmail = require('../src/utils/email');

const createMockRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    cookies: {},
    clearedCookies: [],
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
    cookie(name, val, options) { this.cookies[name] = { value: val, options }; return this; },
    clearCookie(name) { this.clearedCookies.push(name); delete this.cookies[name]; return this; }
  };
  return res;
};

// ============================================================================
// SECTION 1: ROLE-BASED ACCESS CONTROL (RBAC) & ROLE ISOLATION
// ============================================================================

test('RBAC: 1. Tourist cannot access vendor administration or vendor-only routes', () => {
  const req = {
    user: { id: '654321000000000000000001', role: 'tourist', isActive: true, isVerified: true }
  };
  const res = createMockRes();
  let nextCalled = false;

  authMiddleware.authorize('vendor')(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
  assert.match(res.body.message, /not authorized/i);

  assert.equal(permissions.hasPermission('tourist', 'services:create:own'), false);
  assert.equal(permissions.hasPermission('tourist', 'vendor:profile:manage'), false);
  assert.equal(permissions.hasPermission('tourist', 'bookings:read:own'), true);
});

test('RBAC: 2. Unapproved vendor is blocked by requireApprovedVendor and service controller', async () => {
  const req = {
    user: { id: '654321000000000000000002', role: 'vendor', isActive: true },
    body: { title: 'Boat Tour', price: 100 }
  };
  const res = createMockRes();
  let nextCalled = false;

  const origVendorFindUnique = prisma.vendor.findUnique;
  prisma.vendor.findUnique = async () => ({
    id: 'vendor_001',
    userId: '654321000000000000000002',
    status: 'pending',
    businessName: 'Tana Boats'
  });

  try {
    await authMiddleware.requireApprovedVendor(req, res, () => { nextCalled = true; });
    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.code, 'VENDOR_NOT_APPROVED');
    assert.equal(res.body.vendorStatus, 'pending');

    const serviceRes = createMockRes();
    await serviceController.createService(req, serviceRes);
    assert.equal(serviceRes.statusCode, 403);
    assert.equal(serviceRes.body.code, 'VENDOR_NOT_APPROVED');
  } finally {
    prisma.vendor.findUnique = origVendorFindUnique;
  }
});

test('RBAC: 3. Approved vendor is permitted through requireApprovedVendor', async () => {
  const req = {
    user: { id: '654321000000000000000003', role: 'vendor', isActive: true }
  };
  const res = createMockRes();
  let nextCalled = false;

  const origVendorFindUnique = prisma.vendor.findUnique;
  prisma.vendor.findUnique = async () => ({
    id: 'vendor_002',
    userId: '654321000000000000000003',
    status: 'approved',
    businessName: 'Approved Tana Tours'
  });

  try {
    await authMiddleware.requireApprovedVendor(req, res, () => { nextCalled = true; });
    assert.equal(nextCalled, true);
    assert.ok(req.vendor);
    assert.equal(req.vendor.status, 'approved');
  } finally {
    prisma.vendor.findUnique = origVendorFindUnique;
  }
});

test('RBAC: 4. Admin and super_admin bypass vendor approval check', async () => {
  for (const role of ['admin', 'super_admin']) {
    const req = {
      user: { id: `65432100000000000000000${role === 'admin' ? '4' : '5'}`, role, isActive: true }
    };
    const res = createMockRes();
    let nextCalled = false;

    await authMiddleware.requireApprovedVendor(req, res, () => { nextCalled = true; });
    assert.equal(nextCalled, true);
  }
});

test('RBAC: 5. Support role cannot access unrestricted admin routes', () => {
  const req = { user: { id: '654321000000000000000006', role: 'support', isActive: true } };
  const res = createMockRes();
  let nextCalled = false;

  authMiddleware.authorize('admin', 'super_admin')(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);

  assert.equal(permissions.hasPermission('support', 'users:role:assign'), false);
  assert.equal(permissions.hasPermission('support', 'support:tickets:manage'), true);
  assert.equal(permissions.hasPermission('support', 'bookings:read:support'), true);
});

test('RBAC: 6. Admin cannot assign admin or super_admin roles, nor modify existing admins', async () => {
  const origFindUnique = prisma.user.findUnique;

  try {
    prisma.user.findUnique = async () => ({ id: 'user_target_01', role: 'tourist' });

    const res1 = createMockRes();
    await adminController.assignRole({
      user: { id: 'admin_01', role: 'admin' },
      params: { id: 'user_target_01' },
      body: { role: 'admin' }
    }, res1);
    assert.equal(res1.statusCode, 403);
    assert.match(res1.body.message, /Only super administrators can assign admin or super_admin/i);

    const res2 = createMockRes();
    await adminController.assignRole({
      user: { id: 'admin_01', role: 'admin' },
      params: { id: 'user_target_01' },
      body: { role: 'super_admin' }
    }, res2);
    assert.equal(res2.statusCode, 403);

    prisma.user.findUnique = async () => ({ id: 'admin_02', role: 'admin' });
    const res3 = createMockRes();
    await adminController.assignRole({
      user: { id: 'admin_01', role: 'admin' },
      params: { id: 'admin_02' },
      body: { role: 'tourist' }
    }, res3);
    assert.equal(res3.statusCode, 403);
    assert.match(res3.body.message, /Only super administrators can alter administrator roles/i);
  } finally {
    prisma.user.findUnique = origFindUnique;
  }
});

test('RBAC: 7. Super admin can assign admin role and invalidates user sessions', async () => {
  const origFindUnique = prisma.user.findUnique;
  const origUpdate = prisma.user.update;
  let targetUpdated = false;

  const targetUser = {
    id: '654321000000000000000010',
    _id: '654321000000000000000010',
    name: 'Promoted Admin',
    email: 'newadmin@example.com',
    role: 'tourist'
  };

  prisma.user.findUnique = async () => targetUser;
  prisma.user.update = async ({ data }) => {
    targetUpdated = true;
    return Object.assign(targetUser, data);
  };

  await authService.issueTokenPair(targetUser, false, { ip: '1.2.3.4', userAgent: 'test' });
  assert.ok((await authService.getUserActiveSessions(targetUser.id)).length > 0);

  try {
    const res = createMockRes();
    await adminController.assignRole({
      user: { id: 'super_admin_01', role: 'super_admin' },
      params: { id: targetUser.id },
      body: { role: 'admin' }
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(targetUpdated, true);
    assert.equal(targetUser.role, 'admin');
    assert.equal((await authService.getUserActiveSessions(targetUser.id)).length, 0);
  } finally {
    prisma.user.findUnique = origFindUnique;
    prisma.user.update = origUpdate;
  }
});

test('RBAC: 8. Ownership verification permits owner and blocks unauthorized users', async () => {
  const ownerId = '654321000000000000000020';
  const otherUserId = '654321000000000000000021';
  const adminId = '654321000000000000000022';

  const ownershipMiddleware = authMiddleware.requireOwnership(async () => ownerId);

  const resOwner = createMockRes();
  let ownerPassed = false;
  await ownershipMiddleware({ user: { id: ownerId, role: 'tourist' } }, resOwner, () => { ownerPassed = true; });
  assert.equal(ownerPassed, true);

  const resOther = createMockRes();
  let otherPassed = false;
  await ownershipMiddleware({ user: { id: otherUserId, role: 'tourist' } }, resOther, () => { otherPassed = true; });
  assert.equal(otherPassed, false);
  assert.equal(resOther.statusCode, 403);

  const resAdmin = createMockRes();
  let adminPassed = false;
  await ownershipMiddleware({ user: { id: adminId, role: 'admin' } }, resAdmin, () => { adminPassed = true; });
  assert.equal(adminPassed, true);
});

test('RBAC: 9. requireVerifiedEmail blocks unverified users and allows verified users', () => {
  const resUnverified = createMockRes();
  let unverifiedPassed = false;
  authMiddleware.requireVerifiedEmail({ user: { id: 'u1', isVerified: false } }, resUnverified, () => { unverifiedPassed = true; });
  assert.equal(unverifiedPassed, false);
  assert.equal(resUnverified.statusCode, 403);
  assert.equal(resUnverified.body.code, 'EMAIL_NOT_VERIFIED');

  const resVerified = createMockRes();
  let verifiedPassed = false;
  authMiddleware.requireVerifiedEmail({ user: { id: 'u2', isVerified: true } }, resVerified, () => { verifiedPassed = true; });
  assert.equal(verifiedPassed, true);
});

// ============================================================================
// SECTION 2: PRIVILEGE ESCALATION & MASS ASSIGNMENT DEFENSE
// ============================================================================

test('PRIVILEGE ESCALATION: 10. Profile update strictly ignores privileged fields (role, status, password)', async () => {
  const origFindUnique = prisma.user.findUnique;
  const origUpdate = prisma.user.update;

  const mockUser = {
    id: '654321000000000000000030',
    _id: '654321000000000000000030',
    name: 'Initial Name',
    email: 'user@example.com',
    role: 'tourist',
    isActive: true,
    isSuspended: false,
    phone: '+251911000000',
    bio: 'Initial Bio'
  };

  let capturedUpdateData = null;
  prisma.user.findUnique = async () => mockUser;
  prisma.user.update = async ({ data }) => {
    capturedUpdateData = data;
    return Object.assign(mockUser, data);
  };

  try {
    const req = {
      user: { id: mockUser.id, role: 'tourist' },
      body: {
        name: 'Updated Name',
        phone: '+251922334455',
        bio: 'Updated Bio',
        role: 'super_admin',
        isActive: false,
        isSuspended: true,
        password: 'hacked_password_hash',
        loginAttempts: 99,
        lockUntil: new Date()
      }
    };
    const res = createMockRes();

    await authController.updateProfile(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(capturedUpdateData.name, 'Updated Name');
    assert.equal(capturedUpdateData.phone, '+251922334455');
    assert.equal(capturedUpdateData.bio, 'Updated Bio');
    assert.equal(capturedUpdateData.role, undefined);
    assert.equal(capturedUpdateData.isActive, undefined);
    assert.equal(capturedUpdateData.isSuspended, undefined);
    assert.equal(capturedUpdateData.password, undefined);
  } finally {
    prisma.user.findUnique = origFindUnique;
    prisma.user.update = origUpdate;
  }
});

// ============================================================================
// SECTION 3: USER & SESSION MANAGEMENT
// ============================================================================

test('USER MANAGEMENT: 11. Profile retrieval (/me) returns sanitized user with safe fields only', async () => {
  const origFindUnique = prisma.user.findUnique;

  prisma.user.findUnique = async () => ({
    id: '654321000000000000000040',
    name: 'Secure User',
    email: 'secure@example.com',
    role: 'tourist',
    password: '$2a$12$hashedPasswordShouldNeverBeReturnedInApiPayload',
    verificationToken: 'token_hash_123',
    resetPasswordToken: 'reset_hash_456',
    twoFactorSecret: 'TOTP_SECRET_ABC',
    isActive: true,
    isSuspended: false,
    isVerified: true
  });

  try {
    const res = createMockRes();
    await authController.getMe({ user: { id: '654321000000000000000040' } }, res);

    assert.equal(res.statusCode, 200);
    const data = res.body.data;
    assert.equal(data.name, 'Secure User');
    assert.equal(data.password, undefined);
    assert.equal(data.verificationToken, undefined);
    assert.equal(data.resetPasswordToken, undefined);
    assert.equal(data.twoFactorSecret, undefined);
  } finally {
    prisma.user.findUnique = origFindUnique;
  }
});

test('USER MANAGEMENT: 12. Account status retrieval returns safe diagnostic state', async () => {
  const origFindUnique = prisma.user.findUnique;

  prisma.user.findUnique = async () => ({
    id: '654321000000000000000041',
    email: 'status@example.com',
    role: 'tourist',
    isActive: true,
    isSuspended: false,
    isVerified: true,
    suspendedReason: null,
    isVerified: true,
    twoFactorEnabled: false,
    lockUntil: null,
    loginAttempts: 0,
    createdAt: new Date('2026-01-01')
  });

  try {
    const res = createMockRes();
    await authController.getAccountStatus({ user: { id: '654321000000000000000041' } }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.data.email, 'status@example.com');
    assert.equal(res.body.data.isActive, true);
    assert.equal(res.body.data.isSuspended, false);
    assert.equal(res.body.data.isLocked, false);
    assert.equal(res.body.data.isVerified, true);
  } finally {
    prisma.user.findUnique = origFindUnique;
  }
});

test('USER MANAGEMENT: 13. Session listing and single session revocation', async () => {
  const mockUser = {
    id: '654321000000000000000050',
    email: 'sessionuser@example.com',
    role: 'tourist',
    isActive: true
  };

  await authService.issueTokenPair(mockUser, false, { ip: '10.0.0.1', userAgent: 'Chrome on Mac' });
  await authService.issueTokenPair(mockUser, false, { ip: '10.0.0.2', userAgent: 'Safari on iPhone' });

  const resList = createMockRes();
  await authController.getActiveSessions({ user: mockUser }, resList);
  assert.equal(resList.statusCode, 200);
  assert.ok(resList.body.data.length >= 2);

  const targetSessionId = resList.body.data[0].id;
  const resRevoke = createMockRes();
  await authController.revokeSession({ user: mockUser, params: { id: targetSessionId } }, resRevoke);
  assert.equal(resRevoke.statusCode, 200);

  const resRevokeAgain = createMockRes();
  await authController.revokeSession({ user: mockUser, params: { id: targetSessionId } }, resRevokeAgain);
  assert.equal(resRevokeAgain.statusCode, 404);
});

test('USER MANAGEMENT: 14. Admin account suspension revokes sessions and blocks login & protected routes', async () => {
  const origFindUnique = prisma.user.findUnique;
  const origUpdate = prisma.user.update;

  const hashedPassword = await bcrypt.hash('Password123!', 10);
  const mockUser = {
    id: '654321000000000000000060',
    _id: '654321000000000000000060',
    name: 'Suspended User',
    email: 'suspended@example.com',
    password: hashedPassword,
    role: 'tourist',
    isActive: true,
    isSuspended: false,
    isVerified: true,
    suspendedReason: null,
    lockUntil: null,
    loginAttempts: 0
  };

  prisma.user.findUnique = async ({ where }) => {
    if (where.email === mockUser.email || where.id === mockUser.id) return mockUser;
    return null;
  };
  prisma.user.update = async ({ data }) => Object.assign(mockUser, data);

  try {
    const tokens = await authService.issueTokenPair(mockUser, false, { ip: '1.1.1.1', userAgent: 'Agent' });
    assert.ok((await authService.getUserActiveSessions(mockUser.id)).length > 0);

    const resSuspend = createMockRes();
    await adminController.updateUserStatus({
      user: { id: 'admin_master', role: 'admin' },
      params: { id: mockUser.id },
      body: { isSuspended: true, suspendedReason: 'Terms of service violation' }
    }, resSuspend);
    assert.equal(resSuspend.statusCode, 200);
    assert.equal(mockUser.isSuspended, true);
    assert.equal(mockUser.suspendedReason, 'Terms of service violation');
    assert.equal((await authService.getUserActiveSessions(mockUser.id)).length, 0);

    const resLogin = createMockRes();
    await authController.login({
      body: { email: mockUser.email, password: 'Password123!' },
      headers: { 'user-agent': 'test' },
      ip: '127.0.0.1'
    }, resLogin);
    assert.equal(resLogin.statusCode, 403);
    assert.match(resLogin.body.message, /Account is suspended/i);

    const resProtect = createMockRes();
    let protectPassed = false;
    await authMiddleware.protect({ headers: { authorization: `Bearer ${tokens.accessToken}` } }, resProtect, () => { protectPassed = true; });
    assert.equal(protectPassed, false);
    assert.equal(resProtect.statusCode, 403);
    assert.equal(resProtect.body.code, 'ACCOUNT_SUSPENDED');

    const resReactivate = createMockRes();
    await adminController.updateUserStatus({
      user: { id: 'admin_master', role: 'admin' },
      params: { id: mockUser.id },
      body: { isSuspended: false }
    }, resReactivate);
    assert.equal(resReactivate.statusCode, 200);
    assert.equal(mockUser.isSuspended, false);

    const resLogin2 = createMockRes();
    await authController.login({
      body: { email: mockUser.email, password: 'Password123!' },
      headers: { 'user-agent': 'test' },
      ip: '127.0.0.1'
    }, resLogin2);
    assert.equal(resLogin2.statusCode, 200);
    assert.ok(resLogin2.body.token);
  } finally {
    prisma.user.findUnique = origFindUnique;
    prisma.user.update = origUpdate;
  }
});

test('USER MANAGEMENT: 15. Admin user search, role filtering, status filtering, and sensitive field exclusion', async () => {
  const origFindMany = prisma.user.findMany;
  const origCount = prisma.user.count;
  let capturedWhere = null;

  const mockUsersList = [
    { id: 'u1', name: 'Abebe Bikila', email: 'abebe@example.com', role: 'tourist', isActive: true, isSuspended: false, isVerified: true, password: 'secret' },
    { id: 'u2', name: 'Kebede Vendor', email: 'kebede@example.com', role: 'vendor', isActive: true, isSuspended: false, isVerified: true, password: 'secret' }
  ];

  prisma.user.findMany = async (args) => {
    capturedWhere = args.where;
    return mockUsersList;
  };
  prisma.user.count = async () => mockUsersList.length;

  try {
    const res = createMockRes();
    await adminController.getUsers({
      query: { role: 'vendor', status: 'active', search: 'Kebede', page: '1', limit: '10' }
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.total, 2);
    assert.equal(capturedWhere.role, 'vendor');
    assert.equal(capturedWhere.isActive, true);
    assert.ok(Array.isArray(capturedWhere.OR));
    assert.equal(res.body.data[0].password, undefined);
  } finally {
    prisma.user.findMany = origFindMany;
    prisma.user.count = origCount;
  }
});

// ============================================================================
// SECTION 4: EMAIL WORKFLOWS
// ============================================================================

test('EMAIL WORKFLOW: 16. Verification token generation, expiration, and single-use consumption', async () => {
  const rawToken = 'raw_verification_token_sample_123';
  const hashedToken = crypto.createHash('sha256').update(rawToken).digest('hex');

  const mockUser = {
    id: '654321000000000000000070',
    name: 'Unverified User',
    email: 'unverified@example.com',
    isVerified: false,
    verificationToken: hashedToken,
    verificationTokenExpire: new Date(Date.now() + 24 * 60 * 60 * 1000)
  };

  const origFindFirst = prisma.user.findFirst;
  const origUpdate = prisma.user.update;
  prisma.user.findFirst = async ({ where }) => {
    if (where.verificationToken === hashedToken && mockUser.verificationToken === hashedToken && mockUser.verificationTokenExpire > new Date()) {
      return mockUser;
    }
    return null;
  };
  prisma.user.update = async ({ data }) => Object.assign(mockUser, data);

  try {
    const resValid = createMockRes();
    await authController.verifyEmail({ params: { token: rawToken } }, resValid);
    assert.equal(resValid.statusCode, 200);
    assert.equal(mockUser.isVerified, true);
    assert.equal(mockUser.verificationToken, null);
    assert.equal(mockUser.verificationTokenExpire, null);

    const resReuse = createMockRes();
    await authController.verifyEmail({ params: { token: rawToken } }, resReuse);
    assert.equal(resReuse.statusCode, 400);
  } finally {
    prisma.user.findFirst = origFindFirst;
    prisma.user.update = origUpdate;
  }
});

test('EMAIL WORKFLOW: 17. Resend verification returns privacy-preserving 200 for existing and non-existing accounts', async () => {
  const origFindUnique = prisma.user.findUnique;
  const origUpdate = prisma.user.update;

  try {
    prisma.user.findUnique = async () => null;
    const resNonExisting = createMockRes();
    await authController.resendVerification({ body: { email: 'nobody@example.com' } }, resNonExisting);
    assert.equal(resNonExisting.statusCode, 200);
    assert.match(resNonExisting.body.message, /If an account with that email exists/i);

    let updatedToken = null;
    prisma.user.findUnique = async () => ({ id: 'user_unverified', name: 'Unverified', email: 'real@example.com', isVerified: false });
    prisma.user.update = async ({ data }) => { updatedToken = data.verificationToken; return {}; };

    const resExisting = createMockRes();
    await authController.resendVerification({ body: { email: 'real@example.com' } }, resExisting);
    assert.equal(resExisting.statusCode, 200);
    assert.ok(updatedToken);

    prisma.user.findUnique = async () => ({ id: 'user_verified', email: 'verified@example.com', isVerified: true });
    const resVerified = createMockRes();
    await authController.resendVerification({ body: { email: 'verified@example.com' } }, resVerified);
    assert.equal(resVerified.statusCode, 400);
  } finally {
    prisma.user.findUnique = origFindUnique;
    prisma.user.update = origUpdate;
  }
});

test('EMAIL WORKFLOW: 18. Forgot password returns generic 200 privacy response without user enumeration', async () => {
  const origFindUnique = prisma.user.findUnique;
  const origUpdate = prisma.user.update;

  try {
    prisma.user.findUnique = async () => null;
    const res1 = createMockRes();
    await authController.forgotPassword({ body: { email: 'nonexistent@example.com' } }, res1);
    assert.equal(res1.statusCode, 200);
    assert.match(res1.body.message, /If an account with that email exists/i);

    let resetHash = null;
    prisma.user.findUnique = async () => ({ id: 'real_user', email: 'exists@example.com', name: 'Existing User' });
    prisma.user.update = async ({ data }) => { resetHash = data.resetPasswordToken; return {}; };

    const res2 = createMockRes();
    await authController.forgotPassword({ body: { email: 'exists@example.com' } }, res2);
    assert.equal(res2.statusCode, 200);
    assert.ok(resetHash);
  } finally {
    prisma.user.findUnique = origFindUnique;
    prisma.user.update = origUpdate;
  }
});

test('EMAIL WORKFLOW: 19. Password reset token single-use invalidation and session revocation', async () => {
  const rawToken = 'sample_password_reset_raw_token';
  const hashedToken = crypto.createHash('sha256').update(rawToken).digest('hex');

  const mockUser = {
    id: '654321000000000000000080',
    name: 'Resetting User',
    email: 'resetme@example.com',
    resetPasswordToken: hashedToken,
    resetPasswordExpire: new Date(Date.now() + 10 * 60 * 1000),
    password: 'old_hashed_password',
    loginAttempts: 4
  };

  await authService.issueTokenPair(mockUser, false, { ip: '1.2.3.4', userAgent: 'Browser' });
  assert.ok((await authService.getUserActiveSessions(mockUser.id)).length > 0);

  const origFindFirst = prisma.user.findFirst;
  const origUpdate = prisma.user.update;
  prisma.user.findFirst = async ({ where }) => {
    if (where.resetPasswordToken === hashedToken && mockUser.resetPasswordToken === hashedToken && mockUser.resetPasswordExpire > new Date()) {
      return mockUser;
    }
    return null;
  };
  prisma.user.update = async ({ data }) => Object.assign(mockUser, data);

  try {
    const res = createMockRes();
    await authController.resetPassword({
      params: { token: rawToken },
      body: { password: 'BrandNewSecurePassword123!' }
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(mockUser.resetPasswordToken, null);
    assert.equal(mockUser.resetPasswordExpire, null);
    assert.equal(mockUser.loginAttempts, 0);
    assert.equal((await authService.getUserActiveSessions(mockUser.id)).length, 0);

    const resReuse = createMockRes();
    await authController.resetPassword({
      params: { token: rawToken },
      body: { password: 'AnotherPassword123!' }
    }, resReuse);
    assert.equal(resReuse.statusCode, 400);
  } finally {
    prisma.user.findFirst = origFindFirst;
    prisma.user.update = origUpdate;
  }
});

test('EMAIL WORKFLOW: 20. sendEmail utility handles missing or failing transport gracefully without crashing', async () => {
  const result = await sendEmail({
    to: 'fallback@example.com',
    subject: 'Test Subject',
    template: 'account-status-update',
    context: { name: 'Fallback User', status: 'Active' }
  });
  assert.equal(typeof result, 'boolean');
});
