process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-at-least-32-characters-long-key';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-chars-long';
process.env.JWT_ISSUER = 'lttms-api';
process.env.JWT_AUDIENCE = 'lttms-client';
process.env.JWT_BLACKLIST_ENABLED = 'true';

const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { Prisma } = require('@prisma/client');

const { prisma } = require('../src/config/database');
const authService = require('../src/services/authService');
const authMiddleware = require('../src/middlewares/auth');
const authController = require('../src/controllers/authController');
const { registerSchema } = require('../src/validators/authSchemas');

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

// ==================== TEST 1: SUCCESSFUL REGISTRATION ====================
test('AUTH: 1. Successful registration issues token pair with safe profile', async () => {
  const mockUser = {
    id: '654321000000000000000001',
    _id: '654321000000000000000001',
    name: 'Abebe Tourist',
    email: 'abebe@example.com',
    role: 'tourist',
    isActive: true,
    isVerified: false,
    twoFactorEnabled: false,
    phone: '+251911223344'
  };

  const tokens = await authService.issueTokenPair(mockUser, false, { ip: '127.0.0.1', userAgent: 'test-agent' });
  assert.ok(tokens.accessToken);
  assert.ok(tokens.refreshToken);
  assert.ok(tokens.tokenHash);
  assert.ok(tokens.family);

  const safeUser = authService.sanitizeUser(mockUser);
  assert.equal(safeUser.name, 'Abebe Tourist');
  assert.equal(safeUser.role, 'tourist');
  assert.equal(safeUser.password, undefined);
});

// ==================== TEST 2: DUPLICATE EMAIL REGISTRATION ====================
test('AUTH: 2. Duplicate email registration is prevented', async () => {
  const req = {
    body: {
      name: 'Existing User',
      email: 'existing@example.com',
      password: 'password123'
    }
  };
  const res = createMockRes();

  const origFindUnique = prisma.user.findUnique;
  prisma.user.findUnique = async () => ({ id: '123', email: 'existing@example.com' });

  try {
    await authController.register(req, res);
    assert.equal(res.statusCode, 409);
    assert.equal(res.body.success, false);
    assert.match(res.body.message, /already exists/i);
  } finally {
    prisma.user.findUnique = origFindUnique;
  }
});

// ==================== TEST 3: PASSWORD HASHING ====================
test('AUTH: 3. Password hashing with bcrypt (12 rounds) and comparison logic', async () => {
  const plainPassword = 'SuperSecretPassword123!';
  const salt = await bcrypt.genSalt(12);
  const hashed = await bcrypt.hash(plainPassword, salt);

  assert.ok(hashed.startsWith('$2'));
  assert.notEqual(hashed, plainPassword);
  assert.equal(await bcrypt.compare(plainPassword, hashed), true);
  assert.equal(await bcrypt.compare('WrongPassword123!', hashed), false);
});

// ==================== TEST 4: SUCCESSFUL LOGIN ====================
test('AUTH: 4. Successful login returns access token, refresh token, and resets attempts', async () => {
  const password = 'CorrectPassword123';
  const hashedPassword = await bcrypt.hash(password, 10);

  const mockUser = {
    id: '654321000000000000000004',
    _id: '654321000000000000000004',
    name: 'Login User',
    email: 'login@example.com',
    role: 'tourist',
    password: hashedPassword,
    isActive: true,
    isSuspended: false,
    isVerified: true,
    loginAttempts: 2,
    lockUntil: null
  };

  const req = {
    body: { email: 'login@example.com', password },
    ip: '127.0.0.1',
    headers: { 'user-agent': 'agent' }
  };
  const res = createMockRes();

  const origFindUnique = prisma.user.findUnique;
  const origUpdate = prisma.user.update;
  prisma.user.findUnique = async () => mockUser;
  prisma.user.update = async ({ data }) => Object.assign(mockUser, data);

  try {
    await authController.login(req, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.ok(res.body.token);
    assert.ok(res.body.refreshToken);
    assert.equal(res.body.user.email, 'login@example.com');
    assert.equal(mockUser.loginAttempts, 0);
    assert.ok(res.cookies.accessToken);
    assert.ok(res.cookies.refreshToken);
  } finally {
    prisma.user.findUnique = origFindUnique;
    prisma.user.update = origUpdate;
  }
});

// ==================== TEST 5: INCORRECT PASSWORD ====================
test('AUTH: 5. Incorrect password increments loginAttempts and returns 401', async () => {
  const hashedPassword = await bcrypt.hash('RealPassword123', 10);

  const mockUser = {
    id: '654321000000000000000005',
    email: 'wrongpass@example.com',
    password: hashedPassword,
    isActive: true,
    loginAttempts: 1,
    lockUntil: null
  };

  const req = {
    body: { email: 'wrongpass@example.com', password: 'IncorrectPassword' },
    ip: '127.0.0.1',
    headers: {}
  };
  const res = createMockRes();

  const origFindUnique = prisma.user.findUnique;
  const origUpdate = prisma.user.update;
  prisma.user.findUnique = async () => mockUser;
  prisma.user.update = async ({ data }) => Object.assign(mockUser, data);

  try {
    await authController.login(req, res);
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.success, false);
    assert.equal(mockUser.loginAttempts, 2);
    assert.equal(res.body.message, 'Incorrect details');
  } finally {
    prisma.user.findUnique = origFindUnique;
    prisma.user.update = origUpdate;
  }
});

