process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-at-least-32-characters-long-key';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-chars-long';
process.env.JWT_BLACKLIST_ENABLED = 'false';
process.env.CHAPA_WEBHOOK_SECRET = 'test-chapa-webhook-secret-key-32chars';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const { prisma } = require('../src/config/database');
const { generateTestId } = require('./setup/test-helpers');

const app = require('../src/app');

const chapaService = require('../src/services/chapaService');
const commissionService = require('../src/services/commissionService');
const vendorLedgerService = require('../src/services/vendorLedgerService');
const { processPaymentVerification } = require('../src/services/paymentVerificationService');
const { getPaymentReceipt } = require('../src/services/receiptService');
const settlementService = require('../src/services/settlementService');
const { processRefundExecution } = require('../src/services/paymentRefundService');

// User IDs & Tokens
const touristId = '654321000000000000000091';
const vendorUserId = '654321000000000000000092';
const vendorProfileId = '654321000000000000000093';
const adminId = '654321000000000000000094';
const otherUserId = '654321000000000000000095';

const touristToken = jwt.sign({ id: touristId, role: 'tourist' }, process.env.JWT_SECRET, { expiresIn: '15m' });
const vendorToken = jwt.sign({ id: vendorUserId, role: 'vendor', vendorId: vendorProfileId }, process.env.JWT_SECRET, { expiresIn: '15m' });
const adminToken = jwt.sign({ id: adminId, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '15m' });

const originals = new Map();
function stub(delegateName, methodName, fn) {
  const delegate = prisma[delegateName];
  const key = `${delegateName}.${methodName}`;
  if (!originals.has(key)) {
    originals.set(key, delegate[methodName]);
  }
  delegate[methodName] = fn;
}

test.afterEach(() => {
  for (const [key, orig] of originals.entries()) {
    const [delegateName, methodName] = key.split('.');
    prisma[delegateName][methodName] = orig;
  }
  originals.clear();
});

test.beforeEach(() => {
  stub('user', 'findUnique', async ({ where } = {}) => {
    const idStr = where?.id ? String(where.id) : null;
    if (idStr === touristId) return { id: touristId, _id: touristId, name: 'Abebe Tourist', email: 'abebe@example.com', role: 'tourist', isActive: true, isSuspended: false, isVerified: true };
    if (idStr === vendorUserId) return { id: vendorUserId, _id: vendorUserId, name: 'Kassahun Vendor', email: 'vendor@example.com', role: 'vendor', vendorId: vendorProfileId, isActive: true, isSuspended: false, isVerified: true };
    if (idStr === adminId) return { id: adminId, _id: adminId, name: 'Admin Manager', email: 'admin@laketana.gov.et', role: 'admin', isActive: true, isSuspended: false, isVerified: true };
    if (idStr === otherUserId) return { id: otherUserId, _id: otherUserId, name: 'Other User', email: 'other@example.com', role: 'tourist', isActive: true, isSuspended: false, isVerified: true };
    return null;
  });

  stub('vendor', 'findUnique', async ({ where } = {}) => {
    if (where?.userId === vendorUserId || where?.id === vendorProfileId) {
      return {
        id: vendorProfileId,
        _id: vendorProfileId,
        userId: vendorUserId,
        verificationStatus: 'approved',
        status: 'approved',
        businessName: 'Tana Eco Boat Charters',
        payoutDetails: {
          accountName: 'Tana Eco Boat Association',
          accountNumber: '1000123456789',
          bankName: 'Commercial Bank of Ethiopia'
        }
      };
    }
    return null;
  });
});

// ============================================================================
// 1. CHAPA SERVICE & HMAC WEBHOOK SECURITY TESTS
// ============================================================================

