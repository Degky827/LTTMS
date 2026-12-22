const crypto = require('crypto');
const { prisma } = require('../config/database');
const chapaService = require('./chapaService');
const commissionService = require('./commissionService');
const vendorLedgerService = require('./vendorLedgerService');
const sendEmail = require('../utils/email');
const logger = require('../utils/logger');

const inFlightVerifications = new Map();

/**
 * Perform idempotent server-side verification and status synchronization
 */
async function processPaymentVerification(txRef, options = {}) {
  if (inFlightVerifications.has(txRef)) {
    return inFlightVerifications.get(txRef);
  }

  const execution = (async () => {
    const io = options.io || null;

    let payment = await prisma.payment.findUnique({
      where: { txRef },
      include: { booking: true, user: true }
    });

    if (!payment) {
      const booking = await prisma.booking.findFirst({
        where: { transactionId: txRef },
        include: { user: true, service: true }
      });

      if (!booking) {
        const error = new Error(`Transaction reference ${txRef} not found in system`);
        error.statusCode = 404;
        throw error;
      }

      payment = await prisma.payment.create({
        data: {
          bookingId: booking.id,
          userId: booking.userId,
          vendorId: booking.vendorId || booking.service?.vendorId || null,
          serviceId: booking.serviceId || null,
          txRef,
          amount: booking.totalAmount,
          currency: booking.currency || 'ETB',
          status: 'pending'
        },
        include: { booking: true, user: true }
      });
    }

    if (['successful', 'success'].includes(payment.status)) {
      logger.info({ txRef, paymentId: payment.id }, 'Payment already verified (idempotent return)');
      return {
        verified: true,
        alreadyVerified: true,
        payment,
        booking: payment.booking
      };
    }

    const verification = await chapaService.verifyPayment(txRef);

    if (!verification.verified) {
      const failedPayment = await prisma.payment.update({
        where: { id: payment.id },
        data: {
          status: 'failed',
          failedAt: new Date(),
          failureReason: verification.rawData?.message || 'Verification rejected by gateway'
        },
        include: { booking: true, user: true }
      });

      return {
        verified: false,
        payment: failedPayment,
        booking: failedPayment.booking
      };
    }

    let receiptNumber = payment.receiptNumber;
    if (!receiptNumber) {
      const year = new Date().getFullYear();
      const randomHex = crypto.randomBytes(3).toString('hex').toUpperCase();
      receiptNumber = `RCP-${year}-${randomHex}`;
    }

    payment = await prisma.payment.update({
      where: { id: payment.id },
      data: {
        status: 'successful',
        verifiedAt: new Date(),
        paidAt: new Date(),
        chapaReference: verification.reference,
        processorReference: verification.reference,
        providerAmount: verification.amount,
        providerCurrency: verification.currency || payment.currency || 'ETB',
        paymentMethod: verification.paymentMethod || 'chapa',
        providerResponseMetadata: verification.rawData || undefined,
        receiptNumber
      },
      include: { booking: true, user: true }
    });

    const targetBookingId = payment.bookingId || payment.booking?.id;
    let booking = null;
    if (targetBookingId) {
      booking = await prisma.booking.update({
        where: { id: targetBookingId },
        data: {
          paymentStatus: 'paid',
          status: 'confirmed',
          ...(!payment.booking?.transactionId ? { transactionId: txRef } : {})
        },
        include: { service: true, user: true }
      });
    }

    let commission = null;
    if (booking) {
      try {
        commission = await commissionService.calculateAndRecordCommission({
          booking,
          payment
        });
      } catch (commErr) {
        logger.error({ err: commErr.message, txRef }, 'Error calculating commission during verification');
      }
    } else if (payment.orderId) {
      try {
        commission = await commissionService.calculateAndRecordCommission({
          orderId: payment.orderId,
          payment
        });
      } catch (commErr) {
        logger.error({ err: commErr.message, txRef }, 'Error calculating order commission during verification');
      }
    }

    const vendorId = payment.vendorId || booking?.vendorId || booking?.service?.vendorId;
    if (vendorId && commission) {
      try {
        await vendorLedgerService.recordBookingCredit({
          vendorId,
          bookingId: booking.id,
          paymentId: payment.id,
          amount: commission.vendorEarning,
          reference: txRef,
          description: `Earning from booking ${booking.bookingReference || booking.id}`
        });
      } catch (ledgerErr) {
        logger.error({ err: ledgerErr.message, txRef }, 'Error crediting vendor ledger');
      }
    }

    if (io) {
      const userId = booking?.userId || payment.userId;
      if (userId) {
        io.to(`user:${userId}`).emit('payment:update', {
          bookingId: booking?.id,
          paymentStatus: 'paid',
          status: 'confirmed',
          receiptNumber: payment.receiptNumber
        });
        io.to(`user:${userId}`).emit('booking:update', booking);
      }
      io.to('admin').emit('payment:update', {
        bookingId: booking?.id,
        totalAmount: payment.amount,
        txRef
      });
    }

    const user = booking?.user || payment.user || await prisma.user.findUnique({ where: { id: payment.userId } });
    if (user && user.email) {
      sendEmail({
        to: user.email,
        subject: 'Payment Confirmed - Lake Tana Booking',
        template: 'payment-confirmation',
        context: {
          name: user.name,
          service: booking?.service?.title || 'Tour Service',
          amount: payment.amount,
          receiptNumber: payment.receiptNumber,
          date: booking?.date || new Date().toISOString(),
          bookingId: booking?.id
        }
      }).catch(mailErr => logger.warn({ err: mailErr.message }, 'Failed to send payment email'));
    }

    logger.info({ txRef, paymentId: payment.id, receiptNumber: payment.receiptNumber }, 'Payment verification completed');

    return {
      verified: true,
      alreadyVerified: false,
      payment,
      booking,
      commission
    };
  })();

  inFlightVerifications.set(txRef, execution);
  try {
    return await execution;
  } finally {
    inFlightVerifications.delete(txRef);
  }
}

module.exports = {
  processPaymentVerification
};
