const { prisma } = require('../config/database');
const reviewService = require('../services/reviewService');

// @desc    Get all approved reviews for a service
// @route   GET /api/v1/reviews/service/:serviceId
// @access  Public
exports.getReviews = async (req, res, next) => {
  try {
    const serviceId = String(req.params.serviceId);
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const skip = (page - 1) * limit;

    const where = {
      serviceId,
      status: 'approved'
    };

    const [reviews, total, ratingGroups] = await Promise.all([
      prisma.review.findMany({
        where,
        include: {
          user: { select: { id: true, name: true, avatar: true } }
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      }),
      prisma.review.count({ where }),
      prisma.review.groupBy({
        by: ['rating'],
        where,
        _count: { _all: true }
      })
    ]);

    const ratingStats = ratingGroups.map(g => ({
      _id: g.rating,
      count: g._count?._all || 0
    }));

    res.status(200).json({
      success: true,
      count: reviews.length,
      total,
      page,
      pages: Math.ceil(total / limit),
      ratingStats,
      data: reviews
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Get single review by ID
// @route   GET /api/v1/reviews/:reviewId
// @access  Public
exports.getReviewById = async (req, res, next) => {
  try {
    const review = await prisma.review.findUnique({
      where: { id: String(req.params.reviewId || req.params.id) },
      include: {
        user: { select: { id: true, name: true, avatar: true } },
        service: { select: { id: true, title: true, price: true, currency: true } },
        vendor: { select: { id: true, businessName: true } }
      }
    });

    if (!review) {
      return res.status(404).json({ success: false, message: 'Review not found' });
    }

    res.status(200).json({ success: true, data: review });
  } catch (err) {
    next(err);
  }
};

// @desc    Get authenticated tourist's reviews
// @route   GET /api/v1/reviews/my-reviews
// @access  Private (Tourist)
exports.getMyReviews = async (req, res, next) => {
  try {
    const reviews = await prisma.review.findMany({
      where: { userId: String(req.user.id || req.user._id) },
      include: {
        service: { select: { id: true, title: true, category: true } },
        booking: { select: { id: true, bookingReference: true, date: true } }
      },
      orderBy: { createdAt: 'desc' }
    });

    res.status(200).json({
      success: true,
      count: reviews.length,
      data: reviews
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Add review for a service
// @route   POST /api/v1/reviews
// @access  Private (Tourist)
exports.addReview = async (req, res, next) => {
  try {
    const { service, serviceId, rating, title, comment, images, categories, booking, bookingId } = req.body;
    const targetServiceId = service || serviceId || req.params.serviceId;
    const targetBookingId = booking || bookingId;

    const review = await reviewService.createReview({
      userId: req.user.id || req.user._id,
      serviceId: targetServiceId,
      rating,
      title,
      comment,
      images,
      categories,
      bookingId: targetBookingId
    });

    res.status(201).json({
      success: true,
      message: 'Review submitted successfully',
      data: review
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Update review
// @route   PATCH /api/v1/reviews/:reviewId
// @access  Private (Owner)
exports.updateReview = async (req, res, next) => {
  try {
    const id = String(req.params.reviewId || req.params.id);
    const existing = await prisma.review.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Review not found' });
    }

    const userId = String(req.user.id || req.user._id);
    if (existing.userId.toString() !== userId && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Not authorized to update this review' });
    }

    const { rating, title, comment, images, categories } = req.body;
    const updateData = {};
    if (rating !== undefined) updateData.rating = Number(rating);
    if (title !== undefined) updateData.title = title;
    if (comment !== undefined) updateData.comment = comment;
    if (images !== undefined) updateData.images = images;
    if (categories !== undefined) {
      updateData.categories = {
        ...(typeof existing.categories === 'object' && existing.categories ? existing.categories : {}),
        ...categories
      };
    }

    const review = await prisma.review.update({
      where: { id },
      data: updateData
    });
    await reviewService.recalculateServiceRating(review.serviceId);

    res.status(200).json({ success: true, data: review });
  } catch (err) {
    next(err);
  }
};

// @desc    Report an inappropriate review
// @route   POST /api/v1/reviews/:reviewId/report
// @access  Private (Authenticated)
exports.reportReview = async (req, res, next) => {
  try {
    const { reason, description } = req.body;
    const review = await reviewService.reportReview({
      reviewId: req.params.reviewId || req.params.id,
      userId: req.user.id || req.user._id,
      reason,
      description
    });

    res.status(200).json({
      success: true,
      message: 'Review reported for moderation review',
      data: { reviewId: review.id, reportedCount: review.reportedCount }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Vendor responds to a review
// @route   POST /api/v1/vendor/reviews/:reviewId/respond
// @access  Private (Vendor)
exports.vendorRespond = async (req, res, next) => {
  try {
    const { response } = req.body;
    const review = await reviewService.addVendorResponse({
      reviewId: req.params.reviewId || req.params.id,
      vendorUserId: req.user.id || req.user._id,
      response
    });

    res.status(200).json({
      success: true,
      message: 'Vendor response submitted successfully',
      data: review
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Admin: get all reviews with moderation filters
// @route   GET /api/v1/admin/reviews
// @access  Private (Admin)
exports.adminGetReviews = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const where = {};
    if (req.query.status) where.status = req.query.status;
    if (req.query.flagged === 'true') where.flagged = true;
    if (req.query.service) where.serviceId = String(req.query.service);
    if (req.query.vendor) where.vendorId = String(req.query.vendor);

    const [reviews, total] = await Promise.all([
      prisma.review.findMany({
        where,
        include: {
          user: { select: { id: true, name: true, email: true } },
          service: { select: { id: true, title: true } },
          vendor: { select: { id: true, businessName: true } }
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      }),
      prisma.review.count({ where })
    ]);

    res.status(200).json({
      success: true,
      count: reviews.length,
      total,
      page,
      pages: Math.ceil(total / limit),
      data: reviews
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Admin: moderate review (approve, reject, hide, restore, flag)
// @route   PATCH /api/v1/admin/reviews/:reviewId/moderate
// @access  Private (Admin)
exports.adminModerateReview = async (req, res, next) => {
  try {
    const { action, reason } = req.body;
    const review = await reviewService.moderateReview({
      reviewId: req.params.reviewId || req.params.id,
      adminUser: req.user,
      action,
      reason
    });

    res.status(200).json({
      success: true,
      message: `Review ${action}d successfully`,
      data: review
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Admin: view reports submitted against a review
// @route   GET /api/v1/admin/reviews/:reviewId/reports
// @access  Private (Admin)
exports.adminGetReviewReports = async (req, res, next) => {
  try {
    const review = await prisma.review.findUnique({
      where: { id: String(req.params.reviewId || req.params.id) },
      select: { id: true, reports: true, reportedCount: true, flagged: true, flagReason: true }
    });

    if (!review) {
      return res.status(404).json({ success: false, message: 'Review not found' });
    }

    res.status(200).json({
      success: true,
      data: review.reports,
      reportedCount: review.reportedCount,
      flagged: review.flagged
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Delete review
// @route   DELETE /api/v1/reviews/:id
// @access  Private (Owner/Admin)
exports.deleteReview = async (req, res, next) => {
  try {
    const id = String(req.params.id || req.params.reviewId);
    const review = await prisma.review.findUnique({ where: { id } });
    if (!review) {
      return res.status(404).json({ success: false, message: 'Review not found' });
    }

    const userId = String(req.user.id || req.user._id);
    if (review.userId.toString() !== userId && req.user.role !== 'admin') {
      return res.status(401).json({ success: false, message: 'Not authorized to delete this review' });
    }

    const serviceId = review.serviceId;
    await prisma.review.delete({ where: { id } });
    await reviewService.recalculateServiceRating(serviceId);

    res.status(200).json({
      success: true,
      data: {}
    });
  } catch (err) {
    next(err);
  }
};
