const test = require('node:test');
const assert = require('node:assert/strict');
const { prisma } = require('../src/config/database');
const fishMarketController = require('../src/controllers/fishMarketController');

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