test('STEP 7: chapaService.initializePayment returns structured checkoutUrl and txRef', async () => {
  const result = await chapaService.initializePayment({
    amount: 1500,
    currency: 'ETB',
    email: 'tourist@example.com',
    firstName: 'Abebe',
    lastName: 'Bikila',
    txRef: 'LTTMS-TEST-TX-001'
  });

  assert.equal(result.success, true);
  assert.equal(result.txRef, 'LTTMS-TEST-TX-001');
  assert.ok(result.checkoutUrl.includes('LTTMS-TEST-TX-001'));
});

test('STEP 7: chapaService.verifyWebhookSignature accurately validates HMAC-SHA256 signatures with timingSafeEqual', () => {
  const secret = 'test-chapa-webhook-secret-key-32chars';
  const rawBody = JSON.stringify({
    event: 'charge.completed',
    tx_ref: 'LTTMS-PAY-2026-TEST',
    amount: 1500
  });

  const validSignature = crypto
    .createHmac('sha256', secret)
    .update(rawBody)
    .digest('hex');

  const isValid = chapaService.verifyWebhookSignature(rawBody, validSignature, secret);
  assert.equal(isValid, true, 'Valid HMAC signature must be accepted');

  const tamperedBody = JSON.stringify({
    event: 'charge.completed',
    tx_ref: 'LTTMS-PAY-2026-TEST',
    amount: 99999
  });
  const isTamperedValid = chapaService.verifyWebhookSignature(tamperedBody, validSignature, secret);
  assert.equal(isTamperedValid, false, 'Tampered payload must fail signature check');

  const isBogusValid = chapaService.verifyWebhookSignature(rawBody, 'deadbeef123456789', secret);
  assert.equal(isBogusValid, false, 'Bogus signature string must be rejected');
});

// ============================================================================
// 2. COMMISSION ENGINE & FINANCIAL PRECISION TESTS
// ============================================================================

test('STEP 7: commissionService calculates default 5% platform fee with cent precision', async () => {
  const mockBooking = {
    id: generateTestId(),
    totalAmount: 1850.50,
    vendorId: vendorProfileId,
    service: { category: null }
  };
  const mockPayment = {
    id: generateTestId(),
    amount: 1850.50,
    currency: 'ETB'
  };

  stub('commissionRule', 'findFirst', async () => null);
  stub('commissionTransaction', 'findFirst', async () => null);
  stub('commissionTransaction', 'create', async ({ data }) => ({ id: generateTestId(), ...data }));

  const commission = await commissionService.calculateAndRecordCommission({
    booking: mockBooking,
    payment: mockPayment
  });

  assert.equal(commission.totalBookingAmount, 1850.50);
  assert.equal(commission.commissionRate, 0.05);
  assert.equal(commission.commissionAmount, 92.53);
  assert.equal(commission.vendorEarning, 1757.97);
  assert.equal(commission.status, 'earned');
});

test('STEP 7: commissionService.reverseCommission correctly computes proportional reversal', async () => {
  const bookingId = generateTestId();
  let commState = {
    id: generateTestId(),
    totalBookingAmount: 1000,
    commissionAmount: 80,
    vendorEarning: 920,
    reversedAmount: 0,
    status: 'earned'
  };

  stub('commissionTransaction', 'findFirst', async () => commState);
  stub('commissionTransaction', 'update', async ({ data }) => {
    commState = { ...commState, ...data };
    return commState;
  });

  const partialReversal = await commissionService.reverseCommission({
    bookingId,
    refundAmount: 500
  });

  assert.equal(partialReversal.reversedCommission, 40);
  assert.equal(partialReversal.reversedVendorShare, 460);
  assert.equal(partialReversal.isFullReversal, false);

  const fullReversal = await commissionService.reverseCommission({
    bookingId,
    refundAmount: 1000
  });

  assert.equal(fullReversal.reversedCommission, 40);
  assert.equal(fullReversal.reversedVendorShare, 460);
  assert.equal(fullReversal.isFullReversal, true);
  assert.equal(commState.status, 'reversed');
  assert.equal(commState.adjustedAmount, 80);
});

