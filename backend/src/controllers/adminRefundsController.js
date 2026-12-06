const { prisma } = require('../config/database');
const paymentRefundService = require('../services/paymentRefundService');
const { notifyUser } = require('../utils/socket');
const sendEmail = require('../utils/email');
const logger = require('../utils/logger');

// @desc    Admin: List refund requests
// @route   GET /api/v1/admin/refunds
// @access  Private (Admin)
exports.getRefundRequests = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const where = {};
    if (req.query.status) where.status = req.query.status;
    if (req.query.vendorId) where.vendorId = String(req.query.vendorId);

    const [refunds, total] = await Promise.all([
      prisma.refundRequest.findMany({
        where,
        include: {
          user: { select: { id: true, name: true, email: true } },
          vendor: { select: { id: true, businessName: true } },
          booking: { select: { id: true, bookingReference: true, totalAmount: true } }
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      }),
      prisma.refundRequest.count({ where })
    ]);

    res.status(200).json({
      success: true,
      count: refunds.length,
      total,
      page,
      pages: Math.ceil(total / limit),
      data: refunds
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Admin: Get single refund request detail
// @route   GET /api/v1/admin/refunds/:refundId
// @access  Private (Admin)
exports.getRefundRequestDetail = async (req, res, next) => {
  try {
    const id = String(req.params.refundId || req.params.id);
    const refund = await prisma.refundRequest.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, name: true, email: true, phone: true } },
        vendor: { select: { id: true, businessName: true, businessEmail: true, phone: true } },
        booking: {
          include: {
            service: { select: { id: true, title: true, price: true, category: true } }
          }
        }
      }
    });

    if (!refund) {
      return res.status(404).json({ success: false, message: 'Refund request not found' });
    }

    const paymentRaw = await prisma.payment.findFirst({
      where: {
        OR: [
          ...(refund.booking?.id ? [{ bookingId: refund.booking.id }] : []),
          ...(refund.booking?.transactionId ? [{ txRef: refund.booking.transactionId }] : [])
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
        refund,
        payment
      }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Admin: Approve refund request
// @route   PATCH /api/v1/admin/refunds/:refundId/approve
// @access  Private (Admin)
exports.approveRefund = async (req, res, next) => {
  try {
    const id = String(req.params.refundId || req.params.id);
    const existing = await prisma.refundRequest.findUnique({
      where: { id },
      include: { user: true, booking: true }
    });

    if (!existing) {
      return res.status(404).json({ success: false, message: 'Refund request not found' });
    }

    if (['approved', 'completed', 'processed'].includes(existing.status)) {
      return res.status(400).json({ success: false, message: `Refund is already in status '${existing.status}'` });
    }

    const refund = await prisma.refundRequest.update({
      where: { id },
      data: {
        status: 'approved',
        reviewedById: String(req.user.id || req.user._id),
        reviewedAt: new Date(),
        ...(req.body.adminNote ? { adminNote: req.body.adminNote } : {})
      },
      include: { user: true, booking: true }
    });

    const execution = await paymentRefundService.processRefundExecution(refund.id, req.user);

    if (refund.user) {
      notifyUser(refund.user.id, 'refund:approved', {
        refundId: refund.id,
        amount: refund.amount,
        status: 'approved'
      });

      if (refund.user.email) {
        sendEmail({
          to: refund.user.email,
          subject: 'Refund Approved - Lake Tana Booking',
          template: 'refund-update',
          context: {
            name: refund.user.name,
            amount: refund.amount,
            status: 'Approved',
            statusText: 'Your refund has been approved and processed',
            note: req.body.adminNote || 'Refund has been credited back to your account'
          }
        }).catch(e => logger.warn({ err: e.message }, 'Failed to dispatch refund email'));
      }
    }

    res.status(200).json({
      success: true,
      message: 'Refund approved and executed successfully',
      data: {
        refund,
        execution
      }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Admin: Reject refund request
// @route   PATCH /api/v1/admin/refunds/:refundId/reject
// @access  Private (Admin)
exports.rejectRefund = async (req, res, next) => {
  try {
    const id = String(req.params.refundId || req.params.id);
    const { reason, adminNote } = req.body;
    const existing = await prisma.refundRequest.findUnique({
      where: { id },
      include: { user: true }
    });

    if (!existing) {
      return res.status(404).json({ success: false, message: 'Refund request not found' });
    }

    if (['completed', 'processed'].includes(existing.status)) {
      return res.status(400).json({ success: false, message: 'Completed refunds cannot be rejected' });
    }

    const rejectionReason = reason || 'Refund request declined according to booking cancellation policy';
    const refund = await prisma.refundRequest.update({
      where: { id },
      data: {
        status: 'rejected',
        reviewedById: String(req.user.id || req.user._id),
        reviewedAt: new Date(),
        rejectionReason,
        ...(adminNote ? { adminNote } : {})
      },
      include: { user: true }
    });

    if (refund.user) {
      notifyUser(refund.user.id, 'refund:rejected', {
        refundId: refund.id,
        reason: refund.rejectionReason
      });

      if (refund.user.email) {
        sendEmail({
          to: refund.user.email,
          subject: 'Refund Request Update - Lake Tana',
          template: 'refund-update',
          context: {
            name: refund.user.name,
            amount: refund.amount,
            status: 'Declined',
            statusText: 'Refund Request Declined',
            note: refund.rejectionReason
          }
        }).catch(e => logger.warn({ err: e.message }, 'Failed to dispatch refund rejection email'));
      }
    }

    res.status(200).json({
      success: true,
      message: 'Refund request rejected',
      data: refund
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Admin: Retry failed refund execution
// @route   POST /api/v1/admin/refunds/:refundId/retry
// @access  Private (Admin)
exports.retryRefund = async (req, res, next) => {
  try {
    const execution = await paymentRefundService.processRefundExecution(req.params.refundId || req.params.id, req.user);
    res.status(200).json({
      success: true,
      message: 'Refund execution retried successfully',
      data: execution
    });
  } catch (err) {
    next(err);
  }
};
