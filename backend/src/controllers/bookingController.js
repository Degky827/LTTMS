const crypto = require('crypto');
const NodeCache = require('node-cache');
const { prisma } = require('../config/database');
const { calculatePricing } = require('../services/pricingService');
const { acquireCapacity, normalizeSlotKey, normalizeDate } = require('../services/capacityService');
const { validateDateAndSchedule } = require('../services/availabilityService');
const { transitionBookingStatus } = require('../services/bookingStateMachine');
const { initiateRefundRequest } = require('../services/refundService');
const sendEmail = require('../utils/email');

const bookingIdempotencyCache = new NodeCache({ stdTTL: 300, checkperiod: 600 });

async function createReservationCore({
  body,
  userId = null,
  isGuest = false,
  guestName = null,
  guestEmail = null,
  guestPhone = null,
  consentAcceptedAt = null,
  idempotencyKey = null,
  io = null
}) {
  const bookingDate = new Date(body.date);
  const guests = Number(body.guests || (Number(body.adults || 1) + Number(body.children || 0)));

  if (!body.service) {
    const err = new Error('Service is required');
    err.statusCode = 400;
    throw err;
  }

  if (!Number.isInteger(guests) || guests < 1) {
    const err = new Error('Guests must be a positive whole number');
    err.statusCode = 400;
    throw err;
  }

  if (Number.isNaN(bookingDate.getTime())) {
    const err = new Error('Please provide a valid booking date');
    err.statusCode = 400;
    throw err;
  }

  const service = await prisma.service.findUnique({
    where: { id: String(body.service) },
    include: { vendor: true }
  });
  if (!service) {
    const err = new Error('Service not found');
    err.statusCode = 404;
    throw err;
  }

  if (service.status !== 'published' || service.availability === false) {
    const err = new Error('This tourism service is currently not available for new reservations');
    err.statusCode = 400;
    throw err;
  }

  if (service.vendor) {
    const vendorStatus = service.vendor.verificationStatus || service.vendor.status;
    if (vendorStatus !== 'approved') {
      const err = new Error('The provider for this service is not currently verified or approved');
      err.statusCode = 400;
      throw err;
    }
  }

  const timeSlotKey = normalizeSlotKey(body.timeSlot);
  const scheduleValidation = validateDateAndSchedule(service, bookingDate, timeSlotKey);
  if (!scheduleValidation.valid) {
    const err = new Error(scheduleValidation.reason);
    err.statusCode = 400;
    throw err;
  }

  const minCap = Number(service.minBookingCapacity || 1);
  const maxCap = Number(service.maxBookingCapacity || service.dailyCapacity || 20);
  if (guests < minCap) {
    const err = new Error(`Booking must specify at least ${minCap} participant(s)`);
    err.statusCode = 400;
    throw err;
  }
  if (guests > maxCap) {
    const err = new Error(`Booking exceeds maximum capacity limit of ${maxCap} participants`);
    err.statusCode = 400;
    throw err;
  }

  const pricing = calculatePricing(service, {
    adults: body.adults != null ? body.adults : guests,
    children: body.children != null ? body.children : 0,
    guests,
    selectedOptions: body.selectedOptions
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
    const err = new Error('Selected date is fully booked for this service');
    err.statusCode = 409;
    throw err;
  }

  const cacheScope = userId || guestEmail || guestPhone || 'guest';
  if (idempotencyKey) {
    const cachedBooking = bookingIdempotencyCache.get(`${cacheScope}:${idempotencyKey}`);
    if (cachedBooking) {
      return { booking: cachedBooking, idempotentReplay: true };
    }
    const dbExisting = await prisma.booking.findUnique({ where: { idempotencyKey } });
    if (dbExisting) {
      return { booking: dbExisting, idempotentReplay: true };
    }
  }

  const asHold = isGuest || confirmationType === 'vendor_confirmation';
  await acquireCapacity(service, normalizedDate, timeSlotKey, guests, { asHold });

  const status = confirmationType === 'instant' ? 'confirmed' : 'pending';
  const holdExpiresAt = (isGuest || confirmationType !== 'instant')
    ? new Date(Date.now() + 15 * 60 * 1000)
    : null;
  const year = new Date().getFullYear();
  const bookingReference = `LTTMS-BK-${year}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const guestAccessToken = isGuest ? crypto.randomBytes(24).toString('hex') : null;

  const booking = await prisma.booking.create({
    data: {
      bookingReference,
      userId,
      isGuest,
      guestName,
      guestEmail,
      guestPhone,
      guestAccessToken,
      consentAcceptedAt,
      vendorId: service.vendorId,
      serviceId: service.id,
      destinationId: service.destinationId || null,
      date: normalizedDate,
      startTime: body.startTime || null,
      endTime: body.endTime || null,
      timezone: body.timezone || 'Africa/Addis_Ababa',
      timeSlot: timeSlotKey,
      adults: pricing.adults,
      children: pricing.children,
      guests,
      selectedOptions: Array.isArray(body.selectedOptions) ? body.selectedOptions : [],
      specialRequests: body.specialRequests || null,
      contactInformation: body.contactInformation || (isGuest ? { fullName: guestName, email: guestEmail, phone: guestPhone } : {}),
      pricingSnapshot: pricing.pricingSnapshot,
      priceSnapshot: pricing.priceSnapshot,
      totalAmount: pricing.totalAmount,
      currency: pricing.currency,
      serviceTitleSnapshot: service.title,
      confirmationType,
      status,
      paymentStatus: 'unpaid',
      paymentMethod: body.paymentMethod || 'chapa',
      holdExpiresAt,
      cancellationPolicySnapshot: service.cancellationPolicy || null,
      idempotencyKey
    },
    include: {
      service: { select: { id: true, title: true, slug: true, coverImage: true, price: true, currency: true, cancellationPolicy: true } },
      vendor: { select: { id: true, businessName: true, verificationStatus: true, status: true } }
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
      actorRole: isGuest ? 'guest' : 'tourist',
      reason: isGuest ? 'Initial guest reservation creation (15m hold)' : 'Initial reservation creation',
      metadata: { confirmationType, guests, isGuest }
    }
  });

  if (idempotencyKey) {
    bookingIdempotencyCache.set(`${cacheScope}:${idempotencyKey}`, booking);
  }

  if (io) {
    if (userId) io.to(`user:${userId}`).emit('booking:update', booking);
    if (service.vendorId) io.to(`vendor:${service.vendorId}`).emit('booking:new', booking);
    io.to('admin').emit('booking:new', booking);
  }

  return { booking, service, idempotentReplay: false };
}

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
    const result = await createReservationCore({
      body: req.body,
      userId,
      isGuest: false,
      idempotencyKey,
      io: req.app.get('io')
    });

    if (result.idempotentReplay) {
      return res.status(200).json({
        success: true,
        data: result.booking,
        idempotentReplay: true
      });
    }

    const { booking } = result;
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
    const statusCode = err.statusCode || (err.code === 'CAPACITY_CONFLICT' ? 409 : 400);
    res.status(statusCode).json({ success: false, message: err.message });
  }
};

// @desc    Create new guest booking (no login required, 15m slot hold)
// @route   POST /api/v1/bookings/guest
// @access  Public (rate-limited)
exports.createGuestBooking = async (req, res) => {
  const rawIdemp = req.body.idempotencyKey || req.headers['idempotency-key'];
  const idempotencyKey = typeof rawIdemp === 'string' && rawIdemp.trim() ? rawIdemp.trim() : null;

  try {
    const guestName = String(req.body.guestName || '').trim();
    const guestEmail = req.body.guestEmail ? String(req.body.guestEmail).trim().toLowerCase() : null;
    const guestPhone = req.body.guestPhone ? String(req.body.guestPhone).trim() : null;

    const result = await createReservationCore({
      body: req.body,
      userId: null,
      isGuest: true,
      guestName,
      guestEmail,
      guestPhone,
      consentAcceptedAt: new Date(),
      idempotencyKey,
      io: req.app.get('io')
    });

    const { booking, service, idempotentReplay } = result;
    const frontendOrigin = (process.env.FRONTEND_ORIGIN?.split(',')[0] || 'http://localhost:3000').trim().replace(/\/+$/, '');
    const lookupUrl = `${frontendOrigin}/booking/lookup?ref=${encodeURIComponent(booking.bookingReference)}&token=${encodeURIComponent(booking.guestAccessToken || '')}`;

    if (!idempotentReplay && guestEmail) {
      sendEmail({
        to: guestEmail,
        subject: `Booking Reference ${booking.bookingReference} - Lake Tana`,
        template: 'booking-confirmation',
        context: {
          name: guestName,
          service: service?.title || booking.serviceTitleSnapshot || 'Lake Tana Experience',
          date: booking.date,
          guests: booking.guests,
          totalAmount: booking.totalAmount,
          bookingId: `${booking.bookingReference} (${lookupUrl})`
        }
      }).catch(() => {});
    }

    res.status(idempotentReplay ? 200 : 201).json({
      success: true,
      idempotentReplay: Boolean(idempotentReplay),
      message: 'Guest reservation created with a 15-minute slot hold.',
      nextAction: 'proceed_to_payment',
      guestAccessToken: booking.guestAccessToken,
      lookupUrl,
      data: booking
    });
  } catch (err) {
    const statusCode = err.statusCode || (err.code === 'CAPACITY_CONFLICT' ? 409 : 400);
    res.status(statusCode).json({ success: false, message: err.message });
  }
};

// @desc    Lookup a single guest booking by token or reference+contact
// @route   GET /api/v1/bookings/guest/lookup
// @access  Public (token or reference+contact verified)
exports.lookupGuestBooking = async (req, res) => {
  try {
    const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    const reference = typeof req.query.reference === 'string'
      ? req.query.reference.trim().toUpperCase()
      : (typeof req.query.ref === 'string' ? req.query.ref.trim().toUpperCase() : '');
    const contact = typeof req.query.contact === 'string' ? req.query.contact.trim() : '';

    if (!token && (!reference || !contact)) {
      return res.status(400).json({
        success: false,
        message: 'Provide a booking token, or both booking reference and your email/phone.'
      });
    }

    const include = {
      service: { select: { id: true, title: true, slug: true, coverImage: true, price: true, currency: true, duration: true, location: true, cancellationPolicy: true } },
      vendor: { select: { id: true, businessName: true, verificationStatus: true, status: true } }
    };

    let booking = null;
    if (token) {
      booking = await prisma.booking.findUnique({
        where: { guestAccessToken: token },
        include
      });
      if (booking && reference && booking.bookingReference !== reference) {
        booking = null;
      }
    } else {
      const candidate = await prisma.booking.findUnique({
        where: { bookingReference: reference },
        include
      });
      if (candidate && candidate.isGuest) {
        const contactLower = contact.toLowerCase();
        const emailMatch = candidate.guestEmail && candidate.guestEmail.toLowerCase() === contactLower;
        const phoneMatch = candidate.guestPhone && candidate.guestPhone.replace(/\s+/g, '') === contact.replace(/\s+/g, '');
        if (emailMatch || phoneMatch) {
          booking = candidate;
        }
      }
    }

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'No matching guest booking was found.'
      });
    }

    const { guestAccessToken, ...safeBooking } = booking;
    res.status(200).json({
      success: true,
      data: safeBooking,
      guestAccessToken: token ? guestAccessToken : undefined
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Cancel a single guest booking
// @route   POST /api/v1/bookings/guest/:id/cancel
// @access  Public (token or reference+contact verified)
exports.cancelGuestBooking = async (req, res) => {
  try {
    const booking = await prisma.booking.findUnique({ where: { id: String(req.params.id) } });
    if (!booking || !booking.isGuest) {
      return res.status(404).json({ success: false, message: 'Guest booking not found' });
    }

    const { token, reference, contact, reason } = req.body;
    let authorized = false;

    if (token && booking.guestAccessToken && token === booking.guestAccessToken) {
      authorized = true;
    } else if (reference && contact && booking.bookingReference === String(reference).trim().toUpperCase()) {
      const contactLower = String(contact).trim().toLowerCase();
      const emailMatch = booking.guestEmail && booking.guestEmail.toLowerCase() === contactLower;
      const phoneMatch = booking.guestPhone && booking.guestPhone.replace(/\s+/g, '') === String(contact).replace(/\s+/g, '');
      authorized = Boolean(emailMatch || phoneMatch);
    }

    if (!authorized) {
      return res.status(403).json({ success: false, message: 'Not authorized to cancel this guest booking' });
    }

    const updatedBooking = await transitionBookingStatus(
      booking,
      'cancelled',
      null,
      { actorRole: 'guest', reason: reason || 'Cancelled by guest' }
    );

    const io = req.app.get('io');
    if (io) {
      if (booking.vendorId) io.to(`vendor:${booking.vendorId}`).emit('booking:cancelled', updatedBooking);
      io.to('admin').emit('booking:cancelled', updatedBooking);
    }

    const { guestAccessToken: _omit, ...safeUpdated } = updatedBooking;
    res.status(200).json({
      success: true,
      message: 'Guest booking cancelled and capacity released',
      data: safeUpdated
    });
  } catch (err) {
    const statusCode = err.statusCode || 400;
    res.status(statusCode).json({ success: false, message: err.message });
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
    const isOwner = Boolean(booking.userId && booking.userId.toString() === userId);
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
    const isOwner = Boolean(booking.userId && booking.userId.toString() === userId);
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
    const isOwner = Boolean(booking.userId && booking.userId.toString() === userId);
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
