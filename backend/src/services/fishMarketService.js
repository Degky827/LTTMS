const crypto = require('crypto');
const { prisma } = require('../config/database');
const { checkVendorPermitsForPublish } = require('./permitService');
const { recordAuditLog } = require('../utils/auditLogger');
const { OUTBOX_STATUS } = require('../constants/vendorStatuses');

const SPOILAGE_NOTE = {
  en: 'Fresh Lake Tana fish has no cold-chain storage on the platform. Pick up on the catch date or next day at the agreed landing place.',
  am: 'ትኩስ የጣና ሐይቅ ዓሣ በመድረኩ የማቀዝቀዣ አገልግሎት የለውም። በተያዘበት ቀን ወይም በሚቀጥለው ቀን በተስማሙበት የማረፊያ ቦታ ይውሰዱ።'
};

function getFreshPickupMaxDays() {
  return Number(process.env.FRESH_PICKUP_MAX_DAYS || 1);
}

function getFishOrderExpiryHours() {
  return Number(process.env.FISH_ORDER_EXPIRY_HOURS || 2);
}

function getFishPilotCommissionRate() {
  return Number(process.env.FISH_PILOT_COMMISSION_RATE || 0);
}

async function assertSpeciesNotBlocked(species, prismaClient = prisma) {
  const normalized = String(species || '').trim().toLowerCase();
  if (!normalized) {
    const err = new Error('Species is required');
    err.statusCode = 400;
    err.code = 'SPECIES_REQUIRED';
    throw err;
  }

  if (prismaClient?.fishSpeciesBlocklist?.findFirst) {
    const blocked = await prismaClient.fishSpeciesBlocklist.findFirst({
      where: {
        isActive: true,
        species: { equals: normalized, mode: 'insensitive' }
      }
    });
    if (blocked) {
      const err = new Error(`Species '${species}' is protected or blocked by administration`);
      err.statusCode = 403;
      err.code = 'SPECIES_BLOCKED';
      throw err;
    }
  }
  return normalized;
}

async function createFishListing({
  vendorId,
  species,
  form = 'fresh',
  availableKg,
  pricePerKgBirr,
  catchDate,
  landingPlace,
  pickupFrom,
  pickupUntil,
  createdByUserId = null,
  prismaClient = prisma
}) {
  const permitCheck = await checkVendorPermitsForPublish(vendorId, { prismaClient });
  if (!permitCheck.allowed) {
    const err = new Error('Vendor does not hold required approved fishing or cooperative permits');
    err.statusCode = 403;
    err.code = 'PERMITS_REQUIRED';
    err.missingPermits = permitCheck.missingPermits;
    throw err;
  }

  const normalizedSpecies = await assertSpeciesNotBlocked(species, prismaClient);
  const resolvedForm = form === 'dried' ? 'dried' : 'fresh';
  const qty = Number(availableKg);
  const price = Number(pricePerKgBirr);

  if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price <= 0) {
    const err = new Error('availableKg and pricePerKgBirr must be positive numbers');
    err.statusCode = 400;
    throw err;
  }

  const catchDt = new Date(catchDate || Date.now());
  const fromDt = new Date(pickupFrom || catchDt);
  const untilDt = new Date(pickupUntil || (fromDt.getTime() + 12 * 3600000));

  if (untilDt <= fromDt) {
    const err = new Error('pickupUntil must be after pickupFrom');
    err.statusCode = 400;
    throw err;
  }

  if (resolvedForm === 'fresh') {
    const maxDays = getFreshPickupMaxDays();
    const maxAllowedMs = catchDt.getTime() + (maxDays + 1) * 24 * 3600000;
    if (untilDt.getTime() > maxAllowedMs) {
      const err = new Error(`Fresh fish pickup must be on the catch date or within ${maxDays} day(s)`);
      err.statusCode = 400;
      err.code = 'INVALID_PICKUP_WINDOW';
      throw err;
    }
  }

  const listing = await prismaClient.fishListing.create({
    data: {
      vendorId: String(vendorId),
      species: normalizedSpecies,
      form: resolvedForm,
      availableKg: qty,
      pricePerKgBirr: price,
      catchDate: catchDt,
      landingPlace: String(landingPlace || 'Bahir Dar Landing').trim(),
      pickupFrom: fromDt,
      pickupUntil: untilDt,
      status: 'active',
      createdByUserId: createdByUserId ? String(createdByUserId) : null
    }
  });

  await recordAuditLog({
    actorId: createdByUserId,
    action: 'fish_listing.created',
    targetType: 'FishListing',
    targetId: listing.listingId,
    newState: { vendorId, species: normalizedSpecies, form: resolvedForm, availableKg: qty, pricePerKgBirr: price }
  });

  return listing;
}

