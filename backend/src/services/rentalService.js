const crypto = require('crypto');
const { prisma } = require('../config/database');
const { checkVendorPermitsForPublish } = require('./permitService');
const { transitionBookingStatus } = require('./bookingStateMachine');
const { acquireCapacity, normalizeDate, normalizeSlotKey } = require('./capacityService');
const { recordAuditLog } = require('../utils/auditLogger');

const RENTAL_ITEM_TYPES = Object.freeze([
  'tankwa',
  'motor_boat',
  'kayak',
  'life_jacket',
  'fishing_gear'
]);

const BOAT_ITEM_TYPES = new Set(['tankwa', 'motor_boat', 'kayak']);
const DEPOSIT_STATUSES = Object.freeze(['pending', 'held_by_vendor', 'returned', 'deducted']);

function getNonMotorisedCapacityLimit() {
  return Number(process.env.NON_MOTORISED_CAPACITY_LIMIT || 6);
}

function hasSpecialAuthorisationPermit(permits = [], now = new Date()) {
  const nowMs = new Date(now).getTime();
  return permits.some((p) => {
    if (p.status !== 'approved') return false;
    if (p.expiresAt && new Date(p.expiresAt).getTime() <= nowMs) return false;
    if (!['vessel_registration', 'rental_permit'].includes(p.permitType)) return false;
    const text = `${p.issuer || ''} ${p.permitNumber || ''}`.toLowerCase();
    return text.includes('special') || text.includes('authoris') || text.includes('authoriz') || p.permitType === 'rental_permit';
  });
}

function hasApprovedSkipperCertificate(permits = [], now = new Date()) {
  const nowMs = new Date(now).getTime();
  return permits.some((p) => {
    if (p.permitType !== 'skipper_certificate' || p.status !== 'approved') return false;
    if (p.expiresAt && new Date(p.expiresAt).getTime() <= nowMs) return false;
    return true;
  });
}

/**
 * Validate Directive 1162/2026 & safety rules for creating/updating/publishing a rental item.
 */
async function validateRentalItemRules(itemData, vendorId, {
  prismaClient = prisma,
  requirePublishPermits = false,
  now = new Date(),
  nonMotorisedLimit = getNonMotorisedCapacityLimit()
} = {}) {
  const itemType = String(itemData.itemType || '');
  if (!RENTAL_ITEM_TYPES.includes(itemType)) {
    const err = new Error(`Invalid rental itemType '${itemType}'`);
    err.statusCode = 400;
    err.code = 'INVALID_ITEM_TYPE';
    throw err;
  }

  const motorised = Boolean(itemData.motorised) || itemType === 'motor_boat';
  const requiresOperator = Boolean(itemData.requiresOperator);
  const capacityPersons = Number(itemData.capacityPersons || 1);

  if (capacityPersons < 1) {
    const err = new Error('capacity_persons must be at least 1');
    err.statusCode = 400;
    err.code = 'INVALID_CAPACITY';
    throw err;
  }

  const permits = await prismaClient.vendorPermit.findMany({
    where: { vendorId: String(vendorId) }
  });

  if (motorised) {
    if (!requiresOperator) {
      const err = new Error('Motorised boats require requires_operator = true');
      err.statusCode = 400;
      err.code = 'OPERATOR_REQUIRED';
      throw err;
    }
    if (!hasApprovedSkipperCertificate(permits, now)) {
      const err = new Error('Motorised boats require an approved, unexpired skipper_certificate permit');
      err.statusCode = 403;
      err.code = 'SKIPPER_CERTIFICATE_REQUIRED';
      throw err;
    }
  }

  if (!motorised && BOAT_ITEM_TYPES.has(itemType) && capacityPersons >= nonMotorisedLimit) {
    if (!hasSpecialAuthorisationPermit(permits, now)) {
      const err = new Error(
        `Non-motorised boats with capacity >= ${nonMotorisedLimit} require an approved permit noting special authorisation (Directive 1162/2026)`
      );
      err.statusCode = 403;
      err.code = 'SPECIAL_AUTHORISATION_REQUIRED';
      throw err;
    }
  }

  if (requirePublishPermits) {
    const permitCheck = await checkVendorPermitsForPublish(vendorId, { prismaClient, now });
    if (!permitCheck.allowed) {
      const err = new Error('Vendor does not hold all required approved permits for rental_owner');
      err.statusCode = 403;
      err.code = 'PERMITS_REQUIRED';
      err.missingPermits = permitCheck.missingPermits;
      throw err;
    }
  }

  return { valid: true, motorised, requiresOperator };
}

/**
 * Create a rental booking + 15-minute hold using row-level locking on rental_item
 * to prevent overlapping double-bookings.
 */
