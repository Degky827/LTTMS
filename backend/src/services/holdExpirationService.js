const { prisma } = require('../config/database');
const { releaseCapacity } = require('./capacityService');
const logger = require('../utils/logger');

let cleanerTimer = null;

/**
 * Sweep and release expired reservation holds
 */
async function expireStaleHolds(io = null) {
  try {
    const now = new Date();
    const expiredHolds = await prisma.reservationHold.findMany({
      where: {
        status: 'active',
        expiresAt: { lte: now }
      }
    });

    if (!expiredHolds || expiredHolds.length === 0) {
      return 0;
    }

    let processedCount = 0;

    for (const hold of expiredHolds) {
      await prisma.reservationHold.update({
        where: { id: hold.id },
        data: { status: 'expired' }
      });

      try {
        await releaseCapacity(
          hold.serviceId,
          hold.serviceDate,
          hold.timeSlot,
          hold.reservedCapacity,
          { fromHold: true }
        );
      } catch (capErr) {
        logger.error({ err: capErr.message, holdId: hold.id }, 'Error restoring capacity for expired hold');
      }

      if (hold.bookingId) {
        try {
          const booking = await prisma.booking.findUnique({ where: { id: hold.bookingId } });
          if (booking && booking.status === 'pending') {
            const previousStatus = booking.status;
            const updatedBooking = await prisma.booking.update({
              where: { id: booking.id },
              data: { status: 'expired' }
            });

            await prisma.bookingStatusHistory.create({
              data: {
                bookingId: booking.id,
                previousStatus,
                newStatus: 'expired',
                actorId: null,
                actorRole: 'system',
                reason: 'Reservation hold expired before checkout completion',
                metadata: { holdReference: hold.holdReference }
              }
            });

            if (io) {
              io.to(`user:${booking.userId}`).emit('booking:update', updatedBooking);
              io.to('admin').emit('booking:update', updatedBooking);
            }
          }
        } catch (bkgErr) {
          logger.error({ err: bkgErr.message, bookingId: hold.bookingId }, 'Error expiring booking for hold');
        }
      }

      processedCount++;
    }

    logger.info({ processedCount }, 'Swept expired reservation holds');
    return processedCount;
  } catch (err) {
    logger.error({ err: err.message }, 'Failed during hold expiration sweep');
    return 0;
  }
}

/**
 * Start background hold cleaner timer
 */
function startHoldCleaner(io = null, intervalMs = 60000) {
  if (cleanerTimer) return;
  cleanerTimer = setInterval(() => {
    expireStaleHolds(io);
  }, intervalMs);
  if (cleanerTimer.unref) {
    cleanerTimer.unref();
  }
}

/**
 * Stop background hold cleaner timer
 */
function stopHoldCleaner() {
  if (cleanerTimer) {
    clearInterval(cleanerTimer);
    cleanerTimer = null;
  }
}

module.exports = {
  expireStaleHolds,
  startHoldCleaner,
  stopHoldCleaner
};