/**
 * Atomically reserve stock and place a fish order.
 */
async function placeFishOrder({
  buyerId,
  listingId,
  quantityKg,
  pickupTime = null,
  pickupPlace = null,
  paymentMethod = 'pay_on_pickup',
  prismaClient = prisma
}) {
  const qty = Number(quantityKg);
  if (!Number.isFinite(qty) || qty <= 0) {
    const err = new Error('quantityKg must be a positive number');
    err.statusCode = 400;
    throw err;
  }

  return prismaClient.$transaction(async (tx) => {
    const updated = await tx.fishListing.updateMany({
      where: {
        listingId: String(listingId),
        status: 'active',
        availableKg: { gte: qty }
      },
      data: {
        availableKg: { decrement: qty }
      }
    });

    if (!updated || updated.count === 0) {
      const err = new Error('Insufficient fish stock or listing is no longer active');
      err.statusCode = 409;
      err.code = 'INSUFFICIENT_STOCK';
      throw err;
    }

    const listing = await tx.fishListing.findUnique({
      where: { listingId: String(listingId) }
    });

    if (listing && listing.availableKg <= 0) {
      await tx.fishListing.update({
        where: { listingId: listing.listingId },
        data: { status: 'sold_out' }
      });
    }

    const unitPriceBirr = Number(listing?.pricePerKgBirr || 0);
    const totalAmount = Math.round(qty * unitPriceBirr * 100) / 100;
    const expiresAt = new Date(Date.now() + getFishOrderExpiryHours() * 3600000);

    const order = await tx.fishOrder.create({
      data: {
        buyerId: String(buyerId),
        listingId: String(listingId),
        vendorId: String(listing.vendorId),
        quantityKg: qty,
        unitPriceBirr,
        totalAmount,
        status: 'pending',
        pickupTime: pickupTime ? new Date(pickupTime) : listing?.pickupFrom || null,
        pickupPlace: pickupPlace || listing?.landingPlace || null,
        paymentMethod: paymentMethod === 'chapa' ? 'chapa' : 'pay_on_pickup',
        paymentStatus: 'unpaid',
        expiresAt
      }
    });

    return order;
  });
}

async function restoreListingStock(tx, order) {
  if (!order?.listingId) return;
  await tx.fishListing.update({
    where: { listingId: order.listingId },
    data: {
      availableKg: { increment: Number(order.quantityKg || 0) },
      status: 'active'
    }
  });
}

async function transitionFishOrderStatus({
  orderId,
  actorId,
  action,
  reason = null,
  prismaClient = prisma
}) {
  const order = await prismaClient.fishOrder.findUnique({
    where: { orderId: String(orderId) }
  });
  if (!order) {
    const err = new Error('Fish order not found');
    err.statusCode = 404;
    throw err;
  }

  const transitions = {
    accept: { from: ['pending'], to: 'accepted', restore: false },
    decline: { from: ['pending'], to: 'declined', restore: true },
    ready: { from: ['accepted'], to: 'ready', restore: false },
    cancel: { from: ['pending', 'accepted', 'ready'], to: 'cancelled', restore: true }
  };

  const rule = transitions[action];
  if (!rule) {
    const err = new Error(`Unsupported fish order action '${action}'`);
    err.statusCode = 400;
    throw err;
  }

  if (!rule.from.includes(order.status)) {
    const err = new Error(`Cannot ${action} order in status '${order.status}'`);
    err.statusCode = 400;
    throw err;
  }

  const updated = await prismaClient.$transaction(async (tx) => {
    const saved = await tx.fishOrder.update({
      where: { orderId: order.orderId },
      data: { status: rule.to }
    });

    if (rule.restore) {
      await restoreListingStock(tx, order);
    }

    return saved;
  });

  await recordAuditLog({
    actorId,
    action: `fish_order.${action}`,
    targetType: 'FishOrder',
    targetId: order.orderId,
    previousState: { status: order.status },
    newState: { status: updated.status, reason }
  });

  return updated;
}

