const crypto = require('crypto');
const NodeCache = require('node-cache');
const { prisma } = require('../config/database');
const logger = require('../utils/logger');
const { checkServiceAvailability, getCalendarAvailability } = require('../services/availabilityService');
const { checkVendorPermitsForPublish } = require('../services/permitService');

const serviceListCache = new NodeCache({ stdTTL: 60, checkperiod: 120 });

const slugify = (text) => {
  return text
    .toString()
    .toLowerCase()
    .trim()
    .replace(/[\s\W-]+/g, '-')
    .replace(/^-+|-+$/g, '');
};

const ALLOWED_SERVICE_MUTATION_FIELDS = [
  'title', 'slug', 'shortDescription', 'description', 'serviceType', 'category',
  'categoryRefId', 'subcategoryId', 'destinationId', 'price', 'currency', 'pricingUnit',
  'adultPrice', 'childPrice', 'groupPricing', 'extraCharges', 'dailyCapacity',
  'minBookingCapacity', 'maxBookingCapacity', 'operatingDays', 'timeSlots',
  'unavailableDates', 'seasonalAvailability', 'duration', 'location', 'coordinates',
  'included', 'excluded', 'requirements', 'whatToBring', 'languages', 'accessibility',
  'cancellationPolicy', 'safetyInfo', 'highlights', 'coverImage', 'images', 'gallery',
  'availability', 'confirmationType', 'status', 'isFeatured', 'moderationFeedback',
  'ecoFriendly', 'ecoFeatures', 'ecoBadgeId'
];

function extractServiceData(body) {
  const data = {};
  for (const field of ALLOWED_SERVICE_MUTATION_FIELDS) {
    if (body[field] !== undefined) data[field] = body[field];
  }
  if (body.categoryRef !== undefined && data.categoryRefId === undefined) {
    data.categoryRefId = body.categoryRef || null;
  }
  if (body.subcategory !== undefined && data.subcategoryId === undefined) {
    data.subcategoryId = body.subcategory || null;
  }
  if (body.destination !== undefined && data.destinationId === undefined) {
    data.destinationId = body.destination || null;
  }
  if (body.ecoBadge !== undefined && data.ecoBadgeId === undefined) {
    data.ecoBadgeId = body.ecoBadge || null;
  }
  if (data.price !== undefined) data.price = Number(data.price);
  if (data.adultPrice !== undefined && data.adultPrice !== null) data.adultPrice = Number(data.adultPrice);
  if (data.childPrice !== undefined && data.childPrice !== null) data.childPrice = Number(data.childPrice);
  if (data.dailyCapacity !== undefined) data.dailyCapacity = Number(data.dailyCapacity);
  if (data.minBookingCapacity !== undefined) data.minBookingCapacity = Number(data.minBookingCapacity);
  if (data.maxBookingCapacity !== undefined) data.maxBookingCapacity = Number(data.maxBookingCapacity);
  return data;
}

