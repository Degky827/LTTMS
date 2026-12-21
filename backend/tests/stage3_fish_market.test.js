const test = require('node:test');
const assert = require('node:assert/strict');
const { prisma } = require('../src/config/database');
const {
  createFishListing,
  placeFishOrder,
  transitionFishOrderStatus,
  fillFishRequest,
  recordFishHandover,
  confirmFishReceipt,
  runFishExpiryCheck,
  parseAndHandleFishSms
} = require('../src/services/fishMarketService');

test('CONCURRENCY: 20 simultaneous orders against 50 kg of stock never oversell', async () => {
  let stockKg = 50;
  let totalOrderedKg = 0;
  let orderSeq = 0;
  let lock = Promise.resolve();

  const mockPrisma = {
    $transaction: async (fn) => {
      const run = lock.then(async () => {
        const tx = {
          fishListing: {
            updateMany: async ({ where, data }) => {
              const dec = data.availableKg.decrement;
              if (stockKg >= dec && stockKg >= (where.availableKg?.gte || 0)) {
                stockKg -= dec;
                return { count: 1 };
              }
              return { count: 0 };
            },
            findUnique: async () => ({
              listingId: 'lst_50',
              vendorId: 'vnd_1',
              pricePerKgBirr: 60,
              availableKg: stockKg,
              landingPlace: 'Bahir Dar Landing',
              pickupFrom: new Date()
            }),
            update: async () => ({})
          },
          fishOrder: {
            create: async ({ data }) => {
              orderSeq++;
              totalOrderedKg += data.quantityKg;
              return { orderId: `ord_${orderSeq}`, ...data };
            }
          }
        };
        return fn(tx);
      });
      lock = run.catch(() => {});
      return run;
    }
  };

  // 20 simultaneous orders of 5 kg each (= 100 kg demanded against 50 kg stock)
  const attempts = Array.from({ length: 20 }, (_, i) =>
    placeFishOrder({
      buyerId: `buyer_${i}`,
      listingId: 'lst_50',
      quantityKg: 5,
      prismaClient: mockPrisma
    })
  );

  const results = await Promise.allSettled(attempts);
  const succeeded = results.filter((r) => r.status === 'fulfilled');
  const failed = results.filter((r) => r.status === 'rejected');

  assert.equal(succeeded.length, 10);
  assert.equal(failed.length, 10);
  assert.equal(stockKg, 0);
  assert.equal(totalOrderedKg, 50);
  for (const f of failed) {
    assert.equal(f.reason.code, 'INSUFFICIENT_STOCK');
  }
});

test('STOCK RESTORE: decline and expiry restore stock to fish_listing', async () => {
  let stockKg = 30;
  const origAuditCreate = prisma.auditLog.create;
  prisma.auditLog.create = async () => ({});

  try {
    const mockPrisma = {
      fishOrder: {
        findUnique: async () => ({ orderId: 'ord_1', listingId: 'lst_1', quantityKg: 10, status: 'pending' }),
        findMany: async () => ([{ orderId: 'ord_2', listingId: 'lst_1', quantityKg: 5, status: 'pending' }]),
        update: async ({ data }) => ({ orderId: 'ord_1', ...data })
      },
      fishListing: {
        findMany: async () => ([]),
        update: async ({ data }) => {
          stockKg += data.availableKg.increment;
          return { listingId: 'lst_1', availableKg: stockKg };
        }
      },
      $transaction: async (fn) => fn(mockPrisma)
    };

    const declined = await transitionFishOrderStatus({
      orderId: 'ord_1',
      actorId: 'vnd_1',
      action: 'decline',
      prismaClient: mockPrisma
    });
    assert.equal(declined.status, 'declined');
    assert.equal(stockKg, 40);

    const expiryRes = await runFishExpiryCheck({ prismaClient: mockPrisma, now: new Date() });
    assert.equal(expiryRes.expiredOrdersCount, 1);
    assert.equal(stockKg, 45);
  } finally {
    prisma.auditLog.create = origAuditCreate;
  }
});

test('PARTIAL FILLS: several fishers fill one large buyer request', async () => {
  let filledKg = 0;
  let reqStatus = 'open';

  const mockPrisma = {
    vendor: { findUnique: async ({ where }) => ({ id: where.id, vendorType: 'shore_fisher' }) },
    permitRule: {
      findMany: async () => ([
        { vendorType: 'shore_fisher', ruleKey: 'fp', requiredPermitTypes: ['fishing_permit'], matchMode: 'any', enabled: true }
      ])
    },
    vendorPermit: {
      findMany: async () => ([{ permitId: 'p1', permitType: 'fishing_permit', status: 'approved', expiresAt: null }])
    },
    $transaction: async (fn) => fn({
      fishRequest: {
        findUnique: async () => ({
          requestId: 'req_100',
          buyerId: 'hotel_1',
          quantityKg: 100,
          filledKg,
          status: reqStatus,
          neededBy: new Date(),
          deliveryPlace: 'Bahir Dar'
        }),
        update: async ({ data }) => {
          filledKg = data.filledKg;
          reqStatus = data.status;
          return { requestId: 'req_100', filledKg, status: reqStatus };
        }
      },
      fishOrder: { create: async ({ data }) => ({ orderId: `ord_${filledKg}`, ...data }) },
      fishOrderFill: { create: async ({ data }) => ({ fillId: `fill_${filledKg}`, ...data }) }
    })
  };

  const f1 = await fillFishRequest({
    requestId: 'req_100',
    vendorId: 'fisher_1',
    quantityKg: 40,
    unitPriceBirr: 55,
    prismaClient: mockPrisma
  });
  assert.equal(f1.request.status, 'partially_filled');
  assert.equal(f1.request.filledKg, 40);

  const f2 = await fillFishRequest({
    requestId: 'req_100',
    vendorId: 'fisher_2',
    quantityKg: 60,
    unitPriceBirr: 58,
    prismaClient: mockPrisma
  });
  assert.equal(f2.request.status, 'filled');
  assert.equal(f2.request.filledKg, 100);
});