/**
 * Seller accepts a buyer fish_request in full or in part (fish_order_fill).
 */
async function fillFishRequest({
  requestId,
  vendorId,
  quantityKg,
  unitPriceBirr,
  pickupTime = null,
  pickupPlace = null,
  prismaClient = prisma
}) {
  const permitCheck = await checkVendorPermitsForPublish(vendorId, { prismaClient });
  if (!permitCheck.allowed) {
    const err = new Error('Vendor does not hold required approved permits');
    err.statusCode = 403;
    err.code = 'PERMITS_REQUIRED';
    throw err;
  }

  const qty = Number(quantityKg);
  const price = Number(unitPriceBirr);
  if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price <= 0) {
    const err = new Error('quantityKg and unitPriceBirr must be positive numbers');
    err.statusCode = 400;
    throw err;
  }

  return prismaClient.$transaction(async (tx) => {
    const reqRow = await tx.fishRequest.findUnique({
      where: { requestId: String(requestId) }
    });
    if (!reqRow || !['open', 'partially_filled'].includes(reqRow.status)) {
      const err = new Error('Fish request is not open for fills');
      err.statusCode = 400;
      throw err;
    }

    const remaining = Number(reqRow.quantityKg) - Number(reqRow.filledKg || 0);
    if (qty > remaining) {
      const err = new Error(`Fill quantity (${qty} kg) exceeds remaining request (${remaining} kg)`);
      err.statusCode = 400;
      err.code = 'EXCEEDS_REQUEST_QUANTITY';
      throw err;
    }

    const totalAmount = Math.round(qty * price * 100) / 100;
    const order = await tx.fishOrder.create({
      data: {
        buyerId: reqRow.buyerId,
        requestId: reqRow.requestId,
        vendorId: String(vendorId),
        quantityKg: qty,
        unitPriceBirr: price,
        totalAmount,
        status: 'accepted',
        pickupTime: pickupTime ? new Date(pickupTime) : reqRow.neededBy,
        pickupPlace: pickupPlace || reqRow.deliveryPlace,
        paymentMethod: 'pay_on_pickup',
        paymentStatus: 'unpaid'
      }
    });

    const fill = await tx.fishOrderFill.create({
      data: {
        requestId: reqRow.requestId,
        orderId: order.orderId,
        vendorId: String(vendorId),
        quantityKg: qty,
        unitPriceBirr: price
      }
    });

    const nextFilledKg = Number(reqRow.filledKg || 0) + qty;
    const nextReqStatus = nextFilledKg >= Number(reqRow.quantityKg) ? 'filled' : 'partially_filled';

    const updatedRequest = await tx.fishRequest.update({
      where: { requestId: reqRow.requestId },
      data: {
        filledKg: nextFilledKg,
        status: nextReqStatus
      }
    });

    return { order, fill, request: updatedRequest };
  });
}

/**
 * Seller records handover and final weight; amount owed is recalculated from final weight.
 */
async function recordFishHandover({
  orderId,
  vendorId,
  actorId,
  finalWeightKg,
  prismaClient = prisma
}) {
  const weight = Number(finalWeightKg);
  if (!Number.isFinite(weight) || weight <= 0) {
    const err = new Error('finalWeightKg must be a positive number');
    err.statusCode = 400;
    throw err;
  }

  const order = await prismaClient.fishOrder.findUnique({
    where: { orderId: String(orderId) }
  });
  if (!order || String(order.vendorId) !== String(vendorId)) {
    const err = new Error('Fish order not found for this vendor');
    err.statusCode = 404;
    throw err;
  }

  const recalculatedAmount = Math.round(weight * Number(order.unitPriceBirr) * 100) / 100;
  const updated = await prismaClient.fishOrder.update({
    where: { orderId: order.orderId },
    data: {
      finalWeightKg: weight,
      totalAmount: recalculatedAmount,
      status: 'handed_over'
    }
  });

  await recordAuditLog({
    actorId,
    action: 'fish_order.handover.recorded',
    targetType: 'FishOrder',
    targetId: order.orderId,
    previousState: { status: order.status, totalAmount: order.totalAmount },
    newState: { status: updated.status, finalWeightKg: weight, totalAmount: recalculatedAmount }
  });

  return updated;
}

