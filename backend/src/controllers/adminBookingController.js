const { prisma } = require('../config/database');
const { transitionBookingStatus } = require('../services/bookingStateMachine');
const { reviewRefundRequest } = require('../services/refundService');

// @desc    Get all platform bookings with extensive filtering
// @route   GET /api/v1/admin/bookings
// @access  Private (Admin, Super Admin)
exports.getAdminBookings = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const where = {};
    if (req.query.status) where.status = req.query.status;
    if (req.query.vendor) where.vendorId = String(req.query.vendor);
    if (req.query.service) where.serviceId = String(req.query.service);
    if (req.query.user) where.userId = String(req.query.user);
    if (req.query.reference) {
      where.bookingReference = { contains: req.query.reference, mode: 'insensitive' };
    }
    if (req.query.startDate || req.query.endDate) {
      where.date = {};
      if (req.query.startDate) where.date.gte = new Date(req.query.startDate);
      if (req.query.endDate) where.date.lte = new Date(req.query.endDate);
    }

    const [bookings, total] = await Promise.all([
      prisma.booking.findMany({
        where,
        include: {
          user: { select: { id: true, name: true, email: true, phone: true } },
          vendor: { select: { id: true, businessName: true, businessEmail: true } },
          service: { select: { id: true, title: true, price: true, currency: true } },
          destination: { select: { id: true, name: true } }
        },
        orderBy: { createdAt: 'desc' },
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
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Get single platform booking details
// @route   GET /api/v1/admin/bookings/:id
// @access  Private (Admin, Super Admin)
exports.getAdminBookingById = async (req, res) => {
  try {
    const booking = await prisma.booking.findUnique({
      where: { id: String(req.params.id) },
      include: {
        user: { select: { id: true, name: true, email: true, phone: true, role: true } },
        vendor: true,
        service: true,
        destination: true,
        statusHistory: { orderBy: { timestamp: 'desc' } }
      }
    });

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    res.status(200).json({
      success: true,
      data: booking
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Administrative cancellation of any booking
// @route   PATCH /api/v1/admin/bookings/:id/cancel
// @access  Private (Admin, Super Admin)
exports.cancelAdminBooking = async (req, res) => {
  try {
    const booking = await prisma.booking.findUnique({ where: { id: String(req.params.id) } });
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    const reason = req.body.reason || 'Administrative intervention cancellation';
    const updated = await transitionBookingStatus(booking, 'cancelled', req.user, { reason });

    const io = req.app.get('io');
    if (io) {
      io.to(`user:${booking.userId}`).emit('booking:update', updated);
      if (booking.vendorId) {
        io.to(`vendor:${booking.vendorId}`).emit('booking:cancelled', updated);
      }
      io.to('admin').emit('booking:cancelled', updated);
    }

    res.status(200).json({
      success: true,
      message: 'Booking cancelled by administrative override',
      data: updated
    });
  } catch (err) {
    const statusCode = err.statusCode || 400;
    res.status(statusCode).json({ success: false, message: err.message });
  }
};

// @desc    Update booking status by administrator
// @route   PATCH /api/v1/admin/bookings/:id/status
// @access  Private (Admin, Super Admin)
exports.updateAdminBookingStatus = async (req, res) => {
  try {
    const booking = await prisma.booking.findUnique({ where: { id: String(req.params.id) } });
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    const newStatus = req.body.status;
    const reason = req.body.reason || 'Administrative status transition';
    const updated = await transitionBookingStatus(booking, newStatus, req.user, { reason });

    const io = req.app.get('io');
    if (io) {
      io.to(`user:${booking.userId}`).emit('booking:update', updated);
      if (booking.vendorId) {
        io.to(`vendor:${booking.vendorId}`).emit('booking:update', updated);
      }
      io.to('admin').emit('booking:update', updated);
    }

    res.status(200).json({
      success: true,
      message: `Booking status updated to '${newStatus}'`,
      data: updated
    });
  } catch (err) {
    const statusCode = err.statusCode || 400;
    res.status(statusCode).json({ success: false, message: err.message });
  }
};

// @desc    Platform booking statistics and performance
// @route   GET /api/v1/admin/bookings/statistics
// @access  Private (Admin, Super Admin)
exports.getAdminBookingStatistics = async (req, res) => {
  try {
    const groups = await prisma.booking.groupBy({
      by: ['status'],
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
      grossBookingValue: 0,
      totalGuests: 0
    };

    for (const item of groups) {
      const count = item._count?._all || 0;
      const rev = item._sum?.totalAmount || 0;
      const guests = item._sum?.guests || 0;

      formattedStats.totalBookings += count;
      formattedStats[item.status] = count;
      if (['confirmed', 'completed'].includes(item.status)) {
        formattedStats.grossBookingValue += rev;
      }
      formattedStats.totalGuests += guests;
    }

    res.status(200).json({
      success: true,
      data: formattedStats
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Get all platform refund requests
// @route   GET /api/v1/admin/refund-requests
// @access  Private (Admin, Super Admin)
exports.getAdminRefundRequests = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const where = {};
    if (req.query.status) where.status = req.query.status;

    const [requests, total] = await Promise.all([
      prisma.refundRequest.findMany({
        where,
        include: {
          user: { select: { id: true, name: true, email: true, phone: true } },
          vendor: { select: { id: true, businessName: true, businessEmail: true } },
          booking: { select: { id: true, bookingReference: true, totalAmount: true, status: true } },
          reviewedBy: { select: { id: true, name: true, email: true } }
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      }),
      prisma.refundRequest.count({ where })
    ]);

    res.status(200).json({
      success: true,
      count: requests.length,
      total,
      page,
      pages: Math.ceil(total / limit),
      data: requests
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Approve refund request
// @route   PATCH /api/v1/admin/refund-requests/:id/approve
// @access  Private (Admin, Super Admin)
exports.approveRefundRequest = async (req, res) => {
  try {
    const request = await reviewRefundRequest(
      req.params.id,
      req.user,
      'approved',
      req.body.adminNote
    );

    res.status(200).json({
      success: true,
      message: 'Refund request approved. Ready for payment processing in Step 7.',
      data: request
    });
  } catch (err) {
    const statusCode = err.statusCode || 400;
    res.status(statusCode).json({ success: false, message: err.message });
  }
};

// @desc    Reject refund request
// @route   PATCH /api/v1/admin/refund-requests/:id/reject
// @access  Private (Admin, Super Admin)
exports.rejectRefundRequest = async (req, res) => {
  try {
    const request = await reviewRefundRequest(
      req.params.id,
      req.user,
      'rejected',
      req.body.adminNote,
      req.body.rejectionReason
    );

    res.status(200).json({
      success: true,
      message: 'Refund request rejected',
      data: request
    });
  } catch (err) {
    const statusCode = err.statusCode || 400;
    res.status(statusCode).json({ success: false, message: err.message });
  }
};
