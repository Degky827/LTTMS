const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const app = require('../src/app');
const { prisma } = require('../src/config/database');
const fishMarketController = require('../src/controllers/fishMarketController');
const paymentController = require('../src/controllers/paymentController');
const chapaService = require('../src/services/chapaService');

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(p) { this.body = p; return this; }
  };
}

test('FINDING 1 (CRITICAL IDOR): vendor cannot accept/decline another vendor fish order', async () => {
  const origVendorFindUnique = prisma.vendor.findUnique;
  const origOrderFindUnique = prisma.fishOrder.findUnique;
  const origOrderUpdate = prisma.fishOrder.update;
  const origTx = prisma.$transaction;

  try {
    // Authenticated caller is Vendor B
    prisma.vendor.findUnique = async () => ({ id: 'vendor_B', userId: 'user_B' });
    // Target order belongs to Vendor A
    prisma.fishOrder.findUnique = async () => ({
      orderId: 'ord_A_1',
      vendorId: 'vendor_A',
      buyerId: 'buyer_1',
      status: 'pending',
      quantityKg: 10
    });
    prisma.fishOrder.update = async ({ data }) => ({ orderId: 'ord_A_1', ...data });
    prisma.$transaction = async (fn) => fn(prisma);

    const req = {
      params: { orderId: 'ord_A_1' },
      body: { action: 'accept' },
      user: { id: 'user_B', role: 'vendor' }
    };
    const res = mockRes();

    await fishMarketController.handleOrderDecision(req, res);

    assert.equal(res.statusCode, 403);
    assert.equal(res.body.success, false);
  } finally {
    prisma.vendor.findUnique = origVendorFindUnique;
    prisma.fishOrder.findUnique = origOrderFindUnique;
    prisma.fishOrder.update = origOrderUpdate;
    prisma.$transaction = origTx;
  }
});

test('FINDING 2 (HIGH): inbound SMS/Telegram reply endpoints reject unauthenticated requests with 401', async () => {
  const prevSmsSecret = process.env.SMS_WEBHOOK_SECRET;
  const prevTgSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  process.env.SMS_WEBHOOK_SECRET = 'test-sms-webhook-secret-32chars';
  process.env.TELEGRAM_WEBHOOK_SECRET = 'test-tg-webhook-secret-32chars';

  try {
    const res1 = await request(app)
      .post('/api/v1/vendor/bookings/reply')
      .send({ from: '+251911223344', text: 'CONFIRM LTTMS-BK-2026-XYZ', channel: 'sms' });
    assert.equal(res1.statusCode, 401);

    const res2 = await request(app)
      .post('/api/v1/fish/sms')
      .send({ from: '+251911223344', text: 'CATCH tilapia 10 50' });
    assert.equal(res2.statusCode, 401);

    const res3 = await request(app)
      .post('/api/v1/vendor/bookings/reply')
      .set('x-telegram-bot-api-secret-token', 'wrong-secret')
      .send({ chatId: '12345', text: 'CONFIRM LTTMS-BK-2026-XYZ', channel: 'telegram' });
    assert.equal(res3.statusCode, 401);
  } finally {
    if (prevSmsSecret === undefined) delete process.env.SMS_WEBHOOK_SECRET;
    else process.env.SMS_WEBHOOK_SECRET = prevSmsSecret;
    if (prevTgSecret === undefined) delete process.env.TELEGRAM_WEBHOOK_SECRET;
    else process.env.TELEGRAM_WEBHOOK_SECRET = prevTgSecret;
  }
});

test('FINDING 3 (HIGH): initializeCheckout supports FishOrder via orderId', async () => {
  const origFishOrderFind = prisma.fishOrder.findUnique;
  const origPaymentFindFirst = prisma.payment.findFirst;
  const origPaymentCreate = prisma.payment.create;
  const origPaymentUpdate = prisma.payment.update;
  const origChapaInit = chapaService.initializePayment;

  try {
    prisma.fishOrder.findUnique = async () => ({
      orderId: 'ord_chapa_1',
      buyerId: 'buyer_1',
      vendorId: 'vendor_1',
      totalAmount: 1100,
      paymentStatus: 'unpaid',
      buyer: { id: 'buyer_1', name: 'Hotel Tana', email: 'hotel@tana.et', phone: '+251911000000' },
      vendor: { id: 'vendor_1', businessName: 'Fisher Co' }
    });
    prisma.payment.findFirst = async () => null;
    prisma.payment.create = async ({ data }) => ({ id: 'pay_ord_1', ...data });
    prisma.payment.update = async ({ data }) => ({ id: 'pay_ord_1', ...data });
    chapaService.initializePayment = async () => ({
      checkoutUrl: 'https://checkout.chapa.co/mock/fish-order',
      rawResponse: { status: 'success' }
    });

    const req = {
      body: { orderId: 'ord_chapa_1' },
      user: { id: 'buyer_1', role: 'tourist' }
    };
    const res = mockRes();

    await paymentController.initializeCheckout(req, res, (err) => { throw err; });

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.checkoutUrl, 'https://checkout.chapa.co/mock/fish-order');
    assert.equal(res.body.data.amount, 1100);
  } finally {
    prisma.fishOrder.findUnique = origFishOrderFind;
    prisma.payment.findFirst = origPaymentFindFirst;
    prisma.payment.create = origPaymentCreate;
    prisma.payment.update = origPaymentUpdate;
    chapaService.initializePayment = origChapaInit;
  }
});