// @desc    Get all services (Marketplace search, filter, sort, pagination)
// @route   GET /api/v1/services
// @access  Public
exports.getServices = async (req, res) => {
  try {
    const isAdmin = req.user && ['admin'].includes(req.user.role);
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 8, 1), 50);
    const skip = (page - 1) * limit;
    const sortBy = req.query.sortBy || 'featured';

    const where = {};
    const andClauses = [];

    if (!isAdmin) {
      where.status = 'published';
      where.availability = true;
      const approvedVendors = await prisma.vendor.findMany({
        where: { status: 'approved' },
        select: { id: true }
      });
      where.vendorId = { in: approvedVendors.map(v => v.id) };
    } else {
      if (req.query.status) {
        const st = String(req.query.status);
        if (st === 'active') {
          where.status = { in: ['published', 'approved'] };
        } else if (st === 'pending') {
          where.status = { in: ['pending', 'pending_review'] };
        } else {
          where.status = st;
        }
      }
      if (req.query.vendor) where.vendorId = String(req.query.vendor);
    }

    if (req.query.category) {
      andClauses.push({
        OR: [
          { category: req.query.category },
          { category: req.query.category.toLowerCase() },
          { categoryRefId: String(req.query.category) }
        ]
      });
    }
    if (req.query.categoryRef) {
      where.categoryRefId = String(req.query.categoryRef);
    }
    if (req.query.subcategory) {
      where.subcategoryId = String(req.query.subcategory);
    }

    if (req.query.destination) {
      const dest = await prisma.destination.findFirst({
        where: {
          OR: [
            { id: String(req.query.destination) },
            { slug: String(req.query.destination).toLowerCase() }
          ]
        },
        select: { id: true }
      });
      where.destinationId = dest ? dest.id : String(req.query.destination);
    }

    if (req.query.serviceType) {
      where.serviceType = req.query.serviceType;
    }

    if (req.query.ecoFriendly === 'true') {
      where.ecoFriendly = true;
    } else if (req.query.ecoFriendly === 'false') {
      where.ecoFriendly = false;
    }

    const minPrice = Number(req.query.minPrice);
    const maxPrice = Number(req.query.maxPrice);
    if (!Number.isNaN(minPrice) || !Number.isNaN(maxPrice)) {
      where.price = {};
      if (!Number.isNaN(minPrice)) where.price.gte = minPrice;
      if (!Number.isNaN(maxPrice)) where.price.lte = maxPrice;
    }

    if (req.query.rating) {
      const minRating = Number(req.query.rating);
      if (!Number.isNaN(minRating)) {
        where.rating = { gte: minRating };
      }
    }

    if (req.query.duration) {
      where.duration = { contains: req.query.duration, mode: 'insensitive' };
    }

    if (req.query.search) {
      const q = req.query.search.trim();
      andClauses.push({
        OR: [
          { title: { contains: q, mode: 'insensitive' } },
          { description: { contains: q, mode: 'insensitive' } },
          { shortDescription: { contains: q, mode: 'insensitive' } },
          { location: { contains: q, mode: 'insensitive' } }
        ]
      });
    }

    if (andClauses.length > 0) {
      where.AND = andClauses;
    }

    let orderBy = [{ isFeatured: 'desc' }, { createdAt: 'desc' }];
    if (sortBy === 'newest') orderBy = [{ createdAt: 'desc' }];
    else if (sortBy === 'oldest') orderBy = [{ createdAt: 'asc' }];
    else if (sortBy === 'price-low') orderBy = [{ price: 'asc' }];
    else if (sortBy === 'price-high') orderBy = [{ price: 'desc' }];
    else if (sortBy === 'rating') orderBy = [{ rating: 'desc' }, { reviewCount: 'desc' }];
    else if (sortBy === 'alpha') orderBy = [{ title: 'asc' }];

    const [total, services] = await Promise.all([
      prisma.service.count({ where }),
      prisma.service.findMany({
        where,
        orderBy,
        skip,
        take: limit,
        include: {
          vendor: { select: { id: true, businessName: true, businessType: true, location: true, ecoCertification: true, status: true } },
          destination: { select: { id: true, name: true, slug: true, destinationType: true } },
          categoryRef: { select: { id: true, name: true, slug: true, icon: true } },
          subcategory: { select: { id: true, name: true, slug: true } }
        }
      })
    ]);

    const totalPages = Math.max(Math.ceil(total / limit), 1);

    res.status(200).json({
      success: true,
      count: services.length,
      total,
      page,
      totalPages,
      limit,
      data: services,
      pagination: {
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1
      }
    });
  } catch (err) {
    const isConnErr =
      ['P1001', 'P1002', 'P1017', 'P2024'].includes(err?.code) ||
      String(err?.message || '').includes("Can't reach database server");
    res.status(isConnErr ? 503 : 400).json({
      success: false,
      message: isConnErr
        ? 'Database connection is temporarily unavailable. Please try again in a moment.'
        : err.message
    });
  }
};

// @desc    Get single service by id or slug
// @route   GET /api/v1/services/:id
// @access  Public
exports.getService = async (req, res) => {
  try {
    const id = String(req.params.id);

    const service = await prisma.service.findFirst({
      where: {
        OR: [
          { id },
          { slug: id.toLowerCase() }
        ]
      },
      include: {
        vendor: true,
        destination: true,
        categoryRef: true,
        subcategory: true
      }
    });

    if (!service) {
      return res.status(404).json({ success: false, message: 'Service not found' });
    }

    const userId = req.user ? String(req.user.id || req.user._id) : null;
    const isAdmin = req.user && ['admin'].includes(req.user.role);
    const isOwner = Boolean(userId && service.vendor?.userId === userId);

    if (!isAdmin && !isOwner) {
      if (service.status !== 'published' || service.vendor?.status !== 'approved') {
        return res.status(404).json({ success: false, message: 'Service not found' });
      }
    }

    res.status(200).json({
      success: true,
      data: service
    });
  } catch (err) {
    const isConnErr =
      ['P1001', 'P1002', 'P1017', 'P2024'].includes(err?.code) ||
      String(err?.message || '').includes("Can't reach database server");
    res.status(isConnErr ? 503 : 400).json({
      success: false,
      message: isConnErr
        ? 'Database connection is temporarily unavailable. Please try again in a moment.'
        : err.message
    });
  }
};

