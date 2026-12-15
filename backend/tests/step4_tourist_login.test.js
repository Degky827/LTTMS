const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const app = require('../src/app');
const { prisma } = require('../src/config/database');

function signTestAccessToken(payload) {
  return jwt.sign(
    payload,
    process.env.JWT_SECRET || 'default-dev-secret-key-change-in-production-64char',
    { expiresIn: '15m' }
  );
}

test('STEP 4 REGISTER: rejects missing consent, short password (<8), and common passwords', async () => {
  const noConsent = await request(app).post('/api/v1/auth/register').send({
    name: 'Abebe Tourist',
    email: 'abebe.noconsent@example.com',
    password: 'StrongPassword99!'
  });
  assert.equal(noConsent.status, 400);

  const shortPass = await request(app).post('/api/v1/auth/register').send({
    name: 'Abebe Tourist',
    email: 'abebe.short@example.com',
    password: 'short1!',
    consentAccepted: true
  });
  assert.equal(shortPass.status, 400);

  const commonPass = await request(app).post('/api/v1/auth/register').send({
    name: 'Abebe Tourist',
    email: 'abebe.common@example.com',
    password: 'password123',
    consentAccepted: true
  });
  assert.equal(commonPass.status, 400);
});

test('STEP 4 REGISTER: stores preferredLanguage and Consent record on valid registration', async () => {
  const origUserFindUnique = prisma.user.findUnique;
  const origUserCreate = prisma.user.create;
  const origConsentCreate = prisma.consent.create;

  let createdUser = null;
  let createdConsent = null;

  prisma.user.findUnique = async () => null;
  prisma.user.create = async ({ data }) => {
    createdUser = { id: 'user_t_step4', ...data };
    return createdUser;
  };
  prisma.consent.create = async ({ data }) => {
    createdConsent = data;
    return { id: 'consent_1', ...data };
  };

  try {
    const res = await request(app).post('/api/v1/auth/register').send({
      name: 'Tigist Tourist',
      email: 'tigist@example.com',
      password: 'UniqueLakePassword!99',
      preferredLanguage: 'am',
      consentAccepted: true,
      consentNoticeVersion: '2026-12-v1'
    });

    assert.equal(res.status, 201);
    assert.equal(createdUser.languagePreference, 'am');
    assert.equal(createdConsent.userId, 'user_t_step4');
    assert.equal(createdConsent.purpose, 'terms_and_privacy');
    assert.equal(createdConsent.granted, true);
    assert.equal(createdConsent.noticeVersion, '2026-12-v1');
  } finally {
    prisma.user.findUnique = origUserFindUnique;
    prisma.user.create = origUserCreate;
    prisma.consent.create = origConsentCreate;
  }
});

test('STEP 4 LOGIN: returns non-revealing errors for bad credentials and lockout', async () => {
  const origUserFindUnique = prisma.user.findUnique;
  const origUserUpdate = prisma.user.update;

  const passwordHash = await bcrypt.hash('CorrectPass!2026', 10);

  // Unknown email -> "Incorrect details"
  prisma.user.findUnique = async () => null;
  const unknownRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'nobody@example.com', password: 'WrongPassword!1' });
  assert.equal(unknownRes.status, 401);
  assert.equal(unknownRes.body.message, 'Incorrect details');

  // Wrong password -> "Incorrect details" (no remaining attempts revealed)
  prisma.user.findUnique = async () => ({
    id: 'user_l_1',
    email: 'known@example.com',
    password: passwordHash,
    role: 'tourist',
    isActive: true,
    isVerified: true,
    loginAttempts: 1,
    lockUntil: null
  });
  prisma.user.update = async ({ data }) => ({ id: 'user_l_1', ...data });

  try {
    const wrongPwRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'known@example.com', password: 'WrongPassword!1' });
    assert.equal(wrongPwRes.status, 401);
    assert.equal(wrongPwRes.body.message, 'Incorrect details');
    assert.equal(/remaining/i.test(wrongPwRes.body.message), false);

    // Locked -> "Too many attempts, try again later"
    prisma.user.findUnique = async () => ({
      id: 'user_l_1',
      email: 'known@example.com',
      password: passwordHash,
      role: 'tourist',
      isActive: true,
      isVerified: true,
      loginAttempts: 5,
      lockUntil: new Date(Date.now() + 15 * 60 * 1000)
    });
    const lockedRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'known@example.com', password: 'WrongPassword!1' });
    assert.equal(lockedRes.status, 423);
    assert.equal(lockedRes.body.message, 'Too many attempts, try again later');
  } finally {
    prisma.user.findUnique = origUserFindUnique;
    prisma.user.update = origUserUpdate;
  }
});

