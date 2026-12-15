/**
 * Real PostgreSQL Concurrency Test for Module 4a Idempotency-Key:
 * Two simultaneous POST /vendors/me/documents calls with the same Idempotency-Key
 * must result in only ONE VendorDocument row (no duplicate version).
 * DEV ONLY — refuses to run when NODE_ENV=production.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

if (process.env.NODE_ENV === 'production') {
  throw new Error('module4a_pg_idempotency.test.js must NEVER run in NODE_ENV=production');
}
process.env.STORAGE_DRIVER = 'local';

const test = require('node:test');
const assert = require('node:assert/strict');
const { prisma, connectDB, disconnectDB } = require('../src/config/database');
const { uploadMyKycDocument } = require('../src/controllers/kycOnboardingController');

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

const MINIMAL_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');

test('PG IDEMPOTENCY CONCURRENCY: two simultaneous uploads with same Idempotency-Key create one document version', async () => {
  await connectDB();
  const suffix = Date.now() + 77;
  const user = await prisma.user.create({
    data: {
      name: `Idem User ${suffix}`,
      email: `idem-${suffix}@laketana.test`,
      phone: `+2519${String(suffix).slice(-8)}`,
      password: 'hashed-password-placeholder',
      role: 'vendor',
      phoneVerified: true
    }
  });
  await prisma.consent.create({
    data: {
      userId: user.id,
      purpose: 'kyc_processing',
      noticeVersion: '2026-12-v1-draft',
      granted: true
    }
  });
  const vendor = await prisma.vendor.create({
    data: {
      userId: user.id,
      businessName: `Idem Boat ${suffix}`,
      businessType: 'boat_tour',
      location: 'Bahir Dar',
      verificationStatus: 'draft',
      status: 'pending'
    }
  });

  const reqA = {
    user: { id: user.id },
    headers: { 'idempotency-key': `pg-idem-${suffix}`, 'user-agent': 'test' },
    ip: '127.0.0.1',
    body: { documentType: 'trade_licence' },
    file: { buffer: MINIMAL_PDF, originalname: 'trade.pdf', mimetype: 'application/pdf' }
  };
  const reqB = { ...reqA };
  const resA = makeRes();
  const resB = makeRes();

  try {
    await Promise.all([uploadMyKycDocument(reqA, resA), uploadMyKycDocument(reqB, resB)]);

    const codes = [resA.statusCode, resB.statusCode].sort();
    assert.deepEqual(codes, [200, 201]);

    const docs = await prisma.vendorDocument.findMany({ where: { vendorId: vendor.id } });
    assert.equal(docs.length, 1);
    assert.equal(docs[0].version, 1);
  } finally {
    await prisma.auditLog.deleteMany({ where: { actorId: user.id } });
    await prisma.vendorDocument.deleteMany({ where: { vendorId: vendor.id } });
    await prisma.vendor.deleteMany({ where: { id: vendor.id } });
    await prisma.consent.deleteMany({ where: { userId: user.id } });
    await prisma.user.deleteMany({ where: { id: user.id } });
    await disconnectDB();
  }
});
