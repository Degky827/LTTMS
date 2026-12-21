const { prisma } = require('../config/database');
const { transitionBookingStatus } = require('../services/bookingStateMachine');
const { createNotification } = require('../services/notificationService');

/**
 * Helper to resolve authenticated vendor profile
 */
async function resolveVendor(userId) {
  const vendor = await prisma.vendor.findUnique({ where: { userId: String(userId) } });
  if (!vendor) {
    const error = new Error('Vendor profile not found for this user account');
    error.statusCode = 404;
    throw error;
  }
  return vendor;
}

// @desc    Get bookings for authenticated vendor
// @route   GET /api/v1/vendor/bookings
// @access  Private (Vendor)
exports.getVendorBookings = async (req, res) => {
  try {
    const vendor = await resolveVendor(req.user.id || req.user._id);

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const where = { vendorId: vendor.id };
    if (req.query.status) where.status = req.query.status;
    if (req.query.service) where.serviceId = String(req.query.service);

    const [bookings, total] = await Promise.all([
      prisma.booking.findMany({
        where,
        include: {
          user: { select: { id: true, name: true, email: true, phone: true } },
          service: { select: { id: true, title: true, price: true, currency: true } }
        },
        orderBy: [{ date: 'asc' }, { createdAt: 'desc' }],
        skip,
        take: limit
      }),
      prisma.booking.count({ where })
    ]);

    res.status(200).json({
      success: true,
      count: bookings.length,
      total,
      page,
      pages: Math.ceil(total / limit),
      data: bookings
    });
  } catch (err) {
    const statusCode = err.statusCode || 400;
    res.status(statusCode).json({ success: false, message: err.message });
  }
};

// @desc    Get single booking for authenticated vendor
// @route   GET /api/v1/vendor/bookings/:id
// @access  Private (Vendor)
exports.getVendorBookingById = async (req, res) => {
  try {
    const vendor = await resolveVendor(req.user.id || req.user._id);
    const booking = await prisma.booking.findFirst({
      where: {
        id: String(req.params.id),
        vendorId: vendor.id
      },
      include: {
        user: { select: { id: true, name: true, email: true, phone: true } },
        service: true,
        destination: true,
        statusHistory: { orderBy: { timestamp: 'desc' } }
      }
    });

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found or does not belong to vendor' });
    }

    res.status(200).json({
      success: true,
      data: booking
    });
  } catch (err) {
    const statusCode = err.statusCode || 400;
    res.status(statusCode).json({ success: false, message: err.message });
  }
};

// @desc    Confirm pending booking
// @route   PATCH /api/v1/vendor/bookings/:id/confirm
// @access  Private (Vendor)
exports.confirmVendorBooking = async (req, res) => {
  try {
    const vendor = await resolveVendor(req.user.id || req.user._id);
    const booking = await prisma.booking.findFirst({
      where: {
        id: String(req.params.id),
        vendorId: vendor.id
      }
    });

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found or not owned by vendor' });
    }

    if (booking.status !== 'pending') {
      return res.status(400).json({
        success: false,
        message: `Only pending bookings can be confirmed. Current status: '${booking.status}'`
      });
    }

    const updatedBooking = await transitionBookingStatus(booking, 'confirmed', req.user, {
      reason: req.body.reason || 'Reservation confirmed by vendor'
    });

    const io = req.app.get('io');
    if (io) {
      io.to(`user:${booking.userId}`).emit('booking:update', updatedBooking);
      io.to('admin').emit('booking:update', updatedBooking);
    }

    if (booking.userId) {
      createNotification({
        recipientId: booking.userId,
        type: 'booking_confirmed',
        title: 'Reservation Confirmed',
        message: `${vendor.businessName || 'Your tour operator'} confirmed booking #${booking.bookingReference}.`,
        relatedEntityType: 'Booking',
        relatedEntityId: booking.id,
        metadata: { bookingId: booking.id, bookingReference: booking.bookingReference },
        io
      }).catch(() => {});
    }

    res.status(200).json({
      success: true,
      message: 'Booking successfully confirmed',
      data: updatedBooking
    });
  } catch (err) {
    const statusCode = err.statusCode || 400;
    res.status(statusCode).json({ success: false, message: err.message });
  }
};

// @desc    Reject pending booking
// @route   PATCH /api/v1/vendor/bookings/:id/reject
// @access  Private (Vendor)
exports.rejectVendorBooking = async (req, res) => {
  try {
    const vendor = await resolveVendor(req.user.id || req.user._id);
    const booking = await prisma.booking.findFirst({
      where: {
        id: String(req.params.id),
        vendorId: vendor.id
      }
    });

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found or not owned by vendor' });
    }

    if (booking.status !== 'pending') {
      return res.status(400).json({
        success: false,
        message: `Only pending bookings can be rejected. Current status: '${booking.status}'`
      });
    }

    const rejectionReason = req.body.reason || 'Declined by vendor due to scheduling conflict';
    const updatedBooking = await transitionBookingStatus(booking, 'rejected', req.user, {
      reason: rejectionReason
    });

    const io = req.app.get('io');
    if (io) {
      io.to(`user:${booking.userId}`).emit('booking:update', updatedBooking);
      io.to('admin').emit('booking:update', updatedBooking);
    }

    if (booking.userId) {
      createNotification({
        recipientId: booking.userId,
        type: 'booking_rejected',
        title: 'Reservation Declined',
        message: `${vendor.businessName || 'The operator'} declined booking #${booking.bookingReference}: ${rejectionReason}`,
        relatedEntityType: 'Booking',
        relatedEntityId: booking.id,
        metadata: { bookingId: booking.id, bookingReference: booking.bookingReference, reason: rejectionReason },
        io
      }).catch(() => {});
    }

    res.status(200).json({
      success: true,
      message: 'Booking successfully rejected and held capacity released',
      data: updatedBooking
    });
  } catch (err) {
    const statusCode = err.statusCode || 400;
    res.status(statusCode).json({ success: false, message: err.message });
  }
};