async function createRentalBooking({
  itemId,
  userId,
  date,
  timeSlot,
  startTime,
  dueTime,
  guests = 1,
  pricingMode = 'hourly',
  specialRequests = null,
  idempotencyKey = null,
  prismaClient = prisma
}) {
  const start = new Date(startTime);
  const due = new Date(dueTime);
  const groupSize = Number(guests || 1);

  if (Number.isNaN(start.getTime()) || Number.isNaN(due.getTime()) || due <= start) {
    const err = new Error('Valid startTime and dueTime (dueTime > startTime) are required');
    err.statusCode = 400;
    err.code = 'INVALID_RENTAL_WINDOW';
    throw err;
  }
  if (!Number.isInteger(groupSize) || groupSize < 1) {
    const err = new Error('Group size must be a positive integer');
    err.statusCode = 400;
    err.code = 'INVALID_GROUP_SIZE';
    throw err;
  }

  if (idempotencyKey) {
    const existingBooking = await prismaClient.booking.findUnique({
      where: { idempotencyKey },
      include: { rental: true }
    });
    if (existingBooking) {
      return { booking: existingBooking, rental: existingBooking.rental, idempotentReplay: true };
    }
  }

  return prismaClient.$transaction(async (tx) => {
    // Row-level lock on rental_item in PostgreSQL
    if (typeof tx.$queryRaw === 'function') {
      await tx.$queryRaw`SELECT "item_id" FROM "rental_item" WHERE "item_id" = ${String(itemId)} FOR UPDATE`;
    }

    const item = await tx.rentalItem.findUnique({
      where: { itemId: String(itemId) },
      include: { service: true, vendor: true }
    });

    if (!item) {
      const err = new Error('Rental item not found');
      err.statusCode = 404;
      throw err;
    }

    if (item.status !== 'active' || item.service?.status !== 'published') {
      const err = new Error('Rental item is not currently active or published');
      err.statusCode = 400;
      err.code = 'ITEM_NOT_AVAILABLE';
      throw err;
    }

    if (groupSize > item.capacityPersons) {
      const err = new Error(`Group size (${groupSize}) exceeds item capacity (${item.capacityPersons})`);
      err.statusCode = 400;
      err.code = 'CAPACITY_EXCEEDED';
      throw err;
    }

    // Life-jacket enforcement: each booking must include life jackets equal to group size
    if (BOAT_ITEM_TYPES.has(item.itemType) && Number(item.lifeJacketsAvailable || 0) < groupSize) {
      const err = new Error(
        `Insufficient life jackets (${item.lifeJacketsAvailable || 0}) for group size (${groupSize})`
      );
      err.statusCode = 400;
      err.code = 'INSUFFICIENT_LIFE_JACKETS';
      throw err;
    }

    // Check overlapping active/pending rentals for the same item
    const overlapping = await tx.rental.findFirst({
      where: {
        itemId: item.itemId,
        startTime: { lt: due },
        dueTime: { gt: start },
        booking: {
          status: { in: ['pending', 'confirmed'] }
        }
      }
    });

    if (overlapping) {
      const err = new Error('This rental item is already booked or held for the selected time window');
      err.statusCode = 409;
      err.code = 'RENTAL_TIME_CONFLICT';
      throw err;
    }

    const hours = Math.max(1, Math.ceil((due.getTime() - start.getTime()) / (60 * 60 * 1000)));
    const days = Math.max(1, Math.ceil(hours / 24));
    const rentalFee =
      pricingMode === 'daily' && item.pricePerDayBirr > 0
        ? Math.round(item.pricePerDayBirr * days * 100) / 100
        : Math.round((item.pricePerHourBirr || item.service?.price || 0) * hours * 100) / 100;

    // Deposit is paid directly to vendor at handover, NEVER included in platform online totalAmount
    const bookingDate = normalizeDate(date || start);
    const slotKey = normalizeSlotKey(timeSlot || `${start.toISOString().slice(11, 16)}-${due.toISOString().slice(11, 16)}`);
    const holdExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
    const year = new Date().getFullYear();
    const bookingReference = `LTTMS-BK-${year}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    if (item.service && typeof tx.reservationCapacity?.upsert === 'function') {
      await acquireCapacity(item.service, bookingDate, slotKey, groupSize, { asHold: true, tx });
    }

    const booking = await tx.booking.create({
      data: {
        bookingReference,
        userId: String(userId),
        vendorId: item.vendorId,
        serviceId: item.serviceId,
        date: bookingDate,
        timeSlot: slotKey,
        guests: groupSize,
        adults: groupSize,
        children: 0,
        priceSnapshot: rentalFee,
        totalAmount: rentalFee,
        currency: 'ETB',
        serviceTitleSnapshot: item.name,
        confirmationType: item.service?.confirmationType || 'vendor_confirmation',
        status: 'pending',
        paymentStatus: 'unpaid',
        holdExpiresAt,
        specialRequests: specialRequests || null,
        idempotencyKey: idempotencyKey || null,
        pricingSnapshot: {
          pricingMode,
          hours,
          days,
          rentalFee,
          depositBirrPayAtHandover: item.depositBirr || 0
        }
      }
    });

    if (typeof tx.reservationHold?.create === 'function') {
      await tx.reservationHold.create({
        data: {
          holdReference: `HLD-${year}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
          bookingId: booking.id,
          serviceId: item.serviceId,
          serviceDate: bookingDate,
          timeSlot: slotKey,
          reservedCapacity: groupSize,
          status: 'active',
          expiresAt: holdExpiresAt
        }
      });
    }

    const rental = await tx.rental.create({
      data: {
        bookingId: booking.id,
        itemId: item.itemId,
        startTime: start,
        dueTime: due,
        lifeJacketsGiven: BOAT_ITEM_TYPES.has(item.itemType) ? groupSize : 0,
        depositStatus: 'pending'
      }
    });

    return {
      booking,
      rental,
      depositInfo: {
        depositBirr: item.depositBirr || 0,
        paidAtHandoverToVendor: true
      }
    };
  });
}