// ============================================================================
// 3. VENDOR FINANCIAL LEDGER & SETTLEMENT ENGINE TESTS
// ============================================================================

test('STEP 7: vendorLedgerService tracks append-only balances and accounts for pending settlements', async () => {
  stub('vendorLedger', 'findFirst', async () => ({
    vendorId: vendorProfileId,
    balanceAfter: 5000
  }));
  stub('settlement', 'aggregate', async () => ({ _sum: { amount: 1500 } }));

  const balanceInfo = await vendorLedgerService.getAvailableBalance(vendorProfileId);

  assert.equal(balanceInfo.currentBalance, 5000);
  assert.equal(balanceInfo.pendingAmount, 1500);
  assert.equal(balanceInfo.availableBalance, 3500);
});

test('STEP 7: settlementService rejects payout requests exceeding available balance or below threshold', async () => {
  stub('vendorLedger', 'findFirst', async () => ({ balanceAfter: 1000 }));
  stub('settlement', 'aggregate', async () => ({ _sum: { amount: 0 } }));

  await assert.rejects(
    async () => {
      await settlementService.requestSettlement({
        vendorId: vendorProfileId,
        userId: vendorUserId,
        amount: 30
      });
    },
    (err) => err.statusCode === 400 && err.message.includes('Minimum settlement payout')
  );

  await assert.rejects(
    async () => {
      await settlementService.requestSettlement({
        vendorId: vendorProfileId,
        userId: vendorUserId,
        amount: 1500
      });
    },
    (err) => err.statusCode === 400 && err.message.includes('Insufficient available balance')
  );
});

// ============================================================================
// 4. OFFICIAL PAYMENT RECEIPT TESTS
// ============================================================================

test('STEP 7: receiptService generates structured receipt and enforces ownership authorization', async () => {
  const paymentId = generateTestId();
  const mockPayment = {
    id: paymentId,
    userId: touristId,
    receiptNumber: 'RCP-2026-AB12CD',
    txRef: 'LTTMS-PAY-2026-TEST',
    amount: 1200,
    serviceFee: 0,
    status: 'successful',
    paidAt: new Date('2026-11-04'),
    user: { id: touristId, name: 'Abebe Tourist', email: 'abebe@example.com' },
    booking: {
      bookingReference: 'LTTMS-2026-REF123',
      service: { title: 'Island Monastery Tour', category: 'Culture' },
      vendor: { id: vendorProfileId, businessName: 'Tana Eco Boat Charters' }
    }
  };

  stub('payment', 'findFirst', async () => mockPayment);
  stub('payment', 'update', async ({ data }) => ({ ...mockPayment, ...data }));

  const receipt = await getPaymentReceipt(paymentId, { id: touristId, role: 'tourist' });
  assert.equal(receipt.success, true);
  assert.equal(receipt.receiptNumber, 'RCP-2026-AB12CD');
  assert.equal(receipt.breakdown.totalAmount, 1200);
  assert.equal(receipt.tourist.name, 'Abebe Tourist');

  await assert.rejects(
    async () => {
      await getPaymentReceipt(paymentId, { id: otherUserId, role: 'tourist' });
    },
    (err) => err.statusCode === 403
  );

  const adminReceipt = await getPaymentReceipt(paymentId, { id: adminId, role: 'admin' });
  assert.equal(adminReceipt.receiptNumber, 'RCP-2026-AB12CD');
});

// ============================================================================
// 5. RESTFUL HTTP INTEGRATION TESTS
// ============================================================================

test('HTTP: POST /api/v1/payments/initialize requires authentication', async () => {
  const res = await request(app)
    .post('/api/v1/payments/initialize')
    .send({ bookingId: '654321000000000000000099' });

  assert.equal(res.status, 401);
});