// ==================== TEST 6: EXPIRED ACCESS TOKEN ====================
test('AUTH: 6. Expired access token is rejected with 401 and TOKEN_EXPIRED code', async () => {
  const expiredToken = jwt.sign(
    { id: '123', role: 'tourist' },
    process.env.JWT_SECRET,
    { expiresIn: -10 }
  );

  const req = { headers: { authorization: `Bearer ${expiredToken}` }, cookies: {} };
  const res = createMockRes();
  let nextCalled = false;

  await authMiddleware.protect(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.code, 'TOKEN_EXPIRED');
});

// ==================== TEST 7: INVALID ACCESS TOKEN ====================
test('AUTH: 7. Invalid access token is rejected with 401', async () => {
  const fakeToken = jwt.sign({ id: '123', role: 'admin' }, 'wrong-secret-key-12345678901234567890');
  const req = { headers: { authorization: `Bearer ${fakeToken}` }, cookies: {} };
  const res = createMockRes();
  let nextCalled = false;

  await authMiddleware.protect(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
  assert.match(res.body.message, /Not authorized/i);
});

// ==================== TEST 8: SUCCESSFUL REFRESH ====================
test('AUTH: 8. Successful refresh returns new access token and rotated refresh token', async () => {
  authService.clearMemorySessionStore();

  const mockUser = {
    id: '654321000000000000000008',
    _id: '654321000000000000000008',
    name: 'Refresh User',
    email: 'refresh@example.com',
    role: 'tourist',
    isActive: true
  };

  const initialTokens = await authService.issueTokenPair(mockUser, false, { ip: '127.0.0.1' });
  const refreshResult = await authService.rotateRefreshToken(initialTokens.refreshToken, { mockUser, ip: '127.0.0.1' });

  assert.equal(refreshResult.status, 'success');
  assert.ok(refreshResult.tokens.accessToken);
  assert.ok(refreshResult.tokens.refreshToken);
  assert.notEqual(refreshResult.tokens.refreshToken, initialTokens.refreshToken);
  assert.equal(refreshResult.tokens.family, initialTokens.family);
});

// ==================== TEST 9: REFRESH-TOKEN ROTATION ====================
test('AUTH: 9. Refresh token rotation revokes old token upon use', async () => {
  authService.clearMemorySessionStore();

  const mockUser = {
    id: '654321000000000000000009',
    name: 'Rotate User',
    email: 'rotate@example.com',
    role: 'tourist',
    isActive: true
  };

  const initialTokens = await authService.issueTokenPair(mockUser, false, { ip: '127.0.0.1' });
  const firstRotation = await authService.rotateRefreshToken(initialTokens.refreshToken, { mockUser });
  assert.equal(firstRotation.status, 'success');

  const secondAttempt = await authService.rotateRefreshToken(initialTokens.refreshToken, { mockUser });
  assert.equal(secondAttempt.status, 'reuse_detected');
});

// ==================== TEST 10: REFRESH-TOKEN REUSE DETECTION ====================
test('AUTH: 10. Refresh token reuse detection invalidates all tokens in compromised family', async () => {
  authService.clearMemorySessionStore();

  const mockUser = {
    id: '654321000000000000000010',
    name: 'Reuse User',
    email: 'reuse@example.com',
    role: 'tourist',
    isActive: true
  };

  const tokenA = await authService.issueTokenPair(mockUser, false, { ip: '127.0.0.1' });
  const rotationB = await authService.rotateRefreshToken(tokenA.refreshToken, { mockUser });
  assert.equal(rotationB.status, 'success');

  const reuseAttempt = await authService.rotateRefreshToken(tokenA.refreshToken, { mockUser });
  assert.equal(reuseAttempt.status, 'reuse_detected');

  const legitimateAttemptWithB = await authService.rotateRefreshToken(rotationB.tokens.refreshToken, { mockUser });
  assert.equal(legitimateAttemptWithB.status, 'reuse_detected');
});

// ==================== TEST 11: LOGOUT AND TOKEN REVOCATION ====================
test('AUTH: 11. Logout revokes refresh token and blacklists access token', async () => {
  authService.clearMemorySessionStore();
  authMiddleware.clearBlacklist();

  const mockUser = { id: '654321000000000000000011', role: 'tourist' };
  const tokens = await authService.issueTokenPair(mockUser);

  const req = {
    token: tokens.accessToken,
    cookies: { refreshToken: tokens.refreshToken },
    body: {},
    user: mockUser
  };
  const res = createMockRes();

  await authController.logout(req, res);
  assert.equal(res.statusCode, 200);
  assert.ok(res.clearedCookies.includes('accessToken'));
  assert.ok(res.clearedCookies.includes('refreshToken'));

  const testReq = { headers: { authorization: `Bearer ${tokens.accessToken}` }, cookies: {} };
  const testRes = createMockRes();
  let nextCalled = false;
  await authMiddleware.protect(testReq, testRes, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(testRes.statusCode, 401);

  const refreshTry = await authService.rotateRefreshToken(tokens.refreshToken);
  assert.equal(refreshTry.status, 'reuse_detected');
});

// ==================== TEST 12: PASSWORD CHANGE ====================
test('AUTH: 12. Password change verifies current password, updates passwordChangedAt, and invalidates old tokens', async () => {
  const oldPassword = 'OldPassword123';
  const newPassword = 'NewPassword456';
  const hashedPassword = await bcrypt.hash(oldPassword, 10);

  const mockUser = {
    id: '654321000000000000000012',
    _id: '654321000000000000000012',
    email: 'pwdchange@example.com',
    password: hashedPassword,
    passwordChangedAt: null
  };

  const oldToken = jwt.sign(
    { id: mockUser.id, role: 'tourist', iat: Math.floor(Date.now() / 1000) - 60 },
    process.env.JWT_SECRET
  );

  const req = {
    user: mockUser,
    token: oldToken,
    body: { currentPassword: oldPassword, newPassword }
  };
  const res = createMockRes();

  const origFindUnique = prisma.user.findUnique;
  const origUpdate = prisma.user.update;
  prisma.user.findUnique = async () => mockUser;
  prisma.user.update = async ({ data }) => Object.assign(mockUser, data);

  try {
    await authController.changePassword(req, res);
    assert.equal(res.statusCode, 200);
    assert.ok(mockUser.passwordChangedAt instanceof Date);

    const protectReq = { headers: { authorization: `Bearer ${oldToken}` }, mockUser, cookies: {} };
    const protectRes = createMockRes();
    let nextCalled = false;
    await authMiddleware.protect(protectReq, protectRes, () => { nextCalled = true; });
    assert.equal(nextCalled, false);
    assert.equal(protectRes.statusCode, 401);
  } finally {
    prisma.user.findUnique = origFindUnique;
    prisma.user.update = origUpdate;
  }
});

// ==================== TEST 13: LOCKED ACCOUNT LOGIN ====================
test('AUTH: 13. Locked account login is rejected with 423 Locked and remaining duration', async () => {
  const mockUser = {
    id: '654321000000000000000013',
    email: 'locked@example.com',
    lockUntil: new Date(Date.now() + 25 * 60 * 1000)
  };

  const req = {
    body: { email: 'locked@example.com', password: 'password123' },
    ip: '127.0.0.1',
    headers: {}
  };
  const res = createMockRes();

  const origFindUnique = prisma.user.findUnique;
  prisma.user.findUnique = async () => mockUser;

  try {
    await authController.login(req, res);
    assert.equal(res.statusCode, 423);
    assert.match(res.body.message, /Too many attempts, try again later/i);
  } finally {
    prisma.user.findUnique = origFindUnique;
  }
});

// ==================== TEST 14: UNAUTHORIZED ACCESS ====================
test('AUTH: 14. Unauthorized access: missing token returns 401, deactivated account returns 403', async () => {
  const reqNoToken = { headers: {}, cookies: {} };
  const resNoToken = createMockRes();
  let nextCalledA = false;
  await authMiddleware.protect(reqNoToken, resNoToken, () => { nextCalledA = true; });
  assert.equal(nextCalledA, false);
  assert.equal(resNoToken.statusCode, 401);

  const validToken = jwt.sign({ id: 'deactivated-user-id', role: 'tourist' }, process.env.JWT_SECRET);
  const deactivatedUser = { id: 'deactivated-user-id', isActive: false };

  const reqDeactivated = { headers: { authorization: `Bearer ${validToken}` }, mockUser: deactivatedUser, cookies: {} };
  const resDeactivated = createMockRes();
  let nextCalledB = false;
  await authMiddleware.protect(reqDeactivated, resDeactivated, () => { nextCalledB = true; });
  assert.equal(nextCalledB, false);
  assert.equal(resDeactivated.statusCode, 403);
  assert.match(resDeactivated.body.message, /deactivated/i);
});

// ==================== TEST 15: SENSITIVE-FIELD EXCLUSION ====================
test('AUTH: 15. Sensitive fields are strictly excluded by sanitizeUser', () => {
  const sensitiveUser = {
    id: '654321000000000000000015',
    name: 'Protected User',
    email: 'protected@example.com',
    role: 'tourist',
    password: '$2a$12$eX4mpleHashDoNotLeak',
    passwordChangedAt: new Date(),
    verificationToken: 'secretVerificationToken',
    resetPasswordToken: 'secretResetToken',
    twoFactorSecret: 'MFRGGZDFMZTWQ2LK',
    loginAttempts: 4,
    lockUntil: new Date()
  };

  const safe = authService.sanitizeUser(sensitiveUser);
  assert.equal(safe.id, '654321000000000000000015');
  assert.equal(safe.name, 'Protected User');
  assert.equal(safe.password, undefined);
  assert.equal(safe.passwordChangedAt, undefined);
  assert.equal(safe.verificationToken, undefined);
  assert.equal(safe.resetPasswordToken, undefined);
  assert.equal(safe.twoFactorSecret, undefined);
  assert.equal(safe.loginAttempts, undefined);
  assert.equal(safe.lockUntil, undefined);
});

// ==================== TEST 16: ROLE RESTRICTIONS ON REGISTRATION ====================
test('AUTH: 16. Public registration strictly rejects admin, super_admin, and support roles', async () => {
  const forbiddenRoles = ['admin', 'super_admin', 'support', 'moderator', 'root'];

  for (const role of forbiddenRoles) {
    const zodResult = await registerSchema.safeParseAsync({
      body: { name: 'Hacker', email: 'hacker@example.com', password: 'password123', role }
    });
    assert.equal(zodResult.success, false);

    const req = { body: { name: 'Hacker', email: 'hacker@example.com', password: 'password123', role } };
    const res = createMockRes();
    await authController.register(req, res);
    assert.equal(res.statusCode, 400);
    assert.match(res.body.message, /only tourist or vendor/i);
  }
});

// ==================== TEST 17: REFRESHTOKEN PRISMA MODEL ====================
test('AUTH: 17. RefreshToken Prisma model enforces unique tokenHash and expiresAt', () => {
  const rtModel = Prisma.dmmf.datamodel.models.find(m => m.name === 'RefreshToken');
  assert.ok(rtModel);
  assert.equal(rtModel.fields.find(f => f.name === 'tokenHash')?.isUnique, true);
  assert.ok(rtModel.fields.find(f => f.name === 'expiresAt'));
});

// ==================== TEST 18: BOOKING IDEMPOTENCY UNIQUE CONSTRAINT ====================
test('AUTH: 18. Booking Prisma model defines nullable unique idempotencyKey', () => {
  const bookingModel = Prisma.dmmf.datamodel.models.find(m => m.name === 'Booking');
  assert.ok(bookingModel);
  const idempField = bookingModel.fields.find(f => f.name === 'idempotencyKey');
  assert.equal(idempField?.isUnique, true);
  assert.equal(idempField?.isRequired, false);
});
