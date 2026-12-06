const { prisma } = require('../config/database');
const logger = require('../utils/logger');

/**
 * Validate tourist booking eligibility for verified review submission
 */
async function validateBookingEligibility({ userId, serviceId, bookingId }) {
  if (!bookingId) {
    return { isVerified: false, booking: null };
  }

  const booking = await prisma.booking.findUnique({
    where: { id: String(bookingId) }
  });
  if (!booking) {
    const error = new Error('Specified booking reference not found');
    error.statusCode = 404;
    throw error;
  }

  if (!booking.userId || booking.userId.toString() !== userId.toString()) {
    const error = new Error('You can only submit reviews for your own bookings');
    error.statusCode = 403;
    throw error;
  }

  if (!booking.serviceId || booking.serviceId.toString() !== serviceId.toString()) {
    const error = new Error('Booking does not match the reviewed tourism service');
    error.statusCode = 400;
    throw error;
  }

  const eligibleStatuses = ['completed', 'confirmed'];
  if (!eligibleStatuses.includes(booking.status)) {
    const error = new Error(`Bookings in '${booking.status}' status are not yet eligible for review`);
    error.statusCode = 400;
    throw error;
  }

  const existingReview = await prisma.review.findFirst({
    where: { bookingId: booking.id }
  });
  if (existingReview) {
    const error = new Error('This booking has already been reviewed');
    error.statusCode = 400;
    throw error;
  }

  return { isVerified: true, booking };
}

/**
 * Recalculate average rating and review count for a tourism service
 */
async function recalculateServiceRating(serviceId) {
  try {
    const sid = String(serviceId);
    const agg = await prisma.review.aggregate({
      where: {
        serviceId: sid,
        status: 'approved'
      },
      _avg: { rating: true },
      _count: { _all: true }
    });

    const count = agg._count?._all || 0;
    if (count > 0 && agg._avg?.rating != null) {
      const avg = Math.round(agg._avg.rating * 10) / 10;
      await prisma.service.update({
        where: { id: sid },
        data: { rating: avg, reviewCount: count }
      });
      return { rating: avg, count };
    }

    await prisma.service.update({
      where: { id: sid },
      data: { rating: 0, reviewCount: 0 }
    });
    return { rating: 0, count: 0 };
  } catch (err) {
    logger.warn({ err: err.message, serviceId }, 'Failed to recalculate service rating');
    return null;
  }
}

/**
 * Create a new tourist review
 */
async function createReview({
  userId,
  serviceId,
  rating,
  title,
  comment,
  images = [],
  categories = {},
  bookingId = null
}) {
  const sid = String(serviceId);
  const uid = String(userId);

  const service = await prisma.service.findUnique({ where: { id: sid } });
  if (!service) {
    const error = new Error('Tourism service not found');
    error.statusCode = 404;
    throw error;
  }

  const existing = await prisma.review.findUnique({
    where: {
      userId_serviceId: { userId: uid, serviceId: sid }
    }
  });
  if (existing) {
    const error = new Error('You have already submitted a review for this service');
    error.statusCode = 400;
    throw error;
  }

  let isVerified = false;
  let verifiedBookingId = null;
  if (bookingId) {
    const validation = await validateBookingEligibility({ userId: uid, serviceId: sid, bookingId });
    isVerified = validation.isVerified;
    verifiedBookingId = validation.booking?.id || String(bookingId);
  }

  const review = await prisma.review.create({
    data: {
      userId: uid,
      serviceId: sid,
      vendorId: service.vendorId || null,
      bookingId: verifiedBookingId,
      rating: Number(rating),
      title: title || null,
      comment,
      images: Array.isArray(images) ? images : [],
      categories: {
        cleanliness: categories.cleanliness || 5,
        ecoFriendly: categories.ecoFriendly || 5,
        hospitality: categories.hospitality || 5,
        value: categories.value || 5
      },
      status: 'approved',
      isVerifiedBooking: isVerified
    }
  });

  await recalculateServiceRating(sid);
  return review;
}