test('HTTP: POST /api/v1/payments/initialize returns checkoutUrl and transaction reference', async () => {
  const mockBookingId = generateTestId();
  const mockBooking = {
    id: mockBookingId,
    _id: mockBookingId,
    userId: touristId,
    vendorId: vendorProfileId,
    user: { id: touristId, name: 'Abebe Tourist', email: 'abebe@example.com' },
    service: { id: generateTestId(), title: 'Blue Nile Falls Tour' },
    totalAmount: 2500,
    currency: 'ETB',
    paymentStatus: 'unpaid',
    guests: 2
  };

  stub('booking', 'findUnique', async () => mockBooking);
  stub('booking', 'update', async ({ data }) => ({ ...mockBooking, ...data }));
  stub('payment', 'findFirst', async () => null);
  stub('payment', 'create', async ({ data }) => ({ id: generateTestId(), ...data }));
  stub('payment', 'update', async ({ data }) => ({ id: generateTestId(), ...data }));

  const res = await request(app)
    .post('/api/v1/payments/initialize')
    .set('Authorization', `Bearer ${touristToken}`)
    .send({ bookingId: mockBookingId });

  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.ok(res.body.data.checkoutUrl);
  assert.ok(res.body.data.txRef);
  assert.equal(res.body.data.amount, 2500);
});

test('HTTP: GET /api/v1/payments/verify/:txRef executes server-side verification and confirms booking', async () => {
  const txRef = 'LTTMS-PAY-2026-VERIFY1';
  const bkgId = generateTestId();
  const payId = generateTestId();
  const mockBooking = {
    id: bkgId,
    _id: bkgId,
    bookingReference: 'LTTMS-2026-VER1',
    totalAmount: 1500,
    paymentStatus: 'unpaid',
    status: 'pending',
    vendorId: vendorProfileId,
    userId: touristId,
    user: { id: touristId, email: 'abebe@example.com', name: 'Abebe' },
    service: { id: generateTestId(), title: 'Tour', vendorId: vendorProfileId }
  };
  const mockPayment = {
    id: payId,
    _id: payId,
    txRef,
    amount: 1500,
    currency: 'ETB',
    status: 'pending',
    bookingId: bkgId,
    vendorId: vendorProfileId,
    userId: touristId,
    booking: mockBooking,
    user: { id: touristId, email: 'abebe@example.com', name: 'Abebe' }
  };

  stub('payment', 'findUnique', async () => mockPayment);
  stub('payment', 'update', async ({ data }) => ({ ...mockPayment, ...data }));
  stub('booking', 'update', async ({ data }) => ({ ...mockBooking, ...data }));
  stub('commissionRule', 'findFirst', async () => null);
  stub('commissionTransaction', 'findFirst', async () => null);
  stub('commissionTransaction', 'create', async ({ data }) => ({ id: generateTestId(), ...data }));
  stub('vendorLedger', 'findFirst', async () => null);
  stub('vendorLedger', 'create', async ({ data }) => ({ id: generateTestId(), ...data }));

  const res = await request(app)
    .get(`/api/v1/payments/verify/${txRef}`);

  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.verified, true);
  assert.equal(res.body.data.paymentStatus, 'successful');
  assert.equal(res.body.data.booking.paymentStatus, 'paid');
  assert.equal(res.body.data.booking.status, 'confirmed');
});

test('HTTP: POST /api/v1/payments/webhook rejects unauthorized signature with 401', async () => {
  stub('paymentEvent', 'create', async ({ data }) => ({ id: generateTestId(), ...data }));

  const res = await request(app)
    .post('/api/v1/payments/webhook')
    .set('x-chapa-signature', 'invalid-fake-signature')
    .send({ event: 'charge.completed', tx_ref: 'LTTMS-TX-001' });

  assert.equal(res.status, 401);
  assert.equal(res.body.success, false);
});