// @desc    Create new tourism service
// @route   POST /api/v1/services
// @access  Private (Approved Vendor, Admin)
exports.createService = async (req, res) => {
  try {
    const userId = String(req.user.id || req.user._id);
    let vendor = req.vendor;
    if (!vendor) {
      vendor = await prisma.vendor.findUnique({ where: { userId } });
    }

    const isAdmin = req.user && ['admin'].includes(req.user.role);

    if (!vendor && !isAdmin) {
      return res.status(401).json({ success: false, message: 'Only vendors can create services' });
    }

    if (!isAdmin && vendor.status !== 'approved') {
      return res.status(403).json({
        success: false,
        message: 'Vendor application is pending or not approved yet',
        code: 'VENDOR_NOT_APPROVED'
      });
    }

    const vendorId = vendor ? vendor.id : (req.body.vendorId || req.body.vendor);
    if (!vendorId) {
      return res.status(400).json({ success: false, message: 'Vendor reference is required' });
    }

    const data = extractServiceData(req.body);
    data.vendorId = String(vendorId);

    if (!data.slug) {
      data.slug = `${slugify(data.title)}-${Math.floor(1000 + Math.random() * 9000)}`;
    } else {
      data.slug = slugify(data.slug);
    }

    if (!isAdmin) {
      data.status = data.status === 'pending_review' ? 'pending_review' : 'draft';
    }

    if (data.coverImage && (!Array.isArray(data.images) || data.images.length === 0)) {
      data.images = [data.coverImage];
    }

    const service = await prisma.service.create({ data });
    serviceListCache.flushAll();

    logger.info({
      action: 'service.create',
      serviceId: service.id,
      title: service.title,
      vendorId: data.vendorId,
      userId
    }, 'Tourism service created');

    res.status(201).json({
      success: true,
      data: service
    });
  } catch (err) {
    const isConnErr =
      ['P1001', 'P1002', 'P1017', 'P2024'].includes(err?.code) ||
      String(err?.message || '').includes("Can't reach database server");
    res.status(isConnErr ? 503 : 400).json({
      success: false,
      message: isConnErr
        ? 'Database connection is temporarily unavailable. Please try again in a moment.'
        : err.message
    });
  }
};

// @desc    Update tourism service
// @route   PATCH /api/v1/services/:id
// @access  Private (Owner Vendor, Admin)
exports.updateService = async (req, res) => {
  try {
    const id = String(req.params.id);
    const service = await prisma.service.findUnique({ where: { id } });
    if (!service) {
      return res.status(404).json({ success: false, message: 'Service not found' });
    }

    const userId = String(req.user.id || req.user._id);
    const isAdmin = req.user && ['admin'].includes(req.user.role);
    const vendor = await prisma.vendor.findUnique({ where: { userId } });

    if (!isAdmin && (!vendor || service.vendorId !== vendor.id)) {
      return res.status(401).json({ success: false, message: 'Not authorized to update this service' });
    }

    const data = extractServiceData(req.body);

    if (!isAdmin) {
      delete data.isFeatured;
      delete data.moderationFeedback;
      if (data.status === 'published' && service.status !== 'published') {
        if (vendor.status !== 'approved') {
          return res.status(403).json({
            success: false,
            message: 'Unapproved vendors cannot publish public listings',
            code: 'VENDOR_NOT_APPROVED'
          });
        }
      }
    }

    if (data.title && !data.slug) {
      data.slug = `${slugify(data.title)}-${service.id.slice(-4)}`;
    }

    const updated = await prisma.service.update({
      where: { id },
      data
    });
    serviceListCache.flushAll();

    res.status(200).json({
      success: true,
      data: updated
    });
  } catch (err) {
    const isConnErr =
      ['P1001', 'P1002', 'P1017', 'P2024'].includes(err?.code) ||
      String(err?.message || '').includes("Can't reach database server");
    res.status(isConnErr ? 503 : 400).json({
      success: false,
      message: isConnErr
        ? 'Database connection is temporarily unavailable. Please try again in a moment.'
        : err.message
    });
  }
};

// @desc    Delete service
// @route   DELETE /api/v1/services/:id
// @access  Private (Owner Vendor, Admin)
exports.deleteService = async (req, res) => {
  try {
    const id = String(req.params.id);
    const service = await prisma.service.findUnique({ where: { id } });
    if (!service) {
      return res.status(404).json({ success: false, message: 'Service not found' });
    }

    const userId = String(req.user.id || req.user._id);
    const isAdmin = req.user && ['admin'].includes(req.user.role);
    const vendor = await prisma.vendor.findUnique({ where: { userId } });

    if (!isAdmin && (!vendor || service.vendorId !== vendor.id)) {
      return res.status(401).json({ success: false, message: 'Not authorized to delete this service' });
    }

    await prisma.service.delete({ where: { id } });
    serviceListCache.flushAll();

    logger.info({
      action: 'service.delete',
      serviceId: id,
      userId
    }, 'Tourism service deleted');

    res.status(200).json({
      success: true,
      data: {}
    });
  } catch (err) {
    const isConnErr =
      ['P1001', 'P1002', 'P1017', 'P2024'].includes(err?.code) ||
      String(err?.message || '').includes("Can't reach database server");
    res.status(isConnErr ? 503 : 400).json({
      success: false,
      message: isConnErr
        ? 'Database connection is temporarily unavailable. Please try again in a moment.'
        : err.message
    });
  }
};

