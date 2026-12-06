const crypto = require('crypto');
const NodeCache = require('node-cache');
const { prisma } = require('../config/database');
const { calculatePricing } = require('../services/pricingService');
const { acquireCapacity, normalizeSlotKey, normalizeDate } = require('../services/capacityService');
const { validateDateAndSchedule } = require('../services/availabilityService');
const { transitionBookingStatus } = require('../services/bookingStateMachine');
const { initiateRefundRequest } = require('../services/refundService');

const bookingIdempotencyCache = new NodeCache({ stdTTL: 300, checkperiod: 600 });

// @desc    Get all bookings
// @route   GET /api/bookings or GET /api/v1/bookings
// @access  Private (Admin)
exports.getBookings = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const where = {};
    if (req.query.status) where.status = req.query.status;
    if (req.query.service) where.serviceId = String(req.query.service);
    if (req.query.vendor) where.vendorId = String(req.query.vendor);

    const [bookings, total] = await Promise.all([
      prisma.booking.findMany({
        where,
        include: {
          user: { select: { id: true, name: true, email: true, phone: true, role: true } },
          service: { select: { id: true, title: true, price: true, currency: true } },
          vendor: { select: { id: true, businessName: true, businessEmail: true } }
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

// @desc    Get user's bookings
// @route   GET /api/bookings/user or GET /api/v1/bookings/my
// @access  Private (Tourist)
exports.getUserBookings = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const where = { userId: String(req.user.id || req.user._id) };
    if (req.query.status) where.status = req.query.status;

    const [bookings, total] = await Promise.all([
      prisma.booking.findMany({
        where,
        include: {
          service: { select: { id: true, title: true, coverImage: true, price: true, currency: true, duration: true, location: true } },
          vendor: { select: { id: true, businessName: true } }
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

// @desc    Create new booking
// @route   POST /api/bookings or POST /api/v1/bookings
// @access  Private (Tourist)
exports.createBooking = async (req, res) => {
  const userId = String(req.user.id || req.user._id);
  const rawIdemp = req.body.idempotencyKey || req.headers['idempotency-key'];
  const idempotencyKey = typeof rawIdemp === 'string' && rawIdemp.trim() ? rawIdemp.trim() : null;

  try {
    const bookingDate = new Date(req.body.date);
    const guests = Number(req.body.guests || (Number(req.body.adults || 1) + Number(req.body.children || 0)));

    if (!req.body.service) {
      return res.status(400).json({ success: false, message: 'Service is required' });
    }

    if (!Number.isInteger(guests) || guests < 1) {
      return res.status(400).json({ success: false, message: 'Guests must be a positive whole number' });
    }

    if (Number.isNaN(bookingDate.getTime())) {
      return res.status(400).json({ success: false, message: 'Please provide a valid booking date' });
    }

    const service = await prisma.service.findUnique({
      where: { id: String(req.body.service) },
      include: { vendor: true }
    });
    if (!service) {
      return res.status(404).json({ success: false, message: 'Service not found' });
    }

    if (service.status !== 'published' || service.availability === false) {
      return res.status(400).json({
        success: false,
        message: 'This tourism service is currently not available for new reservations'
      });
    }

    if (service.vendor) {
      const vendorStatus = service.vendor.verificationStatus || service.vendor.status;
      if (vendorStatus !== 'approved') {
        return res.status(400).json({
          success: false,
          message: 'The provider for this service is not currently verified or approved'
        });
      }
    }

    const timeSlotKey = normalizeSlotKey(req.body.timeSlot);
    const scheduleValidation = validateDateAndSchedule(service, bookingDate, timeSlotKey);
    if (!scheduleValidation.valid) {
      return res.status(400).json({ success: false, message: scheduleValidation.reason });
    }

    const minCap = Number(service.minBookingCapacity || 1);
    const maxCap = Number(service.maxBookingCapacity || service.dailyCapacity || 20);
    if (guests < minCap) {
      return res.status(400).json({
        success: false,
        message: `Booking must specify at least ${minCap} participant(s)`
      });
    }
    if (guests > maxCap) {
      return res.status(400).json({
        success: false,
        message: `Booking exceeds maximum capacity limit of ${maxCap} participants`
      });
    }

    const pricing = calculatePricing(service, {
      adults: req.body.adults != null ? req.body.adults : guests,
      children: req.body.children != null ? req.body.children : 0,
      guests,
      selectedOptions: req.body.selectedOptions
    });

    const confirmationType = service.confirmationType || 'instant';
    const normalizedDate = normalizeDate(bookingDate);
    const dayStart = new Date(normalizedDate);
    const dayEnd = new Date(normalizedDate);
    dayEnd.setDate(dayEnd.getDate() + 1);

    const existingGuestsAgg = await prisma.booking.aggregate({
      where: {
        serviceId: service.id,
        date: { gte: dayStart, lt: dayEnd },
        status: { in: ['pending', 'confirmed'] }
      },
      _sum: { guests: true }
    });
    const bookedGuests = existingGuestsAgg._sum?.guests || 0;
    const capacityLimit = Number(service.dailyCapacity || 20);
    if (bookedGuests + guests > capacityLimit) {
      return res.status(409).json({
        success: false,
        message: 'Selected date is fully booked for this service'
      });
    }

    if (idempotencyKey) {
      const cachedBooking = bookingIdempotencyCache.get(`${userId}:${idempotencyKey}`);
      if (cachedBooking) {
        return res.status(200).json({
          success: true,
          data: cachedBooking,
          idempotentReplay: true
        });
      }
      const dbExisting = await prisma.booking.findUnique({ where: { idempotencyKey } });
      if (dbExisting) {
        return res.status(200).json({
          success: true,
          data: dbExisting,
          idempotentReplay: true
        });
      }
    }

    const asHold = confirmationType === 'vendor_confirmation';
    try {
      await acquireCapacity(service, normalizedDate, timeSlotKey, guests, { asHold });
    } catch (capErr) {
      if (capErr.statusCode === 409 || capErr.code === 'CAPACITY_CONFLICT') {
        return res.status(409).json({
          success: false,
          message: capErr.message
        });
      }
      throw capErr;
    }

    const status = confirmationType === 'instant' ? 'confirmed' : 'pending';
    const holdExpiresAt = confirmationType === 'instant' ? null : new Date(Date.now() + 15 * 60 * 1000);
    const year = new Date().getFullYear();
    const bookingReference = `LTTMS-BK-${year}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const booking = await prisma.booking.create({
      data: {
        bookingReference,
        userId,
        vendorId: service.vendorId,
        serviceId: service.id,
        destinationId: service.destinationId || null,
        date: normalizedDate,
        startTime: req.body.startTime || null,
        endTime: req.body.endTime || null,
        timezone: req.body.timezone || 'Africa/Addis_Ababa',
        timeSlot: timeSlotKey,
        adults: pricing.adults,
        children: pricing.children,
        guests,
        selectedOptions: Array.isArray(req.body.selectedOptions) ? req.body.selectedOptions : [],
        specialRequests: req.body.specialRequests || null,
        contactInformation: req.body.contactInformation || {},
        pricingSnapshot: pricing.pricingSnapshot,
        priceSnapshot: pricing.priceSnapshot,
        totalAmount: pricing.totalAmount,
        currency: pricing.currency,
        serviceTitleSnapshot: service.title,
        confirmationType,
        status,
        paymentStatus: 'unpaid',
        paymentMethod: req.body.paymentMethod || 'chapa',
        holdExpiresAt,
        cancellationPolicySnapshot: service.cancellationPolicy || null,
        idempotencyKey
      }
    });

    if (asHold) {
      await prisma.reservationHold.create({
        data: {
          holdReference: `HLD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
          bookingId: booking.id,
          serviceId: service.id,
          serviceDate: normalizedDate,
          timeSlot: timeSlotKey,
          reservedCapacity: guests,
          status: 'active',
          expiresAt: holdExpiresAt
        }
      });
    }

    await prisma.bookingStatusHistory.create({
      data: {
        bookingId: booking.id,
        previousStatus: 'none',
        newStatus: booking.status,
        actorId: userId,
        actorRole: 'tourist',
        reason: 'Initial reservation creation',
        metadata: { confirmationType, guests }
      }
    });

    if (idempotencyKey) {
      bookingIdempotencyCache.set(`${userId}:${idempotencyKey}`, booking);
    }

    const io = req.app.get('io');
    if (io) {
      io.to(`user:${userId}`).emit('booking:update', booking);
      if (service.vendorId) {
        io.to(`vendor:${service.vendorId}`).emit('booking:new', booking);
      }
      io.to('admin').emit('booking:new', booking);
    }

    res.status(201).json({
      success: true,
      message: booking.status === 'confirmed'
        ? 'Booking confirmed successfully'
        : 'Reservation placed and awaiting vendor approval',
      nextAction: booking.status === 'confirmed' ? 'proceed_to_payment' : 'awaiting_vendor_confirmation',
      data: booking
    });
  } catch (err) {
    if ((err.code === 'P2002' || err.code === 11000 || err.name === 'MongoServerError') && idempotencyKey) {
      try {
        const existingBooking = await prisma.booking.findUnique({ where: { idempotencyKey } });
        if (existingBooking) {
          return res.status(200).json({
            success: true,
            data: existingBooking,
            idempotentReplay: true
          });
        }
      } catch {
        // Fallback
      }
    }
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Get single booking by ID
// @route   GET /api/v1/bookings/my/:id
// @access  Private (Tourist owner)
exports.getMyBookingById = async (req, res) => {
  try {
    const booking = await prisma.booking.findFirst({
      where: {
        id: String(req.params.id),
        userId: String(req.user.id || req.user._id)
      },
      include: {
        service: true,
        vendor: { select: { id: true, businessName: true, businessEmail: true, phone: true } },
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

// @desc    Get booking by reference
// @route   GET /api/v1/bookings/reference/:reference
// @access  Private (Authorized tourist owner, vendor, or admin)
exports.getBookingByReference = async (req, res) => {
  try {
    const booking = await prisma.booking.findUnique({
      where: { bookingReference: String(req.params.reference).toUpperCase() },
      include: {
        service: true,
        vendor: true,
        destination: true
      }
    });

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking reference not found' });
    }

    const userId = String(req.user.id || req.user._id);
    const isOwner = booking.userId.toString() === userId;
    const isAdmin = ['admin', 'super_admin', 'support'].includes(req.user.role);
    let isVendorOwner = false;

    if (req.user.role === 'vendor') {
      const vendor = await prisma.vendor.findUnique({ where: { userId } });
      if (vendor && booking.vendorId === vendor.id) {
        isVendorOwner = true;
      }
    }

    if (!isOwner && !isAdmin && !isVendorOwner) {
      return res.status(403).json({ success: false, message: 'Not authorized to view this booking' });
    }

    res.status(200).json({
      success: true,
      data: booking
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Cancel booking
// @route   POST /api/v1/bookings/:id/cancel
// @access  Private (Tourist owner or Admin)
exports.cancelBooking = async (req, res) => {
  try {
    const booking = await prisma.booking.findUnique({ where: { id: String(req.params.id) } });
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    const userId = String(req.user.id || req.user._id);
    const isOwner = booking.userId.toString() === userId;
    const isAdmin = ['admin', 'super_admin'].includes(req.user.role);

    if (!isOwner && !isAdmin) {
      return res.status(403).json({ success: false, message: 'Not authorized to cancel this booking' });
    }

    const reason = req.body.reason || 'Cancelled by tourist';
    const updatedBooking = await transitionBookingStatus(booking, 'cancelled', req.user, { reason });

    const io = req.app.get('io');
    if (io) {
      io.to(`user:${booking.userId}`).emit('booking:update', updatedBooking);
      if (booking.vendorId) {
        io.to(`vendor:${booking.vendorId}`).emit('booking:cancelled', updatedBooking);
      }
      io.to('admin').emit('booking:cancelled', updatedBooking);
    }

    res.status(200).json({
      success: true,
      message: 'Booking successfully cancelled and capacity released',
      data: updatedBooking
    });
  } catch (err) {
    const statusCode = err.statusCode || 400;
    res.status(statusCode).json({ success: false, message: err.message });
  }
};

// @desc    Get booking status transition history
// @route   GET /api/v1/bookings/:id/history
// @access  Private (Owner tourist, vendor, admin)
exports.getBookingHistory = async (req, res) => {
  try {
    const booking = await prisma.booking.findUnique({ where: { id: String(req.params.id) } });
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    const userId = String(req.user.id || req.user._id);
    const isOwner = booking.userId.toString() === userId;
    const isAdmin = ['admin', 'super_admin', 'support'].includes(req.user.role);
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ success: false, message: 'Not authorized to access history' });
    }

    const history = await prisma.bookingStatusHistory.findMany({
      where: { bookingId: booking.id },
      include: { actor: { select: { id: true, name: true, email: true, role: true } } },
      orderBy: { timestamp: 'desc' }
    });

    res.status(200).json({
      success: true,
      count: history.length,
      data: history
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Initiate refund request
// @route   POST /api/v1/bookings/:id/refund-requests
// @access  Private (Tourist owner)
exports.createBookingRefundRequest = async (req, res) => {
  try {
    const refundRequest = await initiateRefundRequest({
      bookingId: req.params.id,
      userId: req.user.id || req.user._id,
      amount: req.body.amount,
      reason: req.body.reason,
      description: req.body.description
    });

    res.status(201).json({
      success: true,
      message: 'Refund request submitted for administrative review',
      data: refundRequest
    });
  } catch (err) {
    const statusCode = err.statusCode || 400;
    res.status(statusCode).json({ success: false, message: err.message });
  }
};

// @desc    Get tourist's refund requests
// @route   GET /api/v1/refund-requests/my
// @access  Private (Tourist)
exports.getMyRefundRequests = async (req, res) => {
  try {
    const requests = await prisma.refundRequest.findMany({
      where: { userId: String(req.user.id || req.user._id) },
      include: {
        booking: { select: { id: true, bookingReference: true, totalAmount: true, status: true } }
      },
      orderBy: { createdAt: 'desc' }
    });

    res.status(200).json({
      success: true,
      count: requests.length,
      data: requests
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Update booking status (backward-compatible)
// @route   PUT /api/bookings/:id
// @access  Private (Vendor/Admin)
exports.updateBooking = async (req, res) => {
  try {
    const allowedUpdates = ['status', 'paymentStatus', 'transactionId', 'adminNote'];
    const updateKeys = Object.keys(req.body);

    if (updateKeys.some((key) => !allowedUpdates.includes(key))) {
      return res.status(400).json({
        success: false,
        message: `Only these fields can be updated: ${allowedUpdates.join(', ')}`
      });
    }

    let booking = await prisma.booking.findUnique({
      where: { id: String(req.params.id) },
      include: { service: { select: { id: true, vendorId: true } } }
    });

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    const userId = String(req.user.id || req.user._id);
    if (req.user.role === 'vendor') {
      const vendor = await prisma.vendor.findUnique({ where: { userId } });
      const bookingVendorId = booking.service?.vendorId || booking.vendorId;
      if (!vendor || !bookingVendorId || vendor.id !== bookingVendorId) {
        return res.status(403).json({ success: false, message: 'Not authorized to update this booking' });
      }
    }

    if (req.body.status && req.body.status !== booking.status) {
      booking = await transitionBookingStatus(booking, req.body.status, req.user, {
        reason: req.body.reason || 'Status update via booking management API'
      });
    }

    const patchData = {};
    if (req.body.paymentStatus !== undefined) patchData.paymentStatus = req.body.paymentStatus;
    if (req.body.transactionId !== undefined) patchData.transactionId = req.body.transactionId;
    if (req.body.adminNote !== undefined) patchData.adminNote = req.body.adminNote;

    if (Object.keys(patchData).length > 0) {
      booking = await prisma.booking.update({
        where: { id: booking.id },
        data: patchData
      });
    }

    const io = req.app.get('io');
    if (io) {
      io.to(`user:${booking.userId}`).emit('booking:update', booking);
      io.to('admin').emit('booking:update', booking);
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