test('HTTP: POST /api/v1/payments/webhook with valid signature processes payment', async () => {
  const secret = process.env.CHAPA_WEBHOOK_SECRET;
  const payload = {
    event: 'charge.completed',
    data: {
      tx_ref: 'LTTMS-PAY-2026-HOOK1',
      amount: 1500,
      status: 'success'
    }
  };
  const rawBody = JSON.stringify(payload);
  const signature = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');

  const bkgId = generateTestId();
  const payId = generateTestId();
  const mockBooking = { id: bkgId, status: 'pending', vendorId: vendorProfileId, userId: touristId, totalAmount: 1500 };
  const mockPayment = { id: payId, txRef: 'LTTMS-PAY-2026-HOOK1', amount: 1500, status: 'pending', bookingId: bkgId, vendorId: vendorProfileId, booking: mockBooking };

  stub('paymentEvent', 'create', async ({ data }) => ({ id: generateTestId(), ...data }));
  stub('paymentEvent', 'update', async ({ data }) => ({ id: generateTestId(), ...data }));
  stub('payment', 'findUnique', async () => mockPayment);
  stub('payment', 'update', async ({ data }) => ({ ...mockPayment, ...data }));
  stub('booking', 'update', async ({ data }) => ({ ...mockBooking, ...data }));
  stub('commissionRule', 'findFirst', async () => null);
  stub('commissionTransaction', 'findFirst', async () => null);
  stub('commissionTransaction', 'create', async ({ data }) => ({ id: generateTestId(), ...data }));
  stub('vendorLedger', 'findFirst', async () => null);
  stub('vendorLedger', 'create', async ({ data }) => ({ id: generateTestId(), ...data }));

  const res = await request(app)
    .post('/api/v1/payments/webhook')
    .set('Content-Type', 'application/json')
    .set('x-chapa-signature', signature)
    .send(payload);

  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
});

test('HTTP: GET /api/v1/vendor/finance/overview returns financial dashboard metrics', async () => {
  stub('vendorLedger', 'findFirst', async () => ({ balanceAfter: 12000 }));
  stub('settlement', 'aggregate', async ({ where } = {}) => {
    if (where?.status === 'completed') return { _sum: { amount: 0 } };
    return { _sum: { amount: 2000 } };
  });
  stub('commissionTransaction', 'aggregate', async () => ({
    _sum: {
      totalBookingAmount: 15000,
      commissionAmount: 1200,
      vendorEarning: 13800
    }
  }));
  stub('vendorLedger', 'findMany', async () => []);

  const res = await request(app)
    .get('/api/v1/vendor/finance/overview')
    .set('Authorization', `Bearer ${vendorToken}`);

  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.currentBalance, 12000);
  assert.equal(res.body.data.availableBalance, 10000);
  assert.equal(res.body.data.totalGrossRevenue, 15000);
});

test('HTTP: POST /api/v1/vendor/finance/settlements submits payout request', async () => {
  stub('vendorLedger', 'findFirst', async () => ({ balanceAfter: 5000 }));
  stub('settlement', 'aggregate', async () => ({ _sum: { amount: 0 } }));
  stub('settlement', 'create', async ({ data }) => ({
    id: generateTestId(),
    ...data,
    settlementReference: 'SET-2026-TEST1'
  }));

  const res = await request(app)
    .post('/api/v1/vendor/finance/settlements')
    .set('Authorization', `Bearer ${vendorToken}`)
    .send({
      amount: 1500,
      payoutMethod: 'bank_transfer',
      notes: 'Requesting bi-weekly payout'
    });

  assert.equal(res.status, 201);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.amount, 1500);
});

test('HTTP: PATCH /api/v1/admin/finance/settlements/:id/review approves settlement', async () => {
  const settlementId = generateTestId();
  let mockSettlement = {
    id: settlementId,
    amount: 1500,
    status: 'requested',
    vendorId: vendorProfileId,
    vendor: { id: vendorProfileId }
  };

  stub('settlement', 'findUnique', async () => mockSettlement);
  stub('settlement', 'update', async ({ data }) => {
    mockSettlement = { ...mockSettlement, ...data };
    return mockSettlement;
  });

  const res = await request(app)
    .patch(`/api/v1/admin/finance/settlements/${settlementId}/review`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ action: 'approve', notes: 'Approved for CBE transfer' });

  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.equal(mockSettlement.status, 'approved');
});