// @desc    Submit service for review
// @route   POST /api/v1/services/:id/submit
// @access  Private (Owner Vendor)
exports.submitService = async (req, res) => {
  try {
    const id = String(req.params.id);
    const service = await prisma.service.findUnique({ where: { id } });
    if (!service) {
      return res.status(404).json({ success: false, message: 'Service not found' });
    }

    const userId = String(req.user.id || req.user._id);
    const vendor = await prisma.vendor.findUnique({ where: { userId } });
    if (!vendor || service.vendorId !== vendor.id) {
      return res.status(401).json({ success: false, message: 'Not authorized' });
    }

    const updated = await prisma.service.update({
      where: { id },
      data: { status: 'pending_review' }
    });
    serviceListCache.flushAll();

    res.status(200).json({
      success: true,
      message: 'Service submitted for moderation review',
      data: updated
    });
  } catch (err) {
    const isConnErr =
      ['P1001', 'P1002', 'P1017', 'P2024'].includes(err?.code) ||
      String(err?.message || '').includes("Can't reach database server");
    res.status(isConnErr ? 503 : 400).json({
      success: false,
      message: isConnErr
        ? 'Database connection is temporarily unavailable. Please try again in a moment.'
        : err.message
    });
  }
};

// @desc    Approve service (Admin only)
// @route   PATCH /api/v1/services/:id/approve
// @access  Private (Admin, Super Admin)
exports.approveService = async (req, res) => {
  try {
    const id = String(req.params.id);
    const service = await prisma.service.findUnique({
      where: { id },
      include: { vendor: true }
    });
    if (!service) {
      return res.status(404).json({ success: false, message: 'Service not found' });
    }

    if (service.vendor && service.vendor.status !== 'approved') {
      return res.status(400).json({
        success: false,
        message: 'Cannot approve service: Vendor account is not yet approved',
        code: 'VENDOR_NOT_APPROVED'
      });
    }

    const updated = await prisma.service.update({
      where: { id },
      data: {
        status: 'published',
        availability: true,
        moderationFeedback: null
      }
    });
    serviceListCache.flushAll();

    logger.info({
      action: 'service.approved',
      serviceId: updated.id,
      adminId: req.user.id || req.user._id
    }, 'Service approved and published by admin');

    res.status(200).json({
      success: true,
      message: 'Service approved and published successfully',
      data: updated
    });
  } catch (err) {
    const isConnErr =
      ['P1001', 'P1002', 'P1017', 'P2024'].includes(err?.code) ||
      String(err?.message || '').includes("Can't reach database server");
    res.status(isConnErr ? 503 : 400).json({
      success: false,
      message: isConnErr
        ? 'Database connection is temporarily unavailable. Please try again in a moment.'
        : err.message
    });
  }
};

// @desc    Reject service with moderation feedback (Admin only)
// @route   PATCH /api/v1/services/:id/reject
// @access  Private (Admin, Super Admin)
exports.rejectService = async (req, res) => {
  try {
    const id = String(req.params.id);
    const { feedback, reason } = req.body;
    const service = await prisma.service.findUnique({ where: { id } });
    if (!service) {
      return res.status(404).json({ success: false, message: 'Service not found' });
    }

    const moderationFeedback = feedback || reason || 'Listing does not meet quality requirements.';
    const updated = await prisma.service.update({
      where: { id },
      data: {
        status: 'rejected',
        moderationFeedback
      }
    });
    serviceListCache.flushAll();

    logger.info({
      action: 'service.rejected',
      serviceId: updated.id,
      reason: moderationFeedback,
      adminId: req.user.id || req.user._id
    }, 'Service rejected by admin');

    res.status(200).json({
      success: true,
      message: 'Service rejected with moderation feedback',
      data: updated
    });
  } catch (err) {
    const isConnErr =
      ['P1001', 'P1002', 'P1017', 'P2024'].includes(err?.code) ||
      String(err?.message || '').includes("Can't reach database server");
    res.status(isConnErr ? 503 : 400).json({
      success: false,
      message: isConnErr
        ? 'Database connection is temporarily unavailable. Please try again in a moment.'
        : err.message
    });
  }
};

