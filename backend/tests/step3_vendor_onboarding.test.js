const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const jwt = require('jsonwebtoken');

const app = require('../src/app');
const { prisma } = require('../src/config/database');
const { notifyVendorDecision } = require('../src/services/notifications/vendorNotifier');

function signTestAccessToken(payload) {
  return jwt.sign(
    payload,
    process.env.JWT_SECRET || 'default-dev-secret-key-change-in-production-64char',
    { expiresIn: '15m' }
  );
}

test('STEP 3 VENDOR: register rejects non-pilot businessType and allows pilot registration without upfront licences', async () => {
  const origUserFindUnique = prisma.user.findUnique;
  const origUserCreate = prisma.user.create;
  const origVendorCreate = prisma.vendor.create;
  const origConsentCreate = prisma.consent?.create;

  prisma.user.findUnique = async () => null;
  prisma.user.create = async ({ data }) => ({ id: 'user_v_step3_1', ...data });
  prisma.vendor.create = async ({ data }) => ({ id: 'vendor_step3_1', ...data });
  if (prisma.consent) prisma.consent.create = async ({ data }) => ({ id: 'consent_1', ...data });

  try {
    const nonPilot = await request(app).post('/api/v1/auth/register').send({
      name: 'Abebe Boat',
      email: 'abebe.nonpilot@example.com',
      password: 'StrongPassword123!',
      role: 'vendor',
      businessName: 'Hotel Tana',
      businessType: 'hotel',
      tradeLicenseNumber: 'TL-1001',
      tourismLicenseNumber: 'TB-1001',
      consentAccepted: true
    });
    assert.equal(nonPilot.status, 400);

    const pilotBoat = await request(app).post('/api/v1/auth/register').send({
      name: 'Abebe Boat',
      email: 'abebe.missingtourism@example.com',
      password: 'StrongPassword123!',
      role: 'vendor',
      businessName: 'Tana Boat Tours',
      businessType: 'boat_tour',
      tradeLicenseNumber: 'TL-1001',
      consentAccepted: true
    });
    assert.equal(pilotBoat.status, 201);

    const pilotBird = await request(app).post('/api/v1/auth/register').send({
      name: 'Abebe Bird',
      email: 'abebe.missingtrade@example.com',
      password: 'StrongPassword123!',
      role: 'vendor',
      businessName: 'Tana Bird Walk',
      businessType: 'nature_bird_walk',
      consentAccepted: true
    });
    assert.equal(pilotBird.status, 201);
  } finally {
    prisma.user.findUnique = origUserFindUnique;
    prisma.user.create = origUserCreate;
    prisma.vendor.create = origVendorCreate;
    if (prisma.consent) prisma.consent.create = origConsentCreate;
  }
});

test('STEP 3 VENDOR: register accepts pilot category and stores licence, language, SMS, and Telegram fields', async () => {
  const origUserFindUnique = prisma.user.findUnique;
  const origUserCreate = prisma.user.create;
  const origVendorCreate = prisma.vendor.create;

  let createdVendorData = null;

  prisma.user.findUnique = async () => null;
  prisma.user.create = async ({ data }) => ({
    id: 'user_v_step3',
    ...data
  });
  prisma.vendor.create = async ({ data }) => {
    createdVendorData = data;
    return { id: 'vendor_step3', ...data };
  };

  try {
    const res = await request(app).post('/api/v1/auth/register').send({
      name: 'Selamawit Lodge',
      email: 'selam.lodge@example.com',
      password: 'StrongPassword123!',
      phone: '+251911223344',
      role: 'vendor',
      businessName: 'Zege Eco Lodge',
      businessType: 'eco_lodge',
      location: 'Zege Peninsula',
      businessDesc: 'Solar-powered eco-lodge on Lake Tana',
      contactLanguage: 'am',
      tradeLicenseNumber: 'TL-AMH-2026-88',
      tourismLicenseNumber: 'TB-BDR-441',
      smsNumber: '+251911223344',
      telegramChatId: '987654321',
      consentAccepted: true
    });

    assert.equal(res.status, 201);
    assert.equal(createdVendorData.businessType, 'eco_lodge');
    assert.equal(createdVendorData.contactLanguage, 'am');
    assert.equal(createdVendorData.tradeLicenseNumber, 'TL-AMH-2026-88');
    assert.equal(createdVendorData.tourismLicenseNumber, 'TB-BDR-441');
    assert.equal(createdVendorData.smsNumber, '+251911223344');
    assert.equal(createdVendorData.telegramChatId, '987654321');
    assert.equal(createdVendorData.verificationStatus, 'draft');
  } finally {
    prisma.user.findUnique = origUserFindUnique;
    prisma.user.create = origUserCreate;
    prisma.vendor.create = origVendorCreate;
  }
});

test('STEP 3 VENDOR: rejected vendor can resubmit dossier for review', async () => {
  const origUserFindUnique = prisma.user.findUnique;
  const origVendorFindUnique = prisma.vendor.findUnique;
  const origDocCount = prisma.vendorDocument.count;
  const origVendorUpdate = prisma.vendor.update;
  const origHistoryCreate = prisma.vendorVerificationHistory.create;

  let updatedData = null;

  prisma.user.findUnique = async () => ({
    id: 'user_v_rej',
    role: 'vendor',
    isActive: true,
    isSuspended: false,
    passwordChangedAt: null
  });
  prisma.vendor.findUnique = async () => ({
    id: 'vendor_rej_1',
    userId: 'user_v_rej',
    verificationStatus: 'rejected',
    status: 'rejected',
    rejectionReason: 'Trade licence was blurry'
  });
  prisma.vendorDocument.count = async () => 2;
  prisma.vendor.update = async ({ data }) => {
    updatedData = data;
    return { id: 'vendor_rej_1', ...data };
  };
  prisma.vendorVerificationHistory.create = async ({ data }) => ({ id: 'hist_resub', ...data });

  try {
    const token = signTestAccessToken({ id: 'user_v_rej', role: 'vendor' });
    const res = await request(app)
      .post('/api/v1/vendors/verification/submit')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', [`accessToken=${token}`])
      .send({});

    assert.equal(res.status, 200);
    assert.equal(updatedData.verificationStatus, 'under_review');
    assert.equal(updatedData.status, 'under_review');
  } finally {
    prisma.user.findUnique = origUserFindUnique;
    prisma.vendor.findUnique = origVendorFindUnique;
    prisma.vendorDocument.count = origDocCount;
    prisma.vendor.update = origVendorUpdate;
    prisma.vendorVerificationHistory.create = origHistoryCreate;
  }
});

test('STEP 3 NOTIFIER: mock SMS and Telegram adapter dispatches when configured', async () => {
  const results = await notifyVendorDecision({
    vendor: {
      businessName: 'Tana Boat Tours',
      smsNumber: '+251911000111',
      telegramChatId: '5551234'
    },
    decision: 'approved',
    reason: 'All licences verified'
  });

  assert.equal(results.length, 2);
  assert.deepEqual(
    results.map((r) => ({ channel: r.channel, sent: r.sent, mode: r.mode })),
    [
      { channel: 'sms', sent: true, mode: 'mock' },
      { channel: 'telegram', sent: true, mode: 'mock' }
    ]
  );
});