/**
 * Report an inappropriate review
 */
async function reportReview({ reviewId, userId, reason, description }) {
  const review = await prisma.review.findUnique({ where: { id: String(reviewId) } });
  if (!review) {
    const error = new Error('Review not found');
    error.statusCode = 404;
    throw error;
  }

  const reports = Array.isArray(review.reports) ? [...review.reports] : [];
  const alreadyReported = reports.some(r => r.user && r.user.toString() === userId.toString());
  if (alreadyReported) {
    const error = new Error('You have already reported this review');
    error.statusCode = 400;
    throw error;
  }

  reports.push({
    user: String(userId),
    reason,
    description: description || null,
    reportedAt: new Date()
  });

  const reportedCount = (review.reportedCount || 0) + 1;
  const updateData = {
    reports,
    reportedCount
  };

  if (reportedCount >= 3) {
    updateData.flagged = true;
    updateData.flagReason = `Multiple user reports (${reportedCount})`;
    updateData.status = 'flagged';
  }

  return prisma.review.update({
    where: { id: review.id },
    data: updateData
  });
}

/**
 * Vendor response to a review on their service
 */
async function addVendorResponse({ reviewId, vendorUserId, response }) {
  const review = await prisma.review.findUnique({
    where: { id: String(reviewId) },
    include: { service: true }
  });
  if (!review) {
    const error = new Error('Review not found');
    error.statusCode = 404;
    throw error;
  }

  const vendor = await prisma.vendor.findUnique({
    where: { userId: String(vendorUserId) }
  });
  if (!vendor) {
    const error = new Error('Vendor profile not found');
    error.statusCode = 404;
    throw error;
  }

  const reviewVendorId = review.vendorId || null;
  const serviceVendorId = review.service?.vendorId || null;
  const currentVendorId = vendor.id;

  if (reviewVendorId !== currentVendorId && serviceVendorId !== currentVendorId) {
    const error = new Error('You can only respond to reviews on your own services');
    error.statusCode = 403;
    throw error;
  }

  const trimmed = response.trim();
  const now = new Date();

  return prisma.review.update({
    where: { id: review.id },
    data: {
      vendorResponse: {
        response: trimmed,
        respondedAt: now,
        respondedBy: String(vendorUserId)
      },
      vendorReply: trimmed,
      repliedAt: now
    }
  });
}

/**
 * Admin review moderation
 */
async function moderateReview({ reviewId, adminUser, action, reason }) {
  const review = await prisma.review.findUnique({ where: { id: String(reviewId) } });
  if (!review) {
    const error = new Error('Review not found');
    error.statusCode = 404;
    throw error;
  }

  const statusMap = {
    approve: 'approved',
    restore: 'approved',
    reject: 'rejected',
    hide: 'hidden',
    flag: 'flagged'
  };

  const newStatus = statusMap[action];
  if (!newStatus) {
    const error = new Error(`Invalid moderation action: '${action}'`);
    error.statusCode = 400;
    throw error;
  }

  const updateData = {
    status: newStatus,
    moderatedById: adminUser ? String(adminUser.id || adminUser._id) : null,
    moderationReason: reason || `Review ${action}d by administrator`,
    moderatedAt: new Date()
  };

  if (action === 'approve' || action === 'restore') {
    updateData.flagged = false;
    updateData.isApproved = true;
  } else if (action === 'reject' || action === 'hide') {
    updateData.isApproved = false;
  } else if (action === 'flag') {
    updateData.flagged = true;
  }

  const updated = await prisma.review.update({
    where: { id: review.id },
    data: updateData
  });
  await recalculateServiceRating(review.serviceId);

  return updated;
}

module.exports = {
  validateBookingEligibility,
  recalculateServiceRating,
  createReview,
  reportReview,
  addVendorResponse,
  moderateReview
};