// @desc    Publish service
// @route   PATCH /api/v1/services/:id/publish
// @access  Private (Owner Vendor, Admin)
exports.publishService = async (req, res) => {
  try {
    const id = String(req.params.id);
    const service = await prisma.service.findUnique({
      where: { id },
      include: { vendor: true }
    });
    if (!service) {
      return res.status(404).json({ success: false, message: 'Service not found' });
    }

    const userId = String(req.user.id || req.user._id);
    const isAdmin = req.user && ['admin'].includes(req.user.role);
    const vendor = await prisma.vendor.findUnique({ where: { userId } });

    if (!isAdmin && (!vendor || service.vendorId !== vendor.id)) {
      return res.status(401).json({ success: false, message: 'Not authorized' });
    }

    if (service.vendor.status !== 'approved') {
      return res.status(403).json({
        success: false,
        message: 'Cannot publish service: Vendor account is not approved',
        code: 'VENDOR_NOT_APPROVED'
      });
    }

    const permitCheck = await checkVendorPermitsForPublish(service.vendorId);
    if (!permitCheck.allowed) {
      return res.status(403).json({
        success: false,
        message: 'Cannot publish service: required vendor permits are not approved or have expired',
        code: 'PERMITS_REQUIRED',
        missingPermits: permitCheck.missingPermits,
        missingRules: permitCheck.missingRules
      });
    }

    const updated = await prisma.service.update({
      where: { id },
      data: { status: 'published', availability: true }
    });
    serviceListCache.flushAll();

    res.status(200).json({
      success: true,
      message: 'Service published successfully',
      data: updated
    });
  } catch (err) {
    const isConnErr =
      ['P1001', 'P1002', 'P1017', 'P2024'].includes(err?.code) ||
      String(err?.message || '').includes("Can't reach database server");
    res.status(isConnErr ? 503 : 400).json({
      success: false,
      message: isConnErr
        ? 'Database connection is temporarily unavailable. Please try again in a moment.'
        : err.message
    });
  }
};

// @desc    Archive service
// @route   PATCH /api/v1/services/:id/archive
// @access  Private (Owner Vendor, Admin)
exports.archiveService = async (req, res) => {
  try {
    const id = String(req.params.id);
    const service = await prisma.service.findUnique({ where: { id } });
    if (!service) {
      return res.status(404).json({ success: false, message: 'Service not found' });
    }

    const userId = String(req.user.id || req.user._id);
    const isAdmin = req.user && ['admin'].includes(req.user.role);
    const vendor = await prisma.vendor.findUnique({ where: { userId } });

    if (!isAdmin && (!vendor || service.vendorId !== vendor.id)) {
      return res.status(401).json({ success: false, message: 'Not authorized' });
    }

    const updated = await prisma.service.update({
      where: { id },
      data: { status: 'archived', availability: false }
    });
    serviceListCache.flushAll();

    res.status(200).json({
      success: true,
      message: 'Service archived successfully',
      data: updated
    });
  } catch (err) {
    const isConnErr =
      ['P1001', 'P1002', 'P1017', 'P2024'].includes(err?.code) ||
      String(err?.message || '').includes("Can't reach database server");
    res.status(isConnErr ? 503 : 400).json({
      success: false,
      message: isConnErr
        ? 'Database connection is temporarily unavailable. Please try again in a moment.'
        : err.message
    });
  }
};

// @desc    Toggle featured service (Admin only)
// @route   PATCH /api/v1/services/:id/feature
// @access  Private (Admin, Super Admin)
exports.featureService = async (req, res) => {
  try {
    const id = String(req.params.id);
    const service = await prisma.service.findUnique({ where: { id } });
    if (!service) {
      return res.status(404).json({ success: false, message: 'Service not found' });
    }

    const isFeatured = req.body.isFeatured !== undefined ? Boolean(req.body.isFeatured) : !service.isFeatured;
    const updated = await prisma.service.update({
      where: { id },
      data: { isFeatured }
    });
    serviceListCache.flushAll();

    res.status(200).json({
      success: true,
      message: `Service featured status set to ${updated.isFeatured}`,
      data: updated
    });
  } catch (err) {
    const isConnErr =
      ['P1001', 'P1002', 'P1017', 'P2024'].includes(err?.code) ||
      String(err?.message || '').includes("Can't reach database server");
    res.status(isConnErr ? 503 : 400).json({
      success: false,
      message: isConnErr
        ? 'Database connection is temporarily unavailable. Please try again in a moment.'
        : err.message
    });
  }
};

// ==================== MEDIA & GALLERY MANAGEMENT ====================

exports.addServiceImage = async (req, res) => {
  try {
    const id = String(req.params.id);
    const service = await prisma.service.findUnique({ where: { id } });
    if (!service) {
      return res.status(404).json({ success: false, message: 'Service not found' });
    }

    const userId = String(req.user.id || req.user._id);
    const isAdmin = req.user && ['admin'].includes(req.user.role);
    const vendor = await prisma.vendor.findUnique({ where: { userId } });

    if (!isAdmin && (!vendor || service.vendorId !== vendor.id)) {
      return res.status(401).json({ success: false, message: 'Not authorized' });
    }

    const { url, caption, displayOrder, isCover } = req.body;
    const imageId = crypto.randomUUID();
    const gallery = Array.isArray(service.gallery) ? service.gallery.map(g => ({ ...g })) : [];
    const images = Array.isArray(service.images) ? [...service.images] : [];
    let coverImage = service.coverImage;

    if (isCover) {
      coverImage = url;
      gallery.forEach(img => { img.isCover = false; });
    }

    gallery.push({
      id: imageId,
      url,
      caption: caption || '',
      displayOrder: displayOrder || gallery.length,
      isCover: Boolean(isCover)
    });

    if (!images.includes(url)) {
      images.push(url);
    }

    const updated = await prisma.service.update({
      where: { id },
      data: { gallery, images, coverImage }
    });

    res.status(201).json({
      success: true,
      message: 'Image added to service gallery',
      data: updated.gallery
    });
  } catch (err) {
    const isConnErr =
      ['P1001', 'P1002', 'P1017', 'P2024'].includes(err?.code) ||
      String(err?.message || '').includes("Can't reach database server");
    res.status(isConnErr ? 503 : 400).json({
      success: false,
      message: isConnErr
        ? 'Database connection is temporarily unavailable. Please try again in a moment.'
        : err.message
    });
  }
};

