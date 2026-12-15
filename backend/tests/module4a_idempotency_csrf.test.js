/**
 * Module 4a Backend Tests:
 * 1. Idempotency-Key on POST /vendors/me/documents (repeat / dropped-connection retry returns existing version, no duplicate).
 * 2. Idempotency-Key isolation across different vendors.
 * 3. CSRF protection on cookie-authenticated state-changing routes (missing Origin in prod, untrusted Origin, allowed Origin, Bearer bypass).
 */
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.STORAGE_DRIVER = 'local';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key-for-module4a-1234567890';
process.env.DATA_ENCRYPTION_KEY = process.env.DATA_ENCRYPTION_KEY || '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const { prisma } = require('../src/config/database');
const { config } = require('../src/config/env');
const { uploadMyKycDocument } = require('../src/controllers/kycOnboardingController');
const { protect, cookieCsrfMiddleware } = require('../src/middlewares/auth');
const jwt = require('jsonwebtoken');

function makeRes() {
  const res = {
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
  return res;
}

const MINIMAL_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');

test('IDEMPOTENCY-KEY: repeat upload (dropped-connection retry) returns existing document without creating new version', async () => {
  const origUserFind = prisma.user.findUnique;
  const origVendorFind = prisma.vendor.findUnique;
  const origConsentFind = prisma.consent.findFirst;
  const origDocFindFirst = prisma.vendorDocument.findFirst;
  const origDocFindMany = prisma.vendorDocument.findMany;
  const origTx = prisma.$transaction;

  const storedDocs = [];
  prisma.user.findUnique = async () => ({ id: 'u-idem-1', phoneVerified: true });
  prisma.consent.findFirst = async () => ({ id: 'c-1', granted: true });
  prisma.vendor.findUnique = async () => ({ id: 'v-idem-1', userId: 'u-idem-1', verificationStatus: 'draft' });
  prisma.vendorDocument.findMany = async () => storedDocs;
  prisma.vendorDocument.findFirst = async ({ where }) => {
    if (where.idempotencyKey) {
      return storedDocs.find((d) => d.vendorId === where.vendorId && d.idempotencyKey === where.idempotencyKey) || null;
    }
    return null;
  };
  prisma.$transaction = async (fn) => {
    const tx = {
      vendorDocument: {
        updateMany: async () => ({ count: 0 }),
        create: async ({ data }) => {
          const row = { id: `doc-${storedDocs.length + 1}`, ...data, createdAt: new Date() };
          storedDocs.push(row);
          return row;
        }
      },
      auditLog: { create: async () => ({ id: 'audit-1' }) }
    };
    return fn(tx);
  };

  try {
    const baseReq = {
      user: { id: 'u-idem-1' },
      headers: { 'idempotency-key': 'upload-key-abc-123', 'user-agent': 'test' },
      ip: '127.0.0.1',
      body: { documentType: 'trade_licence' },
      file: { buffer: MINIMAL_PDF, originalname: 'trade.pdf', mimetype: 'application/pdf' }
    };

    const res1 = makeRes();
    await uploadMyKycDocument(baseReq, res1);
    assert.equal(res1.statusCode, 201, JSON.stringify(res1.body));
    assert.equal(res1.body.data.version, 1);
    assert.equal(storedDocs.length, 1);

    // Retry with same Idempotency-Key (simulating client retry after dropped response)
    const res2 = makeRes();
    await uploadMyKycDocument(baseReq, res2);
    assert.equal(res2.statusCode, 200);
    assert.equal(res2.body.idempotentReplay, true);
    assert.equal(res2.body.data.id, res1.body.data.id);
    assert.equal(storedDocs.length, 1);

    // Same Idempotency-Key with different documentType -> 409
    const resDiffType = makeRes();
    await uploadMyKycDocument({ ...baseReq, body: { documentType: 'tin_certificate' } }, resDiffType);
    assert.equal(resDiffType.statusCode, 409);
    assert.equal(resDiffType.body.code, 'IDEMPOTENCY_KEY_CONFLICT');

    // Same Idempotency-Key with different file -> 409
    const resDiffFile = makeRes();
    await uploadMyKycDocument(
      { ...baseReq, file: { buffer: Buffer.from('%PDF-1.4\n%different\n%%EOF\n'), originalname: 'other.pdf', mimetype: 'application/pdf' } },
      resDiffFile
    );
    assert.equal(resDiffFile.statusCode, 409);
    assert.equal(resDiffFile.body.code, 'IDEMPOTENCY_KEY_CONFLICT');
  } finally {
    prisma.user.findUnique = origUserFind;
    prisma.vendor.findUnique = origVendorFind;
    prisma.consent.findFirst = origConsentFind;
    prisma.vendorDocument.findFirst = origDocFindFirst;
    prisma.vendorDocument.findMany = origDocFindMany;
    prisma.$transaction = origTx;
  }
});

test('IDEMPOTENCY-KEY ISOLATION: same key for different vendors creates separate documents', async () => {
  const origUserFind = prisma.user.findUnique;
  const origVendorFind = prisma.vendor.findUnique;
  const origConsentFind = prisma.consent.findFirst;
  const origDocFindFirst = prisma.vendorDocument.findFirst;
  const origDocFindMany = prisma.vendorDocument.findMany;
  const origTx = prisma.$transaction;

  const storedDocs = [];
  prisma.user.findUnique = async ({ where }) => ({ id: where.id, phoneVerified: true });
  prisma.consent.findFirst = async () => ({ id: 'c-1', granted: true });
  prisma.vendor.findUnique = async ({ where }) => ({
    id: where.userId === 'u-a' ? 'v-a' : 'v-b',
    userId: where.userId,
    verificationStatus: 'draft'
  });
  prisma.vendorDocument.findMany = async ({ where }) => storedDocs.filter((d) => d.vendorId === where.vendorId);
  prisma.vendorDocument.findFirst = async ({ where }) => {
    if (where.idempotencyKey) {
      return storedDocs.find((d) => d.vendorId === where.vendorId && d.idempotencyKey === where.idempotencyKey) || null;
    }
    return null;
  };
  prisma.$transaction = async (fn) => {
    const tx = {
      vendorDocument: {
        updateMany: async () => ({ count: 0 }),
        create: async ({ data }) => {
          const row = { id: `doc-${storedDocs.length + 1}`, ...data, createdAt: new Date() };
          storedDocs.push(row);
          return row;
        }
      },
      auditLog: { create: async () => ({ id: 'audit-1' }) }
    };
    return fn(tx);
  };

  try {
    const resA = makeRes();
    await uploadMyKycDocument(
      {
        user: { id: 'u-a' },
        headers: { 'idempotency-key': 'shared-key-1', 'user-agent': 'test' },
        ip: '127.0.0.1',
        body: { documentType: 'trade_licence' },
        file: { buffer: MINIMAL_PDF, originalname: 'a.pdf', mimetype: 'application/pdf' }
      },
      resA
    );
    const resB = makeRes();
    await uploadMyKycDocument(
      {
        user: { id: 'u-b' },
        headers: { 'idempotency-key': 'shared-key-1', 'user-agent': 'test' },
        ip: '127.0.0.1',
        body: { documentType: 'trade_licence' },
        file: { buffer: MINIMAL_PDF, originalname: 'b.pdf', mimetype: 'application/pdf' }
      },
      resB
    );
    assert.equal(resA.statusCode, 201, JSON.stringify(resA.body));
    assert.equal(resB.statusCode, 201, JSON.stringify(resB.body));
    assert.notEqual(resA.body.data.id, resB.body.data.id);
    assert.equal(storedDocs.length, 2);
  } finally {
    prisma.user.findUnique = origUserFind;
    prisma.vendor.findUnique = origVendorFind;
    prisma.consent.findFirst = origConsentFind;
    prisma.vendorDocument.findFirst = origDocFindFirst;
    prisma.vendorDocument.findMany = origDocFindMany;
    prisma.$transaction = origTx;
  }
});

test('CSRF PROTECTION: cookie-authenticated POST without Origin/Referer in production returns 403', async () => {
  const origProd = config.isProduction;
  config.isProduction = true;
  try {
    const token = jwt.sign({ id: 'u-csrf' }, process.env.JWT_SECRET);
    const req = {
      method: 'POST',
      headers: {},
      cookies: { accessToken: token },
      mockUser: { id: 'u-csrf', isActive: true, isSuspended: false }
    };
    const res = makeRes();
    let nextCalled = false;
    await protect(req, res, () => { nextCalled = true; });
    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.code, 'CSRF_ORIGIN_MISMATCH');
  } finally {
    config.isProduction = origProd;
  }
});

test('CSRF PROTECTION: cookie-authenticated POST from untrusted Origin returns 403', async () => {
  const req = {
    method: 'POST',
    headers: { origin: 'https://evil-attacker.example' },
    cookies: { refreshToken: 'rt-123' }
  };
  const res = makeRes();
  let nextCalled = false;
  cookieCsrfMiddleware(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, 'CSRF_ORIGIN_MISMATCH');
});

test('CSRF PROTECTION: cookie-authenticated POST from allowed Origin passes', async () => {
  const allowedOrigin = (Array.isArray(config.ALLOWED_ORIGINS) && config.ALLOWED_ORIGINS[0]) || 'http://localhost:3000';
  const req = {
    method: 'POST',
    headers: { origin: allowedOrigin },
    cookies: { refreshToken: 'rt-123' }
  };
  const res = makeRes();
  let nextCalled = false;
  cookieCsrfMiddleware(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
});

test('CSRF PROTECTION: Bearer-authenticated POST without Origin passes', async () => {
  const req = {
    method: 'POST',
    headers: { authorization: 'Bearer some-jwt' },
    cookies: { refreshToken: 'rt-123' }
  };
  const res = makeRes();
  let nextCalled = false;
  cookieCsrfMiddleware(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
});