/**
 * Buyer confirms receipt; records payment (if pay_on_pickup) and ledger-only commission.
 */
async function confirmFishReceipt({
  orderId,
  buyerId,
  sellerRating = null,
  sellerReview = null,
  prismaClient = prisma
}) {
  const order = await prismaClient.fishOrder.findUnique({
    where: { orderId: String(orderId) }
  });
  if (!order || String(order.buyerId) !== String(buyerId)) {
    const err = new Error('Fish order not found for this buyer');
    err.statusCode = 404;
    throw err;
  }

  if (!['handed_over', 'ready', 'accepted'].includes(order.status)) {
    const err = new Error(`Cannot confirm receipt for order in status '${order.status}'`);
    err.statusCode = 400;
    throw err;
  }

  const updated = await prismaClient.fishOrder.update({
    where: { orderId: order.orderId },
    data: {
      status: 'completed',
      paymentStatus: 'paid',
      buyerConfirmedAt: new Date(),
      ...(sellerRating != null ? { sellerRating: Math.min(5, Math.max(1, Number(sellerRating))) } : {}),
      ...(sellerReview ? { sellerReview: String(sellerReview).trim() } : {})
    }
  });

  const rate = getFishPilotCommissionRate();
  const commissionAmount = Math.round(updated.totalAmount * rate * 100) / 100;
  const vendorEarning = Math.round((updated.totalAmount - commissionAmount) * 100) / 100;

  let payment = null;
  if (prismaClient?.payment?.findFirst && prismaClient?.payment?.create) {
    payment = await prismaClient.payment.findFirst({ where: { orderId: order.orderId } });
    if (!payment) {
      const year = new Date().getFullYear();
      const hex = crypto.randomBytes(4).toString('hex').toUpperCase();
      payment = await prismaClient.payment.create({
        data: {
          orderId: order.orderId,
          userId: order.buyerId,
          vendorId: order.vendorId,
          txRef: `LTTMS-FISH-${year}-${hex}`,
          provider: order.paymentMethod === 'chapa' ? 'chapa' : 'manual',
          paymentMethod: order.paymentMethod || 'pay_on_pickup',
          amount: updated.totalAmount,
          currency: 'ETB',
          status: 'successful',
          paidAt: new Date(),
          verifiedAt: new Date()
        }
      });
    }
  }

  if (prismaClient?.commissionTransaction?.findFirst && prismaClient?.commissionTransaction?.create) {
    const existingComm = await prismaClient.commissionTransaction.findFirst({
      where: { orderId: order.orderId }
    });
    if (!existingComm) {
      await prismaClient.commissionTransaction.create({
        data: {
          orderId: order.orderId,
          paymentId: payment?.id || null,
          vendorId: order.vendorId,
          totalBookingAmount: updated.totalAmount,
          commissionRate: rate,
          commissionAmount,
          vendorEarning,
          currency: 'ETB',
          calculationRule: 'fish_market_pilot',
          status: 'earned',
          settlementStatus: 'pending'
        }
      });
    }
  }

  await recordAuditLog({
    actorId: buyerId,
    action: 'fish_order.receipt.confirmed',
    targetType: 'FishOrder',
    targetId: order.orderId,
    previousState: { status: order.status },
    newState: { status: 'completed', totalAmount: updated.totalAmount, sellerRating: updated.sellerRating }
  });

  return updated;
}

/**
 * Scheduled expiry job:
 * 1) Expire fresh fish_listing rows past pickupUntil
 * 2) Expire pending fish_order rows past expiresAt and restore stock
 */