exports.updateServiceImage = async (req, res) => {
  try {
    const id = String(req.params.id);
    const service = await prisma.service.findUnique({ where: { id } });
    if (!service) {
      return res.status(404).json({ success: false, message: 'Service not found' });
    }

    const userId = String(req.user.id || req.user._id);
    const isAdmin = req.user && ['admin'].includes(req.user.role);
    const vendor = await prisma.vendor.findUnique({ where: { userId } });

    if (!isAdmin && (!vendor || service.vendorId !== vendor.id)) {
      return res.status(401).json({ success: false, message: 'Not authorized' });
    }

    const gallery = Array.isArray(service.gallery) ? service.gallery.map(g => ({ ...g })) : [];
    const imageItem = gallery.find(img => img.id === req.params.imageId);
    if (!imageItem) {
      return res.status(404).json({ success: false, message: 'Image not found in gallery' });
    }

    let coverImage = service.coverImage;
    if (req.body.caption !== undefined) imageItem.caption = req.body.caption;
    if (req.body.displayOrder !== undefined) imageItem.displayOrder = req.body.displayOrder;
    if (req.body.isCover) {
      gallery.forEach(img => { img.isCover = false; });
      imageItem.isCover = true;
      coverImage = imageItem.url;
    }

    const updated = await prisma.service.update({
      where: { id },
      data: { gallery, coverImage }
    });

    res.status(200).json({
      success: true,
      message: 'Gallery image updated',
      data: updated.gallery
    });
  } catch (err) {
    const isConnErr =
      ['P1001', 'P1002', 'P1017', 'P2024'].includes(err?.code) ||
      String(err?.message || '').includes("Can't reach database server");
    res.status(isConnErr ? 503 : 400).json({
      success: false,
      message: isConnErr
        ? 'Database connection is temporarily unavailable. Please try again in a moment.'
        : err.message
    });
  }
};

exports.deleteServiceImage = async (req, res) => {
  try {
    const id = String(req.params.id);
    const service = await prisma.service.findUnique({ where: { id } });
    if (!service) {
      return res.status(404).json({ success: false, message: 'Service not found' });
    }

    const userId = String(req.user.id || req.user._id);
    const isAdmin = req.user && ['admin'].includes(req.user.role);
    const vendor = await prisma.vendor.findUnique({ where: { userId } });

    if (!isAdmin && (!vendor || service.vendorId !== vendor.id)) {
      return res.status(401).json({ success: false, message: 'Not authorized' });
    }

    const oldGallery = Array.isArray(service.gallery) ? service.gallery : [];
    const imageToRemove = oldGallery.find(img => img.id === req.params.imageId);
    const gallery = oldGallery.filter(img => img.id !== req.params.imageId);
    let images = Array.isArray(service.images) ? [...service.images] : [];
    let coverImage = service.coverImage;

    if (imageToRemove) {
      images = images.filter(u => u !== imageToRemove.url);
      if (coverImage === imageToRemove.url) {
        coverImage = gallery[0]?.url || null;
      }
    }

    const updated = await prisma.service.update({
      where: { id },
      data: { gallery, images, coverImage }
    });

    res.status(200).json({
      success: true,
      message: 'Image removed from gallery',
      data: updated.gallery
    });
  } catch (err) {
    const isConnErr =
      ['P1001', 'P1002', 'P1017', 'P2024'].includes(err?.code) ||
      String(err?.message || '').includes("Can't reach database server");
    res.status(isConnErr ? 503 : 400).json({
      success: false,
      message: isConnErr
        ? 'Database connection is temporarily unavailable. Please try again in a moment.'
        : err.message
    });
  }
};

