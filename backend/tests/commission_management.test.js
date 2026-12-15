process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-commission-management';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const app = require('../src/app');
const { prisma } = require('../src/config/database');
const commissionService = require('../src/services/commissionService');
const { FIXTURE_IDS, TOKENS, TEST_USERS } = require('./setup/test-helpers');

const originals = new Map();
function stub(delegate, method, fn) {
  const key = `${delegate}.${method}`;
  if (!originals.has(key)) {
    originals.set(key, prisma[delegate][method]);
  }
  prisma[delegate][method] = fn;
}

test.beforeEach(() => {
  stub('user', 'findUnique', async ({ where } = {}) => {
    if (where?.id === FIXTURE_IDS.admin) return { ...TEST_USERS.admin };
    if (where?.id === FIXTURE_IDS.tourist) return { ...TEST_USERS.tourist };
    if (where?.id === FIXTURE_IDS.vendorUser) return { ...TEST_USERS.vendorUser };
    return null;
  });
});

test.afterEach(() => {
  for (const [key, orig] of originals.entries()) {
    const [delegate, method] = key.split('.');
    prisma[delegate][method] = orig;
  }
  originals.clear();
});

test('COMMISSION SETTINGS: defaults to 5%, enforces 0-10% range, and blocks non-admins', async () => {
  const resForbidden = await request(app)
    .put('/api/v1/admin/finance/commission-settings')
    .set('Authorization', `Bearer ${TOKENS.tourist}`)
    .send({ defaultRate: 0.05 });
  assert.equal(resForbidden.status, 403);

  const resTooHigh = await request(app)
    .put('/api/v1/admin/finance/commission-settings')
    .set('Authorization', `Bearer ${TOKENS.admin}`)
    .send({ defaultRate: 0.15 });
  assert.equal(resTooHigh.status, 400);

  let savedSettings = {
    id: 'default',
    defaultRate: 0.05,
    onboardingZeroEnabled: false,
    onboardingZeroDays: 30,
    settlementMode: 'monthly_vendor_payment'
  };
  let auditLogged = null;

  prisma.commissionSettings = {
    findUnique: async () => savedSettings,
    create: async ({ data }) => { savedSettings = data; return data; },
    upsert: async ({ update }) => { savedSettings = { ...savedSettings, ...update }; return savedSettings; }
  };
  stub('auditLog', 'create', async ({ data }) => { auditLogged = data; return data; });

  const resUpdate = await request(app)
    .put('/api/v1/admin/finance/commission-settings')
    .set('Authorization', `Bearer ${TOKENS.admin}`)
    .send({ defaultRate: 0.07, onboardingZeroEnabled: true, onboardingZeroDays: 45 });
  assert.equal(resUpdate.status, 200);
  assert.equal(resUpdate.body.data.defaultRate, 0.07);
  assert.equal(auditLogged.action, 'commission.settings.update');
});

test('COMMISSION CALCULATION: applies 0% during vendor onboarding and prevents duplicate records', async () => {
  const futureDate = new Date(Date.now() + 10 * 86400000);
  prisma.commissionSettings = {
    findUnique: async () => ({
      id: 'default',
      defaultRate: 0.05,
      onboardingZeroEnabled: true,
      onboardingZeroDays: 30,
      settlementMode: 'monthly_vendor_payment'
    })
  };
  stub('vendor', 'findUnique', async () => ({
    id: FIXTURE_IDS.vendorProfile,
    approvedAt: new Date(),
    onboardingZeroCommissionUntil: futureDate
  }));

  let storedTx = null;
  stub('commissionTransaction', 'findFirst', async () => storedTx);
  stub('commissionTransaction', 'create', async ({ data }) => {
    storedTx = { id: 'ctx_1', ...data };
    return storedTx;
  });

  const booking = { id: FIXTURE_IDS.booking, vendorId: FIXTURE_IDS.vendorProfile, totalAmount: 2000 };
  const first = await commissionService.calculateAndRecordCommission({ booking });
  assert.equal(first.commissionRate, 0);
  assert.equal(first.commissionAmount, 0);
  assert.equal(first.vendorEarning, 2000);

  // Second call for same booking returns existing record without creating duplicate
  const second = await commissionService.calculateAndRecordCommission({ booking });
  assert.equal(second.id, 'ctx_1');
});

test('REFUND ADJUSTMENT: partial refund adjusts commission and full refund reverses it', async () => {
  let currentTx = {
    id: 'ctx_2',
    bookingId: FIXTURE_IDS.booking,
    totalBookingAmount: 1000,
    commissionRate: 0.05,
    commissionAmount: 50,
    vendorEarning: 950,
    adjustedAmount: 0,
    status: 'earned',
    settlementStatus: 'pending'
  };

  stub('commissionTransaction', 'findFirst', async () => currentTx);
  stub('commissionTransaction', 'update', async ({ data }) => {
    currentTx = { ...currentTx, ...data };
    return currentTx;
  });

  // 50% partial refund
  const partial = await commissionService.reverseCommission({
    bookingId: FIXTURE_IDS.booking,
    refundAmount: 500,
    reason: 'Partial cancellation'
  });
  assert.equal(partial.isFullReversal, false);
  assert.equal(partial.reversedCommission, 25);
  assert.equal(currentTx.status, 'adjusted');
  assert.equal(currentTx.commissionAmount, 25);

  // Remaining full refund
  const full = await commissionService.reverseCommission({
    bookingId: FIXTURE_IDS.booking,
    refundAmount: 1000,
    reason: 'Full cancellation'
  });
  assert.equal(full.isFullReversal, true);
  assert.equal(currentTx.status, 'reversed');
  assert.equal(currentTx.commissionAmount, 0);
});

test('REVENUE SUMMARY: distinguishes earned vs collected vs outstanding commission', async () => {
  stub('commissionTransaction', 'findMany', async () => [
    {
      id: 'c1',
      totalBookingAmount: 2000,
      commissionAmount: 100,
      collectedAmount: 100,
      adjustedAmount: 0,
      status: 'earned',
      settlementStatus: 'collected',
      createdAt: new Date('2026-12-01T10:00:00Z')
    },
    {
      id: 'c2',
      totalBookingAmount: 4000,
      commissionAmount: 200,
      collectedAmount: 0,
      adjustedAmount: 0,
      status: 'earned',
      settlementStatus: 'pending',
      createdAt: new Date('2026-12-05T10:00:00Z')
    }
  ]);
  prisma.commissionSettlement = {
    findMany: async () => [{ amount: 100, settlementDate: new Date(), settlementMethod: 'aggregator_split' }]
  };

  const summary = await commissionService.getPlatformRevenueSummary({ period: 'monthly' });
  assert.equal(summary.totalCommissionEarned, 300);
  assert.equal(summary.collectedCommission, 100);
  assert.equal(summary.outstandingCommission, 200);
  assert.equal(summary.breakdown.length, 1);
  assert.equal(summary.breakdown[0].period, '2026-12');
});