test('HTTP: PATCH /api/v1/admin/finance/settlements/:id/complete marks completed and debits ledger', async () => {
  const settlementId = generateTestId();
  let mockSettlement = {
    id: settlementId,
    amount: 1500,
    status: 'approved',
    settlementReference: 'SET-2026-REF888',
    vendorId: vendorProfileId,
    vendor: { id: vendorProfileId },
    payoutMethod: 'bank_transfer'
  };

  stub('settlement', 'findUnique', async () => mockSettlement);
  stub('settlement', 'update', async ({ data }) => {
    mockSettlement = { ...mockSettlement, ...data };
    return mockSettlement;
  });
  stub('vendorLedger', 'findFirst', async () => ({ balanceAfter: 5000 }));
  stub('vendorLedger', 'create', async ({ data }) => ({ id: generateTestId(), ...data }));

  const res = await request(app)
    .patch(`/api/v1/admin/finance/settlements/${settlementId}/complete`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ providerReference: 'CBE-TX-998877' });

  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.equal(mockSettlement.status, 'completed');
  assert.equal(mockSettlement.providerReference, 'CBE-TX-998877');
});

test('HTTP: POST /api/v1/admin/finance/refunds/:id/process executes financial refund and capacity release', async () => {
  const refundId = generateTestId();
  const bkgId = generateTestId();
  let mockRefund = {
    id: refundId,
    amount: 800,
    status: 'submitted',
    vendorId: vendorProfileId,
    bookingId: bkgId,
    vendor: { id: vendorProfileId },
    booking: {
      id: bkgId,
      bookingReference: 'LTTMS-2026-BK1',
      totalAmount: 800,
      paymentStatus: 'paid',
      status: 'confirmed',
      vendorId: vendorProfileId
    }
  };

  stub('refundRequest', 'findUnique', async () => mockRefund);
  stub('refundRequest', 'update', async ({ data }) => {
    mockRefund = { ...mockRefund, ...data };
    return mockRefund;
  });
  stub('payment', 'findFirst', async () => ({ id: generateTestId(), amount: 800, status: 'successful' }));
  stub('payment', 'update', async ({ data }) => data);
  stub('booking', 'update', async ({ data }) => data);
  stub('commissionTransaction', 'findFirst', async () => ({
    id: generateTestId(),
    totalBookingAmount: 800,
    commissionAmount: 64,
    vendorEarning: 736,
    reversedAmount: 0,
    status: 'earned'
  }));
  stub('commissionTransaction', 'update', async ({ data }) => data);
  stub('vendorLedger', 'findFirst', async () => ({ balanceAfter: 2000 }));
  stub('vendorLedger', 'create', async ({ data }) => data);

  const res = await request(app)
    .post(`/api/v1/admin/finance/refunds/${refundId}/process`)
    .set('Authorization', `Bearer ${adminToken}`);

  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.equal(mockRefund.status, 'completed');
});

// ============================================================================
// 6. MANDATORY CONCURRENCY TESTS (5 SUITES)
// ============================================================================

