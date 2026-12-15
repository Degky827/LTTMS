/**
 * Real PostgreSQL Concurrency Test for Vendor State Machine Locking (FOR UPDATE).
 * DEV ONLY — refuses to run when NODE_ENV=production.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

if (process.env.NODE_ENV === 'production') {
  throw new Error('module3a_pg_concurrency.test.js must NEVER run in NODE_ENV=production');
}

const test = require('node:test');
const assert = require('node:assert/strict');
const { prisma, connectDB, disconnectDB } = require('../src/config/database');
const { transitionVendorStatus } = require('../src/services/vendorStateMachine');

test('PG CONCURRENCY: two simultaneous transitions serialize via FOR UPDATE and write exactly 1 history & 1 audit row', async () => {
  await connectDB();
  const suffix = Date.now();
  const user = await prisma.user.create({
    data: {
      name: `Concurrency Test ${suffix}`,
      email: `conc-${suffix}@laketana.test`,
      phone: `+2519${String(suffix).slice(-8)}`,
      password: 'hashed-password-placeholder',
      role: 'vendor',
      phoneVerified: true
    }
  });
  const vendor = await prisma.vendor.create({
    data: {
      userId: user.id,
      businessName: `Concurrency Boat ${suffix}`,
      businessType: 'boat_tour',
      location: 'Bahir Dar',
      verificationStatus: 'draft',
      status: 'pending'
    }
  });

  try {
    const results = await Promise.allSettled([
      transitionVendorStatus({
        vendorId: vendor.id,
        targetStatus: 'submitted',
        actorId: user.id,
        action: 'vendor.concurrent.submit.1'
      }),
      transitionVendorStatus({
        vendorId: vendor.id,
        targetStatus: 'submitted',
        actorId: user.id,
        action: 'vendor.concurrent.submit.2'
      })
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.equal(rejected[0].reason.code, 'INVALID_STATE_TRANSITION');

    const [historyCount, auditCount] = await Promise.all([
      prisma.vendorVerificationHistory.count({ where: { vendorId: vendor.id } }),
      prisma.auditLog.count({ where: { targetId: vendor.id } })
    ]);
    assert.equal(historyCount, 1);
    assert.equal(auditCount, 1);
  } finally {
    await prisma.auditLog.deleteMany({ where: { targetId: vendor.id } });
    await prisma.vendorVerificationHistory.deleteMany({ where: { vendorId: vendor.id } });
    await prisma.vendor.delete({ where: { id: vendor.id } });
    await prisma.user.delete({ where: { id: user.id } });
    await disconnectDB();
  }
});
