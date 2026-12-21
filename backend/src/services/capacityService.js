const { prisma } = require('../config/database');

class CapacityConflictError extends Error {
  constructor(message = 'Requested capacity exceeds available capacity for this date and time slot') {
    super(message);
    this.name = 'CapacityConflictError';
    this.statusCode = 409;
    this.code = 'CAPACITY_CONFLICT';
  }
}

/**
 * Normalize date to UTC midnight (00:00:00.000Z)
 */
function normalizeDate(inputDate) {
  const d = new Date(inputDate);
  if (Number.isNaN(d.getTime())) {
    throw new Error('Invalid date provided for capacity calculation');
  }
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0));
}

/**
 * Normalize time slot identifier
 */
function normalizeSlotKey(timeSlot) {
  if (!timeSlot || typeof timeSlot !== 'string' || timeSlot.trim() === '') {
    return 'all_day';
  }
  return timeSlot.trim().toLowerCase();
}

/**
 * Determine configured total capacity for a service and time slot
 */
function getEffectiveCapacity(service, timeSlotKey) {
  if (timeSlotKey && timeSlotKey !== 'all_day' && Array.isArray(service.timeSlots)) {
    const matchedSlot = service.timeSlots.find(slot => {
      const formatted = `${slot.startTime}-${slot.endTime}`.toLowerCase();
      return formatted === timeSlotKey || slot.startTime === timeSlotKey;
    });
    if (matchedSlot && matchedSlot.maxCapacity) {
      return Number(matchedSlot.maxCapacity);
    }
  }
  return Number(service.dailyCapacity || 20);
}

/**
 * Ensure a capacity ledger row exists for the given slot
 */
async function ensureCapacitySlot(service, date, timeSlot, tx = prisma) {
  const normDate = normalizeDate(date);
  const slotKey = normalizeSlotKey(timeSlot);
  const serviceId = String(service.id || service._id || service);
  const totalCap = getEffectiveCapacity(service, slotKey);

  return tx.reservationCapacity.upsert({
    where: {
      serviceId_date_timeSlot: {
        serviceId,
        date: normDate,
        timeSlot: slotKey
      }
    },
    update: {},
    create: {
      serviceId,
      date: normDate,
      timeSlot: slotKey,
      totalCapacity: totalCap,
      reservedCapacity: 0,
      heldCapacity: 0,
      remainingCapacity: totalCap
    }
  });
}

/**
 * Concurrency-Safe Atomic Capacity Acquisition
 * Uses a Prisma transaction with conditional UPDATE (remainingCapacity >= requestedGuests)
 * to prevent race conditions and overbooking under concurrency.
 */
async function acquireCapacity(service, date, timeSlot, guests, options = {}) {
  const normDate = normalizeDate(date);
  const slotKey = normalizeSlotKey(timeSlot);
  const serviceId = String(service.id || service._id || service);
  const requestedGuests = Number(guests || 1);
  const asHold = Boolean(options.asHold);

  if (requestedGuests <= 0) {
    throw new Error('Requested capacity must be a positive integer');
  }

  const runInTx = async (tx) => {
    await ensureCapacitySlot(service, normDate, slotKey, tx);

    const updated = await tx.reservationCapacity.updateMany({
      where: {
        serviceId,
        date: normDate,
        timeSlot: slotKey,
        remainingCapacity: { gte: requestedGuests }
      },
      data: {
        heldCapacity: { increment: asHold ? requestedGuests : 0 },
        reservedCapacity: { increment: asHold ? 0 : requestedGuests },
        remainingCapacity: { decrement: requestedGuests }
      }
    });

    if (updated.count === 0) {
      throw new CapacityConflictError(
        `Insufficient capacity on ${normDate.toISOString().split('T')[0]} (Slot: ${slotKey}). Requested: ${requestedGuests} seats.`
      );
    }

    return tx.reservationCapacity.findUnique({
      where: {
        serviceId_date_timeSlot: {
          serviceId,
          date: normDate,
          timeSlot: slotKey
        }
      }
    });
  };

  if (options.tx) {
    return runInTx(options.tx);
  }
  return prisma.$transaction(runInTx);
}

/**
 * Atomically convert a temporary hold to a confirmed reservation
 */
async function convertHoldToReserved(service, date, timeSlot, guests) {
  const normDate = normalizeDate(date);
  const slotKey = normalizeSlotKey(timeSlot);
  const serviceId = String(service.id || service._id || service);
  const count = Number(guests || 1);

  const res = await prisma.reservationCapacity.updateMany({
    where: {
      serviceId,
      date: normDate,
      timeSlot: slotKey
    },
    data: {
      heldCapacity: { decrement: count },
      reservedCapacity: { increment: count }
    }
  });

  if (res.count === 0) return null;

  return prisma.reservationCapacity.findUnique({
    where: {
      serviceId_date_timeSlot: {
        serviceId,
        date: normDate,
        timeSlot: slotKey
      }
    }
  });
}

/**
 * Atomically release capacity back to the available pool
 */
async function releaseCapacity(service, date, timeSlot, guests, options = {}) {
  const normDate = normalizeDate(date);
  const slotKey = normalizeSlotKey(timeSlot);
  const serviceId = String(service.id || service._id || service);
  const count = Number(guests || 1);
  const fromHold = Boolean(options.fromHold);

  const res = await prisma.reservationCapacity.updateMany({
    where: {
      serviceId,
      date: normDate,
      timeSlot: slotKey
    },
    data: {
      heldCapacity: { decrement: fromHold ? count : 0 },
      reservedCapacity: { decrement: fromHold ? 0 : count },
      remainingCapacity: { increment: count }
    }
  });

  if (res.count === 0) return null;

  return prisma.reservationCapacity.findUnique({
    where: {
      serviceId_date_timeSlot: {
        serviceId,
        date: normDate,
        timeSlot: slotKey
      }
    }
  });
}

module.exports = {
  CapacityConflictError,
  normalizeDate,
  normalizeSlotKey,
  getEffectiveCapacity,
  ensureCapacitySlot,
  acquireCapacity,
  convertHoldToReserved,
  releaseCapacity
};
