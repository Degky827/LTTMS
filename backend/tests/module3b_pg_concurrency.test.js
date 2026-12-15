/**
 * Real PostgreSQL Concurrency Test for Two Admins Deciding Simultaneously.
 * DEV ONLY — refuses to run when NODE_ENV=production.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

if (process.env.NODE_ENV === 'production') {
  throw new Error('module3b_pg_concurrency.test.js must NEVER run in NODE_ENV=production');
}

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const jwt = require('jsonwebtoken');

const app = require('../src/app');
const { prisma, connectDB, disconnectDB } = require('../src/config/database');

test('PG CONCURRENCY (3b): two admins deciding simultaneously -> one 200, one 409, 1 history, 1 audit, 1 outbox', async () => {
  await connectDB();
  const suffix = Date.now();

  const vendorUser = await prisma.user.create({
    data: {
      name: `Vendor 3b ${suffix}`,
      email: `v3b-${suffix}@laketana.test`,
      phone: `+2519${String(suffix).slice(-8)}`,
      password: 'hashed-password-placeholder',
      role: 'vendor',
      phoneVerified: true
    }
  });
  const admin1 = await prisma.user.create({
    data: {
      name: `Admin1 3b ${suffix}`,
      email: `a1-${suffix}@laketana.test`,
      phone: `+2517${String(suffix).slice(-8)}`,
      password: 'hashed-password-placeholder',
      role: 'admin'
    }
  });
  const admin2 = await prisma.user.create({
    data: {
      name: `Admin2 3b ${suffix}`,
      email: `a2-${suffix}@laketana.test`,
      phone: `+2517${String(suffix + 1).slice(-8)}`,
      password: 'hashed-password-placeholder',
      role: 'admin'
    }
  });

  const vendor = await prisma.vendor.create({
    data: {
      userId: vendorUser.id,
      businessName: `Admin Conc Boat ${suffix}`,
      businessType: 'boat_tour',
      location: 'Bahir Dar',
      verificationStatus: 'under_review',
      status: 'pending',
      requiredDocsSnapshot: []
    }
  });

  const jwtSecret = process.env.JWT_SECRET;
  const t1 = jwt.sign({ id: admin1.id, role: 'admin' }, jwtSecret, { expiresIn: '15m' });
  const t2 = jwt.sign({ id: admin2.id, role: 'admin' }, jwtSecret, { expiresIn: '15m' });

  try {
    const [r1, r2] = await Promise.all([
      request(app)
        .post(`/api/v1/admin/vendors/${vendor.id}/decision`)
        .set('Authorization', `Bearer ${t1}`)
        .send({ decision: 'reject', reason: 'Admin 1 decision' }),
      request(app)
        .post(`/api/v1/admin/vendors/${vendor.id}/decision`)
        .set('Authorization', `Bearer ${t2}`)
        .send({ decision: 'approve' })
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409]);

    const [historyCount, auditCount, outboxCount] = await Promise.all([
      prisma.vendorVerificationHistory.count({ where: { vendorId: vendor.id } }),
      prisma.auditLog.count({ where: { targetId: vendor.id } }),
      prisma.notification.count({ where: { recipientId: vendorUser.id, type: 'vendor_kyc_status' } })
    ]);
    assert.equal(historyCount, 1);
    assert.equal(auditCount, 1);
    assert.equal(outboxCount, 1);
  } finally {
    await prisma.notification.deleteMany({ where: { recipientId: vendorUser.id } });
    await prisma.auditLog.deleteMany({ where: { targetId: vendor.id } });
    await prisma.vendorVerificationHistory.deleteMany({ where: { vendorId: vendor.id } });
    await prisma.vendor.delete({ where: { id: vendor.id } });
    await prisma.user.deleteMany({ where: { id: { in: [vendorUser.id, admin1.id, admin2.id] } } });
    await disconnectDB();
  }
});
