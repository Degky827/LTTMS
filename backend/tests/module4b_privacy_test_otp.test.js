/**
 * Module 4b Backend Tests:
 * 1. Bilingual privacy notice (marked draft pending legal review).
 * 2. Purpose-specific consent recording, listing, and withdrawal with AuditLog.
 * 3. Invalid consent purpose rejection.
 * 4. Test-only OTP hook absent in production and active only when NODE_ENV=test.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key-for-module4b-1234567890';
process.env.DATA_ENCRYPTION_KEY = process.env.DATA_ENCRYPTION_KEY || '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const { prisma } = require('../src/config/database');
const privacyController = require('../src/controllers/privacyController');
const { getTestLastOtp } = require('../src/services/otpService');

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(p) {
      this.body = p;
      return this;
    }
  };
}

test('PRIVACY NOTICE: returns draft notice with version, pendingLegalReview=true, and bilingual en/am text', async () => {
  const res = makeRes();
  await privacyController.getPrivacyNotice({}, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.isDraft, true);
  assert.equal(res.body.data.pendingLegalReview, true);
  assert.ok(res.body.data.version);
  assert.ok(res.body.data.notices.en.draftBanner);
  assert.ok(res.body.data.notices.am.draftBanner);
});

test('CONSENT RECORD & WITHDRAWAL: records purpose-specific consent, writes AuditLog, and supports withdrawal', async () => {
  const origConsentCreate = prisma.consent.create;
  const origConsentFindMany = prisma.consent.findMany;
  const origAuditCreate = prisma.auditLog.create;

  const consents = [];
  const audits = [];
  prisma.consent.create = async ({ data }) => {
    const row = { id: `c-${consents.length + 1}`, ...data, timestamp: new Date() };
    consents.push(row);
    return row;
  };
  prisma.consent.findMany = async ({ where }) => consents.filter((c) => c.userId === where.userId).reverse();
  prisma.auditLog.create = async ({ data }) => {
    audits.push(data);
    return { id: `a-${audits.length}` };
  };

  try {
    const resGrant = makeRes();
    await privacyController.recordConsent(
      { user: { id: 'u-priv-1' }, body: { purpose: 'kyc_processing', noticeVersion: '2026-12-v1-draft' }, ip: '127.0.0.1', headers: {} },
      resGrant
    );
    assert.equal(resGrant.statusCode, 201);
    assert.equal(resGrant.body.data.granted, true);
    assert.equal(audits[0].action, 'user.consent.granted');

    const resWithdraw = makeRes();
    await privacyController.withdrawConsent(
      { user: { id: 'u-priv-1' }, body: { purpose: 'kyc_processing', noticeVersion: '2026-12-v1-draft' }, ip: '127.0.0.1', headers: {} },
      resWithdraw
    );
    assert.equal(resWithdraw.statusCode, 201);
    assert.equal(resWithdraw.body.data.granted, false);
    assert.equal(audits[1].action, 'user.consent.withdrawn');

    const resList = makeRes();
    await privacyController.getMyConsents({ user: { id: 'u-priv-1' } }, resList);
    assert.equal(resList.statusCode, 200);
    assert.equal(resList.body.data.consents.kyc_processing.granted, false);
  } finally {
    prisma.consent.create = origConsentCreate;
    prisma.consent.findMany = origConsentFindMany;
    prisma.auditLog.create = origAuditCreate;
  }
});

test('CONSENT INVALID PURPOSE: rejects unknown consent purpose with 400', async () => {
  const res = makeRes();
  await privacyController.recordConsent(
    { user: { id: 'u-priv-1' }, body: { purpose: 'unknown_marketing' }, headers: {} },
    res
  );
  assert.equal(res.statusCode, 400);
});

test('TEST OTP HOOK PRODUCTION GUARD: absent from auth router and throws when NODE_ENV=production', () => {
  const prevEnv = process.env.NODE_ENV;
  const authRoutePath = require.resolve(path.join(__dirname, '../src/routes/auth.js'));
  delete require.cache[authRoutePath];
  process.env.NODE_ENV = 'production';
  process.env.OTP_PEPPER = 'prod-pepper-at-least-32-chars-long-0001';
  process.env.TELEGRAM_WEBHOOK_SECRET = 'prod-tg-secret-at-least-32-chars-long-01';
  try {
    const prodRouter = require(authRoutePath);
    const paths = prodRouter.stack.filter((l) => l.route).map((l) => l.route.path);
    assert.equal(paths.includes('/test/last-otp'), false);
    assert.throws(() => getTestLastOtp('+251900000000', 'phone_verify'), /disabled outside NODE_ENV=test/);
  } finally {
    process.env.NODE_ENV = prevEnv;
    delete require.cache[authRoutePath];
  }
});

test('TEST OTP HOOK TEST ENV: mounts /test/last-otp only when NODE_ENV=test', () => {
  const prevEnv = process.env.NODE_ENV;
  const authRoutePath = require.resolve(path.join(__dirname, '../src/routes/auth.js'));
  delete require.cache[authRoutePath];
  if (typeof jest !== 'undefined' && typeof jest.resetModules === 'function') jest.resetModules();
  process.env.NODE_ENV = 'test';
  try {
    const testRouter = require(authRoutePath);
    const paths = testRouter.stack.filter((l) => l.route).map((l) => l.route.path);
    assert.equal(paths.includes('/test/last-otp'), true);
  } finally {
    process.env.NODE_ENV = prevEnv;
    delete require.cache[authRoutePath];
    if (typeof jest !== 'undefined' && typeof jest.resetModules === 'function') jest.resetModules();
  }
});