async function recordHandover({
  rentalId,
  vendorId,
  actorId,
  conditionOut,
  lifeJacketsGiven,
  depositReceived = false,
  req = null,
  prismaClient = prisma
}) {
  const rental = await prismaClient.rental.findUnique({
    where: { rentalId: String(rentalId) },
    include: { item: true, booking: true }
  });
  if (!rental || String(rental.item.vendorId) !== String(vendorId)) {
    const err = new Error('Rental not found for this vendor');
    err.statusCode = 404;
    throw err;
  }

  const nextDepositStatus = depositReceived ? 'held_by_vendor' : 'pending';
  const updated = await prismaClient.rental.update({
    where: { rentalId: rental.rentalId },
    data: {
      handedOverAt: new Date(),
      conditionOut: conditionOut ? String(conditionOut).trim() : 'good',
      lifeJacketsGiven: Number(lifeJacketsGiven ?? rental.lifeJacketsGiven ?? rental.booking?.guests ?? 0),
      depositStatus: nextDepositStatus
    }
  });

  await recordAuditLog({
    actorId,
    action: 'rental.handover.recorded',
    targetType: 'Rental',
    targetId: rental.rentalId,
    previousState: { handedOverAt: rental.handedOverAt, depositStatus: rental.depositStatus },
    newState: {
      handedOverAt: updated.handedOverAt,
      conditionOut: updated.conditionOut,
      lifeJacketsGiven: updated.lifeJacketsGiven,
      depositStatus: updated.depositStatus
    },
    req
  });

  return updated;
}

async function recordReturn({
  rentalId,
  vendorId,
  actorId,
  actorUser = null,
  conditionIn,
  damageNote = null,
  depositStatus = 'returned',
  req = null,
  prismaClient = prisma
}) {
  if (!['returned', 'deducted'].includes(depositStatus)) {
    const err = new Error("depositStatus on return must be 'returned' or 'deducted'");
    err.statusCode = 400;
    throw err;
  }

  const rental = await prismaClient.rental.findUnique({
    where: { rentalId: String(rentalId) },
    include: { item: true, booking: true }
  });
  if (!rental || String(rental.item.vendorId) !== String(vendorId)) {
    const err = new Error('Rental not found for this vendor');
    err.statusCode = 404;
    throw err;
  }

  const updated = await prismaClient.rental.update({
    where: { rentalId: rental.rentalId },
    data: {
      returnedAt: new Date(),
      conditionIn: conditionIn ? String(conditionIn).trim() : 'good',
      damageNote: damageNote ? String(damageNote).trim() : null,
      depositStatus
    }
  });

  if (rental.booking && rental.booking.status === 'confirmed' && actorUser) {
    await transitionBookingStatus(rental.booking, 'completed', actorUser, {
      reason: 'Rental equipment returned'
    }).catch(() => {});
  }

  await recordAuditLog({
    actorId,
    action: 'rental.return.recorded',
    targetType: 'Rental',
    targetId: rental.rentalId,
    previousState: { returnedAt: rental.returnedAt, depositStatus: rental.depositStatus },
    newState: {
      returnedAt: updated.returnedAt,
      conditionIn: updated.conditionIn,
      damageNote: updated.damageNote,
      depositStatus: updated.depositStatus
    },
    req
  });

  await recordAuditLog({
    actorId,
    action: 'rental.deposit.decided',
    targetType: 'Rental',
    targetId: rental.rentalId,
    previousState: { depositStatus: rental.depositStatus },
    newState: { depositStatus: updated.depositStatus, damageNote: updated.damageNote },
    req
  });

  return updated;
}

module.exports = {
  RENTAL_ITEM_TYPES,
  DEPOSIT_STATUSES,
  getNonMotorisedCapacityLimit,
  hasSpecialAuthorisationPermit,
  hasApprovedSkipperCertificate,
  validateRentalItemRules,
  createRentalBooking,
  recordHandover,
  recordReturn
};
