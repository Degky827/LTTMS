const { prisma } = require('../config/database');
const commissionService = require('./commissionService');
const vendorLedgerService = require('./vendorLedgerService');
const { releaseCapacity } = require('./capacityService');
const logger = require('../utils/logger');

const inFlightRefunds = new Map();

/**
 * Process and execute a financial refund for an approved RefundRequest
 */
async function processRefundExecution(refundRequestId, adminUser) {
  const key = String(refundRequestId);
  if (inFlightRefunds.has(key)) {
    return inFlightRefunds.get(key);
  }

  const execution = (async () => {
    const refundRequest = await prisma.refundRequest.findUnique({
      where: { id: key },
      include: { booking: true, vendor: true }
    });

    if (!refundRequest) {
      const error = new Error('Refund request not found');
      error.statusCode = 404;
      throw error;
    }

    if (['completed', 'processed'].includes(refundRequest.status)) {
      return {
        success: true,
        alreadyProcessed: true,
        refundRequest
      };
    }

    const booking = refundRequest.booking;
    if (!booking) {
      const error = new Error('Associated booking not found for refund request');
      error.statusCode = 400;
      throw error;
    }

    const payment = await prisma.payment.findFirst({
      where: {
        OR: [
          { bookingId: booking.id },
          ...(booking.transactionId ? [{ txRef: booking.transactionId }] : [])
        ]
      }
    });

    const refundAmount = Math.round(Number(refundRequest.amount) * 100) / 100;

    let commissionReversal = null;
    try {
      commissionReversal = await commissionService.reverseCommission({
        bookingId: booking.id,
        refundAmount
      });
    } catch (commErr) {
      logger.warn({ err: commErr.message }, 'Commission reversal warning');
    }

    const vendorId = refundRequest.vendorId || refundRequest.vendor?.id || booking.vendorId;
    const vendorDebitAmount = commissionReversal ? commissionReversal.reversedVendorShare : refundAmount;

    if (vendorId) {
      try {
        await vendorLedgerService.recordRefundDebit({
          vendorId,
          bookingId: booking.id,
          refundRequestId: refundRequest.id,
          amount: vendorDebitAmount,
          reference: `REF-${refundRequest.id}`,
          description: `Refund deduction for booking ${booking.bookingReference || booking.id}`
        });
      } catch (ledgerErr) {
        logger.warn({ err: ledgerErr.message }, 'Vendor ledger refund debit warning');
      }
    }

    if (payment) {
      const isFullRefund = refundAmount >= payment.amount;
      await prisma.payment.update({
        where: { id: payment.id },
        data: { status: isFullRefund ? 'refunded' : 'partially_refunded' }
      });
    }

    await prisma.booking.update({
      where: { id: booking.id },
      data: { paymentStatus: 'refunded', status: 'cancelled' }
    });

    try {
      if (booking.serviceId && booking.date) {
        await releaseCapacity(
          booking.serviceId,
          booking.date,
          booking.timeSlot || 'all_day',
          booking.guests || 1,
          { fromHold: false }
        );
      }
    } catch (capErr) {
      logger.warn({ err: capErr.message }, 'Capacity release warning during refund execution');
    }

    const updatedRefund = await prisma.refundRequest.update({
      where: { id: refundRequest.id },
      data: {
        status: 'completed',
        processedAt: new Date(),
        ...(adminUser ? { reviewedById: String(adminUser.id || adminUser._id) } : {})
      }
    });

    logger.info({ refundRequestId: key, refundAmount }, 'Refund execution completed successfully');

    return {
      success: true,
      alreadyProcessed: false,
      refundRequest: updatedRefund,
      refundAmount,
      commissionReversal
    };
  })();

  inFlightRefunds.set(key, execution);
  try {
    return await execution;
  } finally {
    inFlightRefunds.delete(key);
  }
}

module.exports = {
  processRefundExecution
};
