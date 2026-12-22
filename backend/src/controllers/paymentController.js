const crypto = require('crypto');
const { prisma } = require('../config/database');
const chapaService = require('../services/chapaService');
const { processPaymentVerification } = require('../services/paymentVerificationService');
const { getPaymentReceipt } = require('../services/receiptService');
const commissionService = require('../services/commissionService');
const { recordAuditLog } = require('../utils/auditLogger');
const logger = require('../utils/logger');

/**
 * Initialize payment checkout
 */
async function initializeCheckout(req, res, next) {
  try {
    const { bookingId, orderId, callbackUrl, returnUrl } = req.body;
    const hasBooking = Boolean(bookingId);
    const hasOrder = Boolean(orderId);
    if (hasBooking === hasOrder) {
      return res.status(400).json({
        success: false,
        message: 'Exactly one of bookingId or orderId is required'
      });
    }

    const userId = String(req.user.id || req.user._id);
    const year = new Date().getFullYear();
    const randomHex = crypto.randomBytes(4).toString('hex').toUpperCase();

    if (hasOrder) {
      const order = await prisma.fishOrder.findUnique({
        where: { orderId: String(orderId) },
        include: {
          buyer: { select: { id: true, name: true, email: true, phone: true } },
          vendor: { select: { id: true, businessName: true } }
        }
      });

      if (!order) {
        return res.status(404).json({ success: false, message: 'Fish order not found' });
      }
      if (order.buyerId && String(order.buyerId) !== userId && !['admin'].includes(req.user.role)) {
        return res.status(403).json({ success: false, message: 'Not authorized to pay for this fish order' });
      }
      if (order.paymentStatus === 'paid') {
        return res.status(400).json({ success: false, message: 'Fish order is already paid' });
      }

      let payment = await prisma.payment.findFirst({
        where: { orderId: order.orderId, status: 'pending' }
      });
      const txRef = payment ? payment.txRef : `LTTMS-FISH-${year}-${randomHex}`;

      if (!payment) {
        payment = await prisma.payment.create({
          data: {
            orderId: order.orderId,
            userId: order.buyerId,
            vendorId: order.vendorId,
            txRef,
            amount: order.totalAmount,
            currency: 'ETB',
            status: 'pending'
          }
        });
      }

      const buyerName = order.buyer?.name || 'Fish Buyer';
      const parts = buyerName.trim().split(' ');
      const chapaResult = await chapaService.initializePayment({
        amount: order.totalAmount,
        currency: 'ETB',
        email: order.buyer?.email || 'buyer@laketana.com',
        firstName: parts[0] || 'Fish',
        lastName: parts.slice(1).join(' ') || 'Buyer',
        phone: order.buyer?.phone || '',
        txRef,
        callbackUrl,
        returnUrl,
        title: 'Lake Tana Fish Market',
        description: `Fish order ${order.orderId} (${order.quantityKg} kg)`
      });

      payment = await prisma.payment.update({
        where: { id: payment.id },
        data: {
          checkoutUrl: chapaResult.checkoutUrl,
          providerResponseMetadata: chapaResult.rawResponse || undefined
        }
      });

      return res.status(200).json({
        success: true,
        data: {
          checkoutUrl: chapaResult.checkoutUrl,
          txRef,
          paymentId: payment.id,
          amount: order.totalAmount,
          currency: 'ETB'
        }
      });
    }

    const booking = await prisma.booking.findUnique({
      where: { id: String(bookingId) },
      include: {
        user: { select: { id: true, name: true, email: true, phone: true } },
        service: { select: { id: true, title: true, vendorId: true, category: true } }
      }
    });

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    if (booking.userId && booking.userId.toString() !== userId && !['admin'].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: 'Not authorized to pay for this booking' });
    }

    if (booking.paymentStatus === 'paid') {
      return res.status(400).json({ success: false, message: 'Booking is already paid' });
    }

    let payment = await prisma.payment.findFirst({
      where: {
        bookingId: booking.id,
        status: 'pending'
      }
    });

    const txRef = payment ? payment.txRef : `LTTMS-PAY-${year}-${randomHex}`;
    const vendorId = booking.vendorId || booking.service?.vendorId || null;

    if (!payment) {
      payment = await prisma.payment.create({
        data: {
          bookingId: booking.id,
          userId: booking.userId,
          vendorId,
          serviceId: booking.service?.id || booking.serviceId || null,
          txRef,
          amount: booking.totalAmount,
          currency: booking.currency || 'ETB',
          status: 'pending'
        }
      });
    }

    const touristName = booking.user?.name || 'Tourist Guest';
    const nameParts = touristName.trim().split(' ');
    const firstName = nameParts[0] || 'Tourist';
    const lastName = nameParts.slice(1).join(' ') || 'User';

    const chapaResult = await chapaService.initializePayment({
      amount: booking.totalAmount,
      currency: booking.currency || 'ETB',
      email: booking.user?.email || 'tourist@laketana.com',
      firstName,
      lastName,
      phone: booking.user?.phone || '',
      txRef,
      callbackUrl,
      returnUrl,
      title: 'Lake Tana Pay',
      description: `Reservation ${booking.bookingReference || booking.id} for ${booking.guests || 1} guests`
    });

    payment = await prisma.payment.update({
      where: { id: payment.id },
      data: {
        checkoutUrl: chapaResult.checkoutUrl,
        providerResponseMetadata: chapaResult.rawResponse || undefined
      }
    });

    await prisma.booking.update({
      where: { id: booking.id },
      data: { transactionId: txRef }
    });

    logger.info({ bookingId: booking.id, txRef, paymentId: payment.id }, 'Payment checkout initialized successfully');

    res.status(200).json({
      success: true,
      data: {
        checkoutUrl: chapaResult.checkoutUrl,
        txRef,
        paymentId: payment.id,
        amount: booking.totalAmount,
        currency: booking.currency || 'ETB'
      }
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Verify payment with Chapa and synchronize system state
 */
async function verifyPayment(req, res, next) {
  try {
    const txRef = req.params.txRef || req.params.tx_ref;
    if (!txRef) {
      return res.status(400).json({ success: false, message: 'Transaction reference is required' });
    }

    const io = req.app.get('io');
    const result = await processPaymentVerification(txRef, { io });

    res.status(200).json({
      success: true,
      data: {
        verified: result.verified,
        alreadyVerified: result.alreadyVerified,
        paymentStatus: result.payment.status,
        receiptNumber: result.payment.receiptNumber,
        booking: {
          id: result.booking?.id,
          reference: result.booking?.bookingReference,
          status: result.booking?.status,
          paymentStatus: result.booking?.paymentStatus
        }
      }
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Process Chapa Webhook notification
 */
async function handleWebhook(req, res) {
  const signature = req.headers['x-chapa-signature'];
  const rawBody = req.rawBody || JSON.stringify(req.body);

  const isSignatureValid = chapaService.verifyWebhookSignature(rawBody, signature);

  const eventPayload = req.body || {};
  const eventType = eventPayload.event || eventPayload.type || 'charge.completed';
  const txRef = eventPayload.data?.tx_ref || eventPayload.tx_ref || eventPayload.reference;

  let paymentEvent = null;
  try {
    paymentEvent = await prisma.paymentEvent.create({
      data: {
        eventType,
        provider: 'chapa',
        txRef: txRef || 'unknown',
        headers: req.headers || {},
        payload: eventPayload,
        signature: signature || null,
        signatureValid: isSignatureValid,
        status: isSignatureValid ? 'processing' : 'failed'
      }
    });
  } catch (e) {
    logger.error({ err: e.message }, 'Failed to record PaymentEvent');
  }

  if (!isSignatureValid) {
    logger.warn({ signature }, 'Rejected webhook due to invalid Chapa signature');
    return res.status(401).json({ success: false, message: 'Invalid webhook signature' });
  }

  if (!txRef) {
    if (paymentEvent) {
      await prisma.paymentEvent.update({
        where: { id: paymentEvent.id },
        data: { status: 'ignored' }
      }).catch(() => {});
    }
    return res.status(400).json({ success: false, message: 'Missing transaction reference in webhook payload' });
  }

  try {
    const io = req.app.get('io');
    await processPaymentVerification(txRef, { io });

    if (paymentEvent) {
      await prisma.paymentEvent.update({
        where: { id: paymentEvent.id },
        data: {
          status: 'processed',
          processedAt: new Date()
        }
      }).catch(() => {});
    }

    res.status(200).json({ success: true, message: 'Webhook processed successfully' });
  } catch (error) {
    if (paymentEvent) {
      await prisma.paymentEvent.update({
        where: { id: paymentEvent.id },
        data: {
          status: 'failed',
          error: error.message
        }
      }).catch(() => {});
    }
    logger.error({ error: error.message, txRef }, 'Error handling webhook verification');
    res.status(200).json({ success: false, message: error.message });
  }
}

/**
 * Get payment by transaction reference
 */
async function getPaymentByReference(req, res, next) {
  try {
    const { txRef } = req.params;
    const payment = await prisma.payment.findUnique({
      where: { txRef },
      include: {
        booking: true,
        user: { select: { id: true, name: true, email: true } }
      }
    });

    if (!payment) {
      return res.status(404).json({ success: false, message: 'Payment not found' });
    }

    const userId = String(req.user.id || req.user._id);
    const isOwner = payment.userId && payment.userId.toString() === userId;
    const isVendor = payment.vendorId && req.user.vendorId && payment.vendorId.toString() === req.user.vendorId.toString();
    const isStaff = ['admin'].includes(req.user.role);

    if (!isOwner && !isVendor && !isStaff) {
      return res.status(403).json({ success: false, message: 'Not authorized to view this payment' });
    }

    res.status(200).json({ success: true, data: payment });
  } catch (error) {
    next(error);
  }
}

/**
 * Get payment status for a booking
 */
async function getPaymentByBooking(req, res, next) {
  try {
    const bookingId = String(req.params.bookingId);
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      select: { id: true, paymentStatus: true, transactionId: true, totalAmount: true, userId: true }
    });
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    const userId = String(req.user.id || req.user._id);
    const isOwner = booking.userId.toString() === userId;
    const isStaff = ['admin'].includes(req.user.role);

    if (!isOwner && !isStaff) {
      return res.status(403).json({ success: false, message: 'Not authorized to view this booking payment status' });
    }

    const paymentRaw = await prisma.payment.findFirst({
      where: {
        OR: [
          { bookingId },
          ...(booking.transactionId ? [{ txRef: booking.transactionId }] : [])
        ]
      }
    });

    let payment = null;
    if (paymentRaw) {
      const { rawWebhookPayload, ...safePayment } = paymentRaw;
      payment = safePayment;
    }

    res.status(200).json({
      success: true,
      data: {
        bookingId: booking.id,
        paymentStatus: booking.paymentStatus,
        transactionId: booking.transactionId,
        totalAmount: booking.totalAmount,
        payment
      }
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Get current user's payments
 */
async function getMyPayments(req, res, next) {
  try {
    const userId = String(req.user.id || req.user._id);
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const skip = (page - 1) * limit;

    const [payments, total] = await Promise.all([
      prisma.payment.findMany({
        where: { userId },
        include: {
          booking: { select: { id: true, bookingReference: true, date: true, guests: true, totalAmount: true } },
          service: { select: { id: true, title: true, category: true } }
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      }),
      prisma.payment.count({ where: { userId } })
    ]);

    res.status(200).json({
      success: true,
      data: payments,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Get official payment receipt
 */
async function getReceipt(req, res, next) {
  try {
    const { identifier } = req.params;
    const receipt = await getPaymentReceipt(identifier, req.user);
    res.status(200).json({ success: true, data: receipt });
  } catch (error) {
    next(error);
  }
}

/**
 * Initialize guest payment checkout (no login required, verified by guestToken)
 */
async function initializeGuestCheckout(req, res, next) {
  try {
    const { bookingId, guestToken, callbackUrl, returnUrl } = req.body;
    if (!bookingId || !guestToken) {
      return res.status(400).json({ success: false, message: 'bookingId and guestToken are required' });
    }

    const booking = await prisma.booking.findUnique({
      where: { id: String(bookingId) },
      include: {
        service: { select: { id: true, title: true, vendorId: true, category: true } }
      }
    });

    if (!booking || !booking.isGuest || booking.guestAccessToken !== String(guestToken)) {
      return res.status(403).json({ success: false, message: 'Invalid or unauthorized guest booking token' });
    }

    if (booking.status === 'cancelled' || booking.status === 'expired') {
      return res.status(400).json({ success: false, message: 'This booking is no longer active' });
    }

    if (booking.holdExpiresAt && new Date(booking.holdExpiresAt).getTime() < Date.now() && booking.paymentStatus !== 'paid') {
      return res.status(409).json({
        success: false,
        message: 'Your 15-minute reservation hold has expired. Please start a new reservation.'
      });
    }

    if (booking.paymentStatus === 'paid') {
      return res.status(400).json({ success: false, message: 'Booking is already paid' });
    }

    let payment = await prisma.payment.findFirst({
      where: { bookingId: booking.id, status: 'pending' }
    });

    const year = new Date().getFullYear();
    const randomHex = crypto.randomBytes(4).toString('hex').toUpperCase();
    const txRef = payment ? payment.txRef : `LTTMS-PAY-${year}-${randomHex}`;
    const vendorId = booking.vendorId || booking.service?.vendorId || null;

    if (!payment) {
      payment = await prisma.payment.create({
        data: {
          bookingId: booking.id,
          userId: null,
          vendorId,
          serviceId: booking.service?.id || booking.serviceId || null,
          txRef,
          amount: booking.totalAmount,
          currency: booking.currency || 'ETB',
          status: 'pending'
        }
      });
    }

    const guestName = booking.guestName || booking.contactInformation?.fullName || 'Lake Tana Guest';
    const nameParts = guestName.trim().split(' ');
    const firstName = nameParts[0] || 'Guest';
    const lastName = nameParts.slice(1).join(' ') || 'Traveler';

    const chapaResult = await chapaService.initializePayment({
      amount: booking.totalAmount,
      currency: booking.currency || 'ETB',
      email: booking.guestEmail || booking.contactInformation?.email || 'guest@laketana.com',
      firstName,
      lastName,
      phone: booking.guestPhone || booking.contactInformation?.phone || '',
      txRef,
      callbackUrl,
      returnUrl,
      title: `Lake Tana - ${booking.service?.title || 'Tour Reservation'}`,
      description: `Guest Reservation ${booking.bookingReference || booking.id} for ${booking.guests} guest(s)`
    });

    payment = await prisma.payment.update({
      where: { id: payment.id },
      data: {
        checkoutUrl: chapaResult.checkoutUrl,
        providerResponseMetadata: chapaResult.rawResponse || undefined
      }
    });

    return res.status(200).json({
      success: true,
      message: 'Guest checkout initialized successfully',
      data: {
        paymentId: payment.id,
        txRef: payment.txRef,
        checkoutUrl: payment.checkoutUrl,
        amount: payment.amount,
        currency: payment.currency
      }
    });
  } catch (err) {
    logger.error({ err: err.message }, 'Guest checkout initialization failed');
    return next(err);
  }
}

/**
 * Record a manual pay_on_pickup payment by vendor/admin (never processed by Chapa/platform;
 * commission is only recorded in the ledger).
 */
async function recordPayOnPickup(req, res, next) {
  try {
    const { bookingId, orderId, amount, currency = 'ETB', notes } = req.body || {};
    const hasBooking = Boolean(bookingId);
    const hasOrder = Boolean(orderId);
    if ((hasBooking && hasOrder) || (!hasBooking && !hasOrder)) {
      return res.status(400).json({
        success: false,
        message: 'Exactly one of bookingId or orderId must be provided'
      });
    }

    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return res.status(400).json({ success: false, message: 'A positive payment amount is required' });
    }

    const actorId = String(req.user.id || req.user._id);
    const isStaff = ['admin', 'cooperative_leader'].includes(req.user.role);
    let vendor = await prisma.vendor.findUnique({ where: { userId: actorId } });

    let booking = null;
    if (hasBooking) {
      booking = await prisma.booking.findUnique({
        where: { id: String(bookingId) },
        include: { service: { select: { id: true, vendorId: true, categoryRefId: true } } }
      });
      if (!booking) {
        return res.status(404).json({ success: false, message: 'Booking not found' });
      }
      if (!isStaff && (!vendor || String(booking.vendorId) !== String(vendor.id))) {
        return res.status(403).json({ success: false, message: 'Not authorized to record payment for this booking' });
      }
    } else if (!vendor && !isStaff) {
      return res.status(403).json({ success: false, message: 'Vendor profile required' });
    }

    const vendorId = booking?.vendorId || vendor?.id || req.body?.vendorId || null;
    if (!vendorId) {
      return res.status(400).json({ success: false, message: 'vendorId is required' });
    }

    const year = new Date().getFullYear();
    const randomHex = crypto.randomBytes(4).toString('hex').toUpperCase();
    const txRef = `LTTMS-POP-${year}-${randomHex}`;
    const receiptNumber = `RCP-POP-${year}-${randomHex}`;

    const payment = await prisma.payment.create({
      data: {
        ...(hasBooking ? { bookingId: String(bookingId) } : { orderId: String(orderId) }),
        userId: booking?.userId || req.body?.userId || null,
        vendorId: String(vendorId),
        serviceId: booking?.serviceId || null,
        txRef,
        provider: 'manual',
        paymentMethod: 'pay_on_pickup',
        amount: numericAmount,
        currency,
        status: 'successful',
        receiptNumber,
        verifiedAt: new Date(),
        paidAt: new Date(),
        metadata: { recordedBy: actorId, notes: notes || null, platformProcessed: false }
      }
    });

    if (booking) {
      await prisma.booking.update({
        where: { id: booking.id },
        data: { paymentStatus: 'paid', paymentMethod: 'pay_on_pickup', status: 'confirmed' }
      });
    }

    const commission = await commissionService.calculateAndRecordCommission({
      ...(booking ? { booking } : { orderId: String(orderId) }),
      payment
    });

    await recordAuditLog({
      actorId,
      action: 'payment.pay_on_pickup.recorded',
      targetType: 'Payment',
      targetId: payment.id,
      newState: {
        paymentMethod: 'pay_on_pickup',
        amount: numericAmount,
        bookingId: bookingId || null,
        orderId: orderId || null,
        commissionId: commission?.id || null
      },
      req
    });

    return res.status(201).json({
      success: true,
      data: { payment, commission }
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  initializeCheckout,
  initializeGuestCheckout,
  verifyPayment,
  handleWebhook,
  recordPayOnPickup,
  getPaymentByReference,
  getPaymentByBooking,
  getMyPayments,
  getReceipt
};