exports.reorderServiceImages = async (req, res) => {
  try {
    const id = String(req.params.id);
    const service = await prisma.service.findUnique({ where: { id } });
    if (!service) {
      return res.status(404).json({ success: false, message: 'Service not found' });
    }

    const userId = String(req.user.id || req.user._id);
    const isAdmin = req.user && ['admin'].includes(req.user.role);
    const vendor = await prisma.vendor.findUnique({ where: { userId } });

    if (!isAdmin && (!vendor || service.vendorId !== vendor.id)) {
      return res.status(401).json({ success: false, message: 'Not authorized' });
    }

    const gallery = Array.isArray(service.gallery) ? service.gallery.map(g => ({ ...g })) : [];
    const { orderedImageIds } = req.body;
    orderedImageIds.forEach((imgId, index) => {
      const img = gallery.find(item => item.id === imgId);
      if (img) img.displayOrder = index;
    });

    gallery.sort((a, b) => a.displayOrder - b.displayOrder);
    const updated = await prisma.service.update({
      where: { id },
      data: { gallery }
    });

    res.status(200).json({
      success: true,
      message: 'Gallery images reordered successfully',
      data: updated.gallery
    });
  } catch (err) {
    const isConnErr =
      ['P1001', 'P1002', 'P1017', 'P2024'].includes(err?.code) ||
      String(err?.message || '').includes("Can't reach database server");
    res.status(isConnErr ? 503 : 400).json({
      success: false,
      message: isConnErr
        ? 'Database connection is temporarily unavailable. Please try again in a moment.'
        : err.message
    });
  }
};

// ==================== PRICING & AVAILABILITY CONFIGURATION ====================

exports.getServicePricing = async (req, res) => {
  try {
    const service = await prisma.service.findUnique({
      where: { id: String(req.params.id) },
      select: {
        price: true,
        currency: true,
        pricingUnit: true,
        adultPrice: true,
        childPrice: true,
        groupPricing: true,
        extraCharges: true
      }
    });
    if (!service) {
      return res.status(404).json({ success: false, message: 'Service not found' });
    }

    res.status(200).json({
      success: true,
      data: {
        basePrice: service.price,
        currency: service.currency,
        pricingUnit: service.pricingUnit,
        adultPrice: service.adultPrice,
        childPrice: service.childPrice,
        groupPricing: service.groupPricing,
        extraCharges: service.extraCharges
      }
    });
  } catch (err) {
    const isConnErr =
      ['P1001', 'P1002', 'P1017', 'P2024'].includes(err?.code) ||
      String(err?.message || '').includes("Can't reach database server");
    res.status(isConnErr ? 503 : 400).json({
      success: false,
      message: isConnErr
        ? 'Database connection is temporarily unavailable. Please try again in a moment.'
        : err.message
    });
  }
};

exports.updateServicePricing = async (req, res) => {
  try {
    const id = String(req.params.id);
    const service = await prisma.service.findUnique({ where: { id } });
    if (!service) {
      return res.status(404).json({ success: false, message: 'Service not found' });
    }

    const userId = String(req.user.id || req.user._id);
    const isAdmin = req.user && ['admin'].includes(req.user.role);
    const vendor = await prisma.vendor.findUnique({ where: { userId } });

    if (!isAdmin && (!vendor || service.vendorId !== vendor.id)) {
      return res.status(401).json({ success: false, message: 'Not authorized' });
    }

    const { price, currency, pricingUnit, adultPrice, childPrice, groupPricing, extraCharges } = req.body;
    const updateData = {};
    if (price !== undefined) updateData.price = Number(price);
    if (currency !== undefined) updateData.currency = currency;
    if (pricingUnit !== undefined) updateData.pricingUnit = pricingUnit;
    if (adultPrice !== undefined) updateData.adultPrice = adultPrice !== null ? Number(adultPrice) : null;
    if (childPrice !== undefined) updateData.childPrice = childPrice !== null ? Number(childPrice) : null;
    if (groupPricing !== undefined) updateData.groupPricing = groupPricing;
    if (extraCharges !== undefined) updateData.extraCharges = extraCharges;

    const updated = await prisma.service.update({
      where: { id },
      data: updateData
    });
    serviceListCache.flushAll();

    res.status(200).json({
      success: true,
      message: 'Service pricing updated successfully',
      data: {
        price: updated.price,
        currency: updated.currency,
        pricingUnit: updated.pricingUnit,
        adultPrice: updated.adultPrice,
        childPrice: updated.childPrice,
        groupPricing: updated.groupPricing,
        extraCharges: updated.extraCharges
      }
    });
  } catch (err) {
    const isConnErr =
      ['P1001', 'P1002', 'P1017', 'P2024'].includes(err?.code) ||
      String(err?.message || '').includes("Can't reach database server");
    res.status(isConnErr ? 503 : 400).json({
      success: false,
      message: isConnErr
        ? 'Database connection is temporarily unavailable. Please try again in a moment.'
        : err.message
    });
  }
};