async function runFishExpiryCheck({ prismaClient = prisma, now = new Date() } = {}) {
  let expiredListingsCount = 0;
  let expiredOrdersCount = 0;

  const staleListings = await prismaClient.fishListing.findMany({
    where: {
      form: 'fresh',
      status: 'active',
      pickupUntil: { lt: now }
    }
  });

  for (const listing of staleListings) {
    await prismaClient.fishListing.update({
      where: { listingId: listing.listingId },
      data: { status: 'expired' }
    });
    expiredListingsCount++;
  }

  const staleOrders = await prismaClient.fishOrder.findMany({
    where: {
      status: 'pending',
      expiresAt: { lt: now }
    }
  });

  for (const order of staleOrders) {
    await prismaClient.$transaction(async (tx) => {
      await tx.fishOrder.update({
        where: { orderId: order.orderId },
        data: { status: 'expired' }
      });
      await restoreListingStock(tx, order);
    });

    await recordAuditLog({
      actorId: null,
      action: 'system.fish_order.expired',
      targetType: 'FishOrder',
      targetId: order.orderId,
      previousState: { status: 'pending' },
      newState: { status: 'expired', restoredKg: order.quantityKg }
    });

    expiredOrdersCount++;
  }

  return { expiredListingsCount, expiredOrdersCount };
}

/**
 * SMS-first fish flow parser:
 * - "CATCH <species> <kg> <price_per_kg> [fresh|dried]"
 * - "CONFIRM <ORDER_ID>"
 * - "DECLINE <ORDER_ID> [reason]"
 * Replies in English or Amharic based on vendor.contactLanguage or requested language.
 */
async function parseAndHandleFishSms({
  from,
  text,
  language = null,
  prismaClient = prisma
}) {
  const sender = String(from || '').trim();
  const raw = String(text || '').trim();
  const vendor = await prismaClient.vendor.findFirst({
    where: { OR: [{ smsNumber: sender }, { phone: sender }] }
  });

  const lang = language || vendor?.contactLanguage || 'en';
  const reply = (en, am) => (lang === 'am' ? am : en);

  if (!vendor) {
    return {
      ok: false,
      statusCode: 404,
      reply: reply(
        'Phone number is not registered as a vendor.',
        'ይህ ስልክ ቁጥር እንደ አቅራቢ አልተመዘገበም።'
      )
    };
  }

  const catchMatch = raw.match(/^CATCH\s+([a-zA-Z0-9_-]+)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)(?:\s+(fresh|dried))?$/i);
  if (catchMatch) {
    try {
      const species = catchMatch[1].toLowerCase();
      const kg = Number(catchMatch[2]);
      const price = Number(catchMatch[3]);
      const form = (catchMatch[4] || 'fresh').toLowerCase();
      const now = new Date();
      const listing = await createFishListing({
        vendorId: vendor.id,
        species,
        form,
        availableKg: kg,
        pricePerKgBirr: price,
        catchDate: now,
        landingPlace: vendor.location || 'Bahir Dar Landing',
        pickupFrom: now,
        pickupUntil: new Date(now.getTime() + 12 * 3600000),
        prismaClient
      });
      return {
        ok: true,
        statusCode: 201,
        action: 'CATCH',
        data: listing,
        reply: reply(
          `Catch posted: ${kg} kg ${species} (${form}) at ${price} ETB/kg. ID: ${listing.listingId}`,
          `ዓሣ ተመዝግቧል፦ ${kg} ኪ.ግ ${species} (${form}) በ${price} ብር/ኪ.ግ። መለያ፦ ${listing.listingId}`
        )
      };
    } catch (err) {
      return {
        ok: false,
        statusCode: err.statusCode || 400,
        reply: reply(
          `Could not post catch: ${err.message}`,
          `ዓሣውን መመዝገብ አልተቻለም፦ ${err.message}`
        )
      };
    }
  }

  const orderMatch = raw.match(/^(CONFIRM|DECLINE)\s+([a-zA-Z0-9_-]+)(?:\s+(.+))?$/i);
  if (orderMatch) {
    const cmd = orderMatch[1].toUpperCase();
    const orderId = orderMatch[2];
    const reason = (orderMatch[3] || '').trim() || null;
    try {
      const updated = await transitionFishOrderStatus({
        orderId,
        actorId: vendor.userId,
        action: cmd === 'CONFIRM' ? 'accept' : 'decline',
        reason,
        prismaClient
      });
      return {
        ok: true,
        statusCode: 200,
        action: cmd,
        data: updated,
        reply: reply(
          `Order ${orderId} ${cmd === 'CONFIRM' ? 'accepted' : 'declined'}.`,
          `ትዕዛዝ ${orderId} ${cmd === 'CONFIRM' ? 'ተቀብለዋል' : 'ውድቅ አድርገዋል'}።`
        )
      };
    } catch (err) {
      return {
        ok: false,
        statusCode: err.statusCode || 400,
        reply: reply(
          `Order update failed: ${err.message}`,
          `ትዕዛዙን ማዘመን አልተቻለም፦ ${err.message}`
        )
      };
    }
  }

  return {
    ok: false,
    statusCode: 400,
    reply: reply(
      'Invalid SMS format. Use: CATCH <species> <kg> <price> or CONFIRM/DECLINE <orderId>.',
      'የተሳሳተ የSMS ቅርጸት። ይህን ይጠቀሙ፦ CATCH <ዓይነት> <ኪሎ> <ዋጋ> ወይም CONFIRM/DECLINE <መለያ>።'
    )
  };
}