// @desc    Get vendor booking statistics
// @route   GET /api/v1/vendor/bookings/statistics
// @access  Private (Vendor)
exports.getVendorBookingStatistics = async (req, res) => {
  try {
    const vendor = await resolveVendor(req.user.id || req.user._id);

    const groups = await prisma.booking.groupBy({
      by: ['status'],
      where: { vendorId: vendor.id },
      _count: { _all: true },
      _sum: { totalAmount: true, guests: true }
    });

    const formattedStats = {
      totalBookings: 0,
      pending: 0,
      confirmed: 0,
      completed: 0,
      cancelled: 0,
      rejected: 0,
      expired: 0,
      estimatedRevenue: 0,
      totalGuestsServed: 0
    };

    for (const item of groups) {
      const count = item._count?._all || 0;
      const rev = item._sum?.totalAmount || 0;
      const guests = item._sum?.guests || 0;

      formattedStats.totalBookings += count;
      formattedStats[item.status] = count;
      if (['confirmed', 'completed'].includes(item.status)) {
        formattedStats.estimatedRevenue += rev;
        formattedStats.totalGuestsServed += guests;
      }
    }

    res.status(200).json({
      success: true,
      data: formattedStats
    });
  } catch (err) {
    const statusCode = err.statusCode || 400;
    res.status(statusCode).json({ success: false, message: err.message });
  }
};

// @desc    Get refund requests for vendor's services
// @route   GET /api/v1/vendor/refund-requests
// @access  Private (Vendor)
exports.getVendorRefundRequests = async (req, res) => {
  try {
    const vendor = await resolveVendor(req.user.id || req.user._id);
    const requests = await prisma.refundRequest.findMany({
      where: { vendorId: vendor.id },
      include: {
        booking: { select: { id: true, bookingReference: true, totalAmount: true, status: true, date: true } },
        user: { select: { id: true, name: true, email: true } }
      },
      orderBy: { createdAt: 'desc' }
    });

    res.status(200).json({
      success: true,
      count: requests.length,
      data: requests
    });
  } catch (err) {
    const statusCode = err.statusCode || 400;
    res.status(statusCode).json({ success: false, message: err.message });
  }
};

/**
 * Parse and process inbound SMS / Telegram CONFIRM or DECLINE reply codes:
 *   "CONFIRM <BOOKING_REF>"
 *   "DECLINE <BOOKING_REF> [reason]"
 * Reuses transitionBookingStatus and createNotification.
 */
exports.handleVendorBookingReply = async (req, res) => {
  try {
    const { from, chatId, text, channel = 'sms' } = req.body || {};
    const rawText = String(text || '').trim();
    const match = rawText.match(/^(CONFIRM|DECLINE)\s+([A-Z0-9-]+)(?:\s+(.+))?$/i);

    if (!match) {
      return res.status(400).json({
        success: false,
        message: 'Invalid reply format. Expected: CONFIRM <BOOKING_REF> or DECLINE <BOOKING_REF> [reason]'
      });
    }

    const command = match[1].toUpperCase();
    const bookingRef = match[2].toUpperCase();
    const reasonText = (match[3] || '').trim();

    const sender = String(from || chatId || '').trim();
    if (!sender) {
      return res.status(400).json({ success: false, message: 'Sender phone or Telegram chatId is required' });
    }

    const vendor = await prisma.vendor.findFirst({
      where: channel === 'telegram'
        ? { telegramChatId: sender }
        : { OR: [{ smsNumber: sender }, { phone: sender }] },
      include: { user: true }
    });

    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor not found for sender' });
    }

    const booking = await prisma.booking.findFirst({
      where: {
        bookingReference: bookingRef,
        vendorId: vendor.id
      }
    });

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found for this vendor' });
    }

    if (booking.status !== 'pending') {
      return res.status(400).json({
        success: false,
        message: `Only pending bookings can be updated. Current status: '${booking.status}'`
      });
    }

    const targetStatus = command === 'CONFIRM' ? 'confirmed' : 'rejected';
    const reason =
      command === 'CONFIRM'
        ? `Confirmed via ${channel.toUpperCase()} reply`
        : reasonText || `Declined via ${channel.toUpperCase()} reply`;

    const actorUser = vendor.user || { id: vendor.userId, role: 'vendor' };
    const updatedBooking = await transitionBookingStatus(booking, targetStatus, actorUser, { reason });

    if (booking.userId) {
      await createNotification({
        recipientId: booking.userId,
        recipientRole: 'tourist',
        senderId: vendor.userId,
        type: command === 'CONFIRM' ? 'booking_confirmed' : 'booking_rejected',
        title: command === 'CONFIRM' ? 'Reservation Confirmed' : 'Reservation Declined',
        message:
          command === 'CONFIRM'
            ? `${vendor.businessName || 'Your operator'} confirmed booking #${booking.bookingReference}.`
            : `${vendor.businessName || 'The operator'} declined booking #${booking.bookingReference}: ${reason}`,
        relatedResource: { resourceType: 'Booking', resourceId: booking.id },
        priority: 'high'
      }).catch(() => {});
    }

    return res.status(200).json({
      success: true,
      command,
      bookingReference: booking.bookingReference,
      data: updatedBooking
    });
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, message: err.message });
  }
};