exports.getServiceAvailability = async (req, res) => {
  try {
    if (req.query.date || req.query.participants || req.query.timeSlot || req.query.adults) {
      const liveAvailability = await checkServiceAvailability(req.params.id, req.query);
      return res.status(200).json({
        success: true,
        data: liveAvailability
      });
    }

    const service = await prisma.service.findUnique({
      where: { id: String(req.params.id) },
      select: {
        dailyCapacity: true,
        minBookingCapacity: true,
        maxBookingCapacity: true,
        operatingDays: true,
        timeSlots: true,
        unavailableDates: true,
        seasonalAvailability: true,
        availability: true,
        confirmationType: true
      }
    });
    if (!service) {
      return res.status(404).json({ success: false, message: 'Service not found' });
    }

    res.status(200).json({
      success: true,
      data: {
        isAvailable: service.availability,
        confirmationType: service.confirmationType || 'instant',
        dailyCapacity: service.dailyCapacity,
        minBookingCapacity: service.minBookingCapacity,
        maxBookingCapacity: service.maxBookingCapacity,
        operatingDays: service.operatingDays,
        timeSlots: service.timeSlots,
        unavailableDates: service.unavailableDates,
        seasonalAvailability: service.seasonalAvailability
      }
    });
  } catch (err) {
    const isConnErr =
      ['P1001', 'P1002', 'P1017', 'P2024'].includes(err?.code) ||
      String(err?.message || '').includes("Can't reach database server");
    res.status(isConnErr ? 503 : 400).json({
      success: false,
      message: isConnErr
        ? 'Database connection is temporarily unavailable. Please try again in a moment.'
        : err.message
    });
  }
};

exports.getServiceAvailabilityCalendar = async (req, res) => {
  try {
    const calendar = await getCalendarAvailability(
      req.params.id,
      req.query.startDate,
      req.query.endDate
    );
    res.status(200).json({
      success: true,
      data: calendar
    });
  } catch (err) {
    const isConnErr =
      ['P1001', 'P1002', 'P1017', 'P2024'].includes(err?.code) ||
      String(err?.message || '').includes("Can't reach database server");
    res.status(isConnErr ? 503 : 400).json({
      success: false,
      message: isConnErr
        ? 'Database connection is temporarily unavailable. Please try again in a moment.'
        : err.message
    });
  }
};

exports.checkQuickAvailability = async (req, res) => {
  try {
    const availability = await checkServiceAvailability(req.params.id, req.query);
    res.status(200).json({
      success: true,
      data: availability
    });
  } catch (err) {
    const isConnErr =
      ['P1001', 'P1002', 'P1017', 'P2024'].includes(err?.code) ||
      String(err?.message || '').includes("Can't reach database server");
    res.status(isConnErr ? 503 : 400).json({
      success: false,
      message: isConnErr
        ? 'Database connection is temporarily unavailable. Please try again in a moment.'
        : err.message
    });
  }
};

exports.updateServiceAvailability = async (req, res) => {
  try {
    const id = String(req.params.id);
    const service = await prisma.service.findUnique({ where: { id } });
    if (!service) {
      return res.status(404).json({ success: false, message: 'Service not found' });
    }

    const userId = String(req.user.id || req.user._id);
    const isAdmin = req.user && ['admin'].includes(req.user.role);
    const vendor = await prisma.vendor.findUnique({ where: { userId } });

    if (!isAdmin && (!vendor || service.vendorId !== vendor.id)) {
      return res.status(401).json({ success: false, message: 'Not authorized' });
    }

    const {
      dailyCapacity,
      minBookingCapacity,
      maxBookingCapacity,
      operatingDays,
      timeSlots,
      unavailableDates,
      seasonalAvailability
    } = req.body;

    const updateData = {};
    if (dailyCapacity !== undefined) updateData.dailyCapacity = Number(dailyCapacity);
    if (minBookingCapacity !== undefined) updateData.minBookingCapacity = Number(minBookingCapacity);
    if (maxBookingCapacity !== undefined) updateData.maxBookingCapacity = Number(maxBookingCapacity);
    if (operatingDays !== undefined) updateData.operatingDays = operatingDays;
    if (timeSlots !== undefined) updateData.timeSlots = timeSlots;
    if (unavailableDates !== undefined) updateData.unavailableDates = unavailableDates;
    if (seasonalAvailability !== undefined) updateData.seasonalAvailability = seasonalAvailability;

    const updated = await prisma.service.update({
      where: { id },
      data: updateData
    });
    serviceListCache.flushAll();

    res.status(200).json({
      success: true,
      message: 'Service availability and capacity configuration updated',
      data: {
        dailyCapacity: updated.dailyCapacity,
        minBookingCapacity: updated.minBookingCapacity,
        maxBookingCapacity: updated.maxBookingCapacity,
        operatingDays: updated.operatingDays,
        timeSlots: updated.timeSlots,
        unavailableDates: updated.unavailableDates,
        seasonalAvailability: updated.seasonalAvailability
      }
    });
  } catch (err) {
    const isConnErr =
      ['P1001', 'P1002', 'P1017', 'P2024'].includes(err?.code) ||
      String(err?.message || '').includes("Can't reach database server");
    res.status(isConnErr ? 503 : 400).json({
      success: false,
      message: isConnErr
        ? 'Database connection is temporarily unavailable. Please try again in a moment.'
        : err.message
    });
  }
};