async function getAdminFishReportsAndFraudFlags({ prismaClient = prisma } = {}) {
  const [completedOrders, activeListings, allOrders] = await Promise.all([
    prismaClient.fishOrder.findMany({
      where: { status: 'completed' },
      include: { listing: { select: { species: true } } }
    }),
    prismaClient.fishListing.findMany({
      where: { status: 'active' }
    }),
    prismaClient.fishOrder.findMany()
  ]);

  const kgSoldBySpecies = {};
  const priceSumBySpecies = {};
  const priceCountBySpecies = {};
  const activeFishers = new Set(activeListings.map((l) => l.vendorId));

  for (const o of completedOrders) {
    const sp = o.listing?.species || 'other';
    const kg = Number(o.finalWeightKg ?? o.quantityKg ?? 0);
    kgSoldBySpecies[sp] = (kgSoldBySpecies[sp] || 0) + kg;
    priceSumBySpecies[sp] = (priceSumBySpecies[sp] || 0) + Number(o.unitPriceBirr || 0);
    priceCountBySpecies[sp] = (priceCountBySpecies[sp] || 0) + 1;
  }

  const averagePriceBySpecies = {};
  for (const sp of Object.keys(priceSumBySpecies)) {
    averagePriceBySpecies[sp] = Math.round((priceSumBySpecies[sp] / priceCountBySpecies[sp]) * 100) / 100;
  }

  // Rule-based fraud flags
  const declinedByVendor = {};
  const expiredByBuyer = {};
  for (const o of allOrders) {
    if (o.status === 'declined') {
      declinedByVendor[o.vendorId] = (declinedByVendor[o.vendorId] || 0) + 1;
    }
    if (o.status === 'expired') {
      expiredByBuyer[o.buyerId] = (expiredByBuyer[o.buyerId] || 0) + 1;
    }
  }

  const fraudFlags = [];
  for (const [vendorId, count] of Object.entries(declinedByVendor)) {
    if (count >= 3) {
      fraudFlags.push({ type: 'high_decline_rate', targetType: 'Vendor', targetId: vendorId, count });
    }
  }
  for (const [buyerId, count] of Object.entries(expiredByBuyer)) {
    if (count >= 2) {
      fraudFlags.push({ type: 'repeated_no_show_or_expiry', targetType: 'User', targetId: buyerId, count });
    }
  }
  for (const l of activeListings) {
    const avg = averagePriceBySpecies[l.species];
    if (avg && (l.pricePerKgBirr > avg * 2.5 || l.pricePerKgBirr < avg * 0.3)) {
      fraudFlags.push({
        type: 'price_outlier',
        targetType: 'FishListing',
        targetId: l.listingId,
        pricePerKgBirr: l.pricePerKgBirr,
        speciesAvg: avg
      });
    }
  }

  return {
    reports: {
      kgSoldBySpecies,
      activeFishersCount: activeFishers.size,
      averagePriceBySpecies
    },
    fraudFlags
  };
}

module.exports = {
  SPOILAGE_NOTE,
  getFreshPickupMaxDays,
  getFishOrderExpiryHours,
  getFishPilotCommissionRate,
  assertSpeciesNotBlocked,
  createFishListing,
  placeFishOrder,
  transitionFishOrderStatus,
  fillFishRequest,
  recordFishHandover,
  confirmFishReceipt,
  runFishExpiryCheck,
  parseAndHandleFishSms,
  getAdminFishReportsAndFraudFlags
};