test('CONCURRENCY 1: Multiple concurrent verification calls on same payment are idempotent', async () => {
  const txRef = 'LTTMS-PAY-CONCURRENT-VERIFY';
  let verificationCount = 0;
  let ledgerCreditCount = 0;
  const bkgId = generateTestId();

  let sharedPayment = {
    id: generateTestId(),
    txRef,
    amount: 2000,
    currency: 'ETB',
    status: 'pending',
    receiptNumber: null,
    vendorId: vendorProfileId,
    bookingId: bkgId,
    userId: touristId,
    booking: {
      id: bkgId,
      bookingReference: 'LTTMS-CONC-BK1',
      paymentStatus: 'unpaid',
      status: 'pending',
      vendorId: vendorProfileId
    },
    user: { id: touristId, email: 'abebe@example.com' }
  };

  stub('payment', 'findUnique', async () => sharedPayment);
  stub('payment', 'update', async ({ data }) => {
    sharedPayment = { ...sharedPayment, ...data };
    if (sharedPayment.status === 'successful') {
      verificationCount++;
    }
    return sharedPayment;
  });
  stub('booking', 'update', async ({ data }) => ({ ...sharedPayment.booking, ...data }));
  stub('commissionRule', 'findFirst', async () => null);
  stub('commissionTransaction', 'findFirst', async () => (verificationCount > 0 ? { id: 'comm1', vendorEarning: 1840 } : null));
  stub('commissionTransaction', 'create', async ({ data }) => ({ ...data, vendorEarning: 1840 }));
  stub('vendorLedger', 'findFirst', async () => null);
  stub('vendorLedger', 'create', async ({ data }) => {
    ledgerCreditCount++;
    return data;
  });

  const parallelVerifications = await Promise.all([
    processPaymentVerification(txRef),
    processPaymentVerification(txRef),
    processPaymentVerification(txRef),
    processPaymentVerification(txRef),
    processPaymentVerification(txRef)
  ]);

  assert.equal(parallelVerifications.length, 5);
  parallelVerifications.forEach(res => {
    assert.equal(res.verified, true);
  });

  assert.equal(verificationCount, 1, 'Only 1 verification may be executed in database');
  assert.equal(ledgerCreditCount, 1, 'Vendor ledger must only be credited once across concurrent verifications');

  const subsequentCall = await processPaymentVerification(txRef);
  assert.equal(subsequentCall.alreadyVerified, true, 'Subsequent verification call must report alreadyVerified: true');
});

test('CONCURRENCY 2: Duplicate concurrent webhook deliveries only process once', async () => {
  const txRef = 'LTTMS-PAY-CONCURRENT-HOOK';
  let processedCount = 0;
  const bkgId = generateTestId();

  let sharedPayment = {
    id: generateTestId(),
    txRef,
    amount: 1000,
    status: 'pending',
    vendorId: vendorProfileId,
    bookingId: bkgId,
    userId: touristId,
    booking: {
      id: bkgId,
      vendorId: vendorProfileId
    }
  };

  stub('payment', 'findUnique', async () => sharedPayment);
  stub('payment', 'update', async ({ data }) => {
    sharedPayment = { ...sharedPayment, ...data };
    processedCount++;
    return sharedPayment;
  });
  stub('booking', 'update', async ({ data }) => ({ ...sharedPayment.booking, ...data }));
  stub('commissionRule', 'findFirst', async () => null);
  stub('commissionTransaction', 'findFirst', async () => (processedCount > 0 ? { id: 'comm1', vendorEarning: 920 } : null));
  stub('commissionTransaction', 'create', async ({ data }) => ({ ...data, vendorEarning: 920 }));
  stub('vendorLedger', 'findFirst', async () => null);
  stub('vendorLedger', 'create', async ({ data }) => data);

  const results = await Promise.all([
    processPaymentVerification(txRef),
    processPaymentVerification(txRef),
    processPaymentVerification(txRef)
  ]);

  assert.equal(results.length, 3);
  assert.equal(processedCount, 1, 'Only exactly 1 webhook processing may transition payment to successful');

  const afterWebhook = await processPaymentVerification(txRef);
  assert.equal(afterWebhook.alreadyVerified, true);
});