test('FINAL-WEIGHT REPRICING & RECEIPT: handover recalculates total and receipt records 0% pilot commission', async () => {
  const origAuditCreate = prisma.auditLog.create;
  prisma.auditLog.create = async () => ({});

  try {
    let currentOrder = {
      orderId: 'ord_w1',
      buyerId: 'buyer_1',
      vendorId: 'vnd_1',
      quantityKg: 10,
      unitPriceBirr: 60,
      totalAmount: 600,
      status: 'accepted',
      paymentMethod: 'pay_on_pickup'
    };
    let createdCommission = null;

    const mockPrisma = {
      fishOrder: {
        findUnique: async () => currentOrder,
        update: async ({ data }) => {
          currentOrder = { ...currentOrder, ...data };
          return currentOrder;
        }
      },
      payment: {
        findFirst: async () => null,
        create: async ({ data }) => ({ id: 'pay_1', ...data })
      },
      commissionTransaction: {
        findFirst: async () => null,
        create: async ({ data }) => {
          createdCommission = data;
          return { id: 'comm_1', ...data };
        }
      }
    };

    const handedOver = await recordFishHandover({
      orderId: 'ord_w1',
      vendorId: 'vnd_1',
      actorId: 'usr_v1',
      finalWeightKg: 8.5,
      prismaClient: mockPrisma
    });
    assert.equal(handedOver.finalWeightKg, 8.5);
    assert.equal(handedOver.totalAmount, 510);

    const completed = await confirmFishReceipt({
      orderId: 'ord_w1',
      buyerId: 'buyer_1',
      sellerRating: 5,
      prismaClient: mockPrisma
    });
    assert.equal(completed.status, 'completed');
    assert.equal(createdCommission.orderId, 'ord_w1');
    assert.equal(createdCommission.commissionRate, 0);
    assert.equal(createdCommission.vendorEarning, 510);
  } finally {
    prisma.auditLog.create = origAuditCreate;
  }
});

test('SMS PARSING (EN/AM), PERMIT GATE & BLOCKLIST: valid CATCH, invalid format, Amharic reply, and blocked species', async () => {
  const origAuditCreate = prisma.auditLog.create;
  prisma.auditLog.create = async () => ({});

  try {
    let permitApproved = true;
    const mockPrisma = {
      vendor: {
        findFirst: async () => ({
          id: 'vnd_sms',
          userId: 'usr_sms',
          vendorType: 'shore_fisher',
          contactLanguage: 'am',
          location: 'Zegie'
        }),
        findUnique: async () => ({ id: 'vnd_sms', vendorType: 'shore_fisher' })
      },
      permitRule: {
        findMany: async () => ([
          { vendorType: 'shore_fisher', ruleKey: 'fp', requiredPermitTypes: ['fishing_permit'], matchMode: 'any', enabled: true }
        ])
      },
      vendorPermit: {
        findMany: async () => (permitApproved
          ? [{ permitId: 'p1', permitType: 'fishing_permit', status: 'approved', expiresAt: null }]
          : [])
      },
      fishSpeciesBlocklist: {
        findFirst: async ({ where }) => (
          where.species.equals === 'protected_barbus' ? { id: 'blk_1', species: 'protected_barbus', isActive: true } : null
        )
      },
      fishListing: {
        create: async ({ data }) => ({ listingId: 'lst_sms_1', ...data })
      }
    };

    // Valid CATCH in Amharic mode
    const okSms = await parseAndHandleFishSms({
      from: '+251911000111',
      text: 'CATCH tilapia 40 55',
      prismaClient: mockPrisma
    });
    assert.equal(okSms.ok, true);
    assert.equal(okSms.action, 'CATCH');
    assert.match(okSms.reply, /ዓሣ ተመዝግቧል/);

    // Invalid SMS format in Amharic mode
    const badSms = await parseAndHandleFishSms({
      from: '+251911000111',
      text: 'HELLO WORLD',
      prismaClient: mockPrisma
    });
    assert.equal(badSms.ok, false);
    assert.match(badSms.reply, /የተሳሳተ የSMS ቅርጸት/);

    // Blocked species
    await assert.rejects(
      () => createFishListing({
        vendorId: 'vnd_sms',
        species: 'protected_barbus',
        availableKg: 10,
        pricePerKgBirr: 50,
        prismaClient: mockPrisma
      }),
      (err) => err.code === 'SPECIES_BLOCKED'
    );

    // Permit gate blocks listing when unapproved
    permitApproved = false;
    await assert.rejects(
      () => createFishListing({
        vendorId: 'vnd_sms',
        species: 'tilapia',
        availableKg: 10,
        pricePerKgBirr: 50,
        prismaClient: mockPrisma
      }),
      (err) => err.code === 'PERMITS_REQUIRED'
    );
  } finally {
    prisma.auditLog.create = origAuditCreate;
  }
});