test('STEP 4 GUEST LINKING: requires explicit confirmation and links bookings on verified email', async () => {
  const origUserFindUnique = prisma.user.findUnique;
  const origBookingFindMany = prisma.booking.findMany;
  const origBookingUpdateMany = prisma.booking.updateMany;
  const origAuditCreate = prisma.auditLog.create;

  const auditCalls = [];

  prisma.user.findUnique = async () => ({
    id: 'user_verified_1',
    email: 'guest@example.com',
    role: 'tourist',
    isActive: true,
    isVerified: true,
    isSuspended: false,
    passwordChangedAt: null
  });
  prisma.booking.findMany = async () => [
    { id: 'b1', bookingNumber: 'LT-1001', bookingDate: new Date(), totalAmount: 1500, status: 'confirmed' }
  ];
  prisma.booking.updateMany = async () => ({ count: 1 });
  prisma.auditLog.create = async ({ data }) => {
    auditCalls.push(data);
    return { id: 'a1', ...data };
  };

  try {
    const token = signTestAccessToken({ id: 'user_verified_1', role: 'tourist' });

    const pendingRes = await request(app)
      .get('/api/v1/auth/guest-bookings/pending')
      .set('Cookie', [`accessToken=${token}`]);
    assert.equal(pendingRes.status, 200);
    assert.equal(pendingRes.body.count, 1);

    const noConfirmRes = await request(app)
      .post('/api/v1/auth/guest-bookings/link')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', [`accessToken=${token}`])
      .send({ confirm: false });
    assert.equal(noConfirmRes.status, 400);

    const confirmRes = await request(app)
      .post('/api/v1/auth/guest-bookings/link')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', [`accessToken=${token}`])
      .send({ confirm: true });
    assert.equal(confirmRes.status, 200);
    assert.equal(confirmRes.body.linkedCount, 1);
    assert.equal(auditCalls.some((a) => a.action === 'user.guestBookings.linked'), true);
  } finally {
    prisma.user.findUnique = origUserFindUnique;
    prisma.booking.findMany = origBookingFindMany;
    prisma.booking.updateMany = origBookingUpdateMany;
    prisma.auditLog.create = origAuditCreate;
  }
});

test('STEP 4 ADMIN RBAC: admin role can access /api/v1/admin/vendors while tourist gets 403', async () => {
  const origUserFindUnique = prisma.user.findUnique;
  const origVendorFindMany = prisma.vendor.findMany;
  const origVendorCount = prisma.vendor.count;

  prisma.vendor.findMany = async () => [];
  prisma.vendor.count = async () => 0;

  try {
    prisma.user.findUnique = async () => ({
      id: 'admin_1',
      role: 'admin',
      isActive: true,
      isSuspended: false,
      passwordChangedAt: null
    });
    const adminToken = signTestAccessToken({ id: 'admin_1', role: 'admin' });
    const adminRes = await request(app)
      .get('/api/v1/admin/vendors')
      .set('Cookie', [`accessToken=${adminToken}`]);
    assert.equal(adminRes.status, 200);

    prisma.user.findUnique = async () => ({
      id: 'tourist_1',
      role: 'tourist',
      isActive: true,
      isSuspended: false,
      passwordChangedAt: null
    });
    const touristToken = signTestAccessToken({ id: 'tourist_1', role: 'tourist' });
    const touristRes = await request(app)
      .get('/api/v1/admin/vendors')
      .set('Cookie', [`accessToken=${touristToken}`]);
    assert.equal(touristRes.status, 403);
  } finally {
    prisma.user.findUnique = origUserFindUnique;
    prisma.vendor.findMany = origVendorFindMany;
    prisma.vendor.count = origVendorCount;
  }
});