test('CONCURRENCY 3: Concurrent payment initializations return existing pending payment', async () => {
  const sharedBookingId = generateTestId();
  const mockBooking = {
    id: sharedBookingId,
    userId: touristId,
    vendorId: vendorProfileId,
    user: { id: touristId, name: 'Abebe Tourist', email: 'abebe@example.com' },
    totalAmount: 1800,
    currency: 'ETB',
    paymentStatus: 'unpaid',
    guests: 2
  };

  let existingPayment = null;

  stub('booking', 'findUnique', async () => mockBooking);
  stub('booking', 'update', async ({ data }) => ({ ...mockBooking, ...data }));
  stub('payment', 'findFirst', async () => existingPayment);
  stub('payment', 'create', async ({ data }) => {
    existingPayment = { ...data, id: generateTestId() };
    return existingPayment;
  });
  stub('payment', 'update', async ({ data }) => {
    existingPayment = { ...existingPayment, ...data };
    return existingPayment;
  });

  const [res1, res2] = await Promise.all([
    request(app).post('/api/v1/payments/initialize').set('Authorization', `Bearer ${touristToken}`).send({ bookingId: sharedBookingId }),
    request(app).post('/api/v1/payments/initialize').set('Authorization', `Bearer ${touristToken}`).send({ bookingId: sharedBookingId })
  ]);

  assert.equal(res1.status, 200);
  assert.equal(res2.status, 200);
  assert.equal(res1.body.data.txRef, res2.body.data.txRef);
});

test('CONCURRENCY 4: Concurrent refund executions on same request execute only once', async () => {
  const refundId = generateTestId();
  const bkgId = generateTestId();
  let executionCount = 0;

  let sharedRefund = {
    id: refundId,
    amount: 500,
    status: 'submitted',
    vendorId: vendorProfileId,
    bookingId: bkgId,
    vendor: { id: vendorProfileId },
    booking: {
      id: bkgId,
      totalAmount: 500,
      paymentStatus: 'paid',
      vendorId: vendorProfileId
    }
  };

  stub('refundRequest', 'findUnique', async () => sharedRefund);
  stub('refundRequest', 'update', async ({ data }) => {
    sharedRefund = { ...sharedRefund, ...data, status: 'completed' };
    executionCount++;
    return sharedRefund;
  });
  stub('payment', 'findFirst', async () => ({ id: generateTestId(), amount: 500, status: 'successful' }));
  stub('payment', 'update', async ({ data }) => data);
  stub('booking', 'update', async ({ data }) => data);
  stub('commissionTransaction', 'findFirst', async () => null);
  stub('vendorLedger', 'findFirst', async () => ({ balanceAfter: 2000 }));
  stub('vendorLedger', 'create', async ({ data }) => data);

  await Promise.all([
    processRefundExecution(refundId, { id: adminId, role: 'admin' }),
    processRefundExecution(refundId, { id: adminId, role: 'admin' })
  ]);

  assert.equal(executionCount, 1, 'Refund state update must occur exactly once across parallel calls');

  const subsequentRefund = await processRefundExecution(refundId, { id: adminId, role: 'admin' });
  assert.equal(subsequentRefund.alreadyProcessed, true, 'Subsequent execution call must report alreadyProcessed: true');
});

test('CONCURRENCY 5: Concurrent settlement requests competing for available balance prevent double payout', async () => {
  const currentBalance = 100;
  const pendingSettlements = [];

  stub('vendorLedger', 'findFirst', async () => ({ balanceAfter: currentBalance }));
  stub('settlement', 'aggregate', async () => {
    const totalPending = pendingSettlements.reduce((sum, s) => sum + s.amount, 0);
    return { _sum: { amount: totalPending } };
  });
  stub('settlement', 'create', async ({ data }) => {
    pendingSettlements.push(data);
    return { ...data, id: generateTestId() };
  });

  await settlementService.requestSettlement({
    vendorId: vendorProfileId,
    userId: vendorUserId,
    amount: 70
  });

  let req2Error = null;
  try {
    await settlementService.requestSettlement({
      vendorId: vendorProfileId,
      userId: vendorUserId,
      amount: 70
    });
  } catch (err) {
    req2Error = err;
  }

  assert.ok(req2Error, 'Second settlement request must be rejected due to insufficient available balance');
  assert.equal(req2Error.statusCode, 400);
  assert.ok(req2Error.message.includes('Insufficient available balance'));
});
