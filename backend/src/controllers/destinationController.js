const { prisma } = require('../config/database');
const logger = require('../utils/logger');

const slugify = (text) => {
  return text
    .toString()
    .toLowerCase()
    .trim()
    .replace(/[\s\W-]+/g, '-')
    .replace(/^-+|-+$/g, '');
};

// @desc    Get all destinations
// @route   GET /api/v1/destinations
// @access  Public (Filterable for admin)
exports.getDestinations = async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 50);
    const skip = (page - 1) * limit;

    const where = {};
    const isAdmin = req.user && ['admin', 'super_admin'].includes(req.user.role);
    if (!isAdmin) {
      where.status = 'published';
    } else if (req.query.status) {
      where.status = req.query.status;
    }

    if (req.query.type) {
      where.destinationType = req.query.type;
    }

    if (req.query.isFeatured === 'true') {
      where.isFeatured = true;
    } else if (req.query.isFeatured === 'false') {
      where.isFeatured = false;
    }

    if (req.query.search) {
      where.OR = [
        { name: { contains: req.query.search, mode: 'insensitive' } },
        { description: { contains: req.query.search, mode: 'insensitive' } },
        { shortDescription: { contains: req.query.search, mode: 'insensitive' } }
      ];
    }

    const [total, destinations] = await Promise.all([
      prisma.destination.count({ where }),
      prisma.destination.findMany({
        where,
        include: { createdBy: { select: { id: true, name: true, email: true } } },
        orderBy: [{ isFeatured: 'desc' }, { createdAt: 'desc' }],
        skip,
        take: limit
      })
    ]);

    const totalPages = Math.max(Math.ceil(total / limit), 1);

    res.status(200).json({
      success: true,
      count: destinations.length,
      total,
      page,
      totalPages,
      limit,
      data: destinations,
      pagination: {
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1
      }
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Get single destination by id or slug
// @route   GET /api/v1/destinations/:id
// @access  Public
exports.getDestination = async (req, res) => {
  try {
    const { id } = req.params;

    const destination = await prisma.destination.findFirst({
      where: {
        OR: [
          { id: String(id) },
          { slug: String(id).toLowerCase() }
        ]
      },
      include: { createdBy: { select: { id: true, name: true, email: true } } }
    });

    if (!destination) {
      return res.status(404).json({ success: false, message: 'Destination not found' });
    }

    const isAdmin = req.user && ['admin', 'super_admin'].includes(req.user.role);
    if (!isAdmin && destination.status !== 'published') {
      return res.status(404).json({ success: false, message: 'Destination not found' });
    }

    const serviceCount = await prisma.service.count({
      where: {
        destinationId: destination.id,
        status: 'published'
      }
    });

    res.status(200).json({
      success: true,
      data: destination,
      metrics: {
        availableServices: serviceCount
      }
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Create new destination
// @route   POST /api/v1/destinations
// @access  Private (Admin, Super Admin)
exports.createDestination = async (req, res) => {
  try {
    const body = { ...req.body };
    const slug = body.slug ? slugify(body.slug) : slugify(body.name);

    const existing = await prisma.destination.findFirst({
      where: { OR: [{ name: body.name }, { slug }] }
    });

    if (existing) {
      return res.status(400).json({
        success: false,
        message: 'A destination with this name or slug already exists'
      });
    }

    const adminId = String(req.user.id || req.user._id);
    const destination = await prisma.destination.create({
      data: {
        name: body.name,
        slug,
        shortDescription: body.shortDescription || null,
        description: body.description,
        destinationType: body.destinationType || 'other',
        location: body.location || {},
        coverImage: body.coverImage || null,
        images: body.images || [],
        gallery: body.gallery || [],
        culturalHistoricalInfo: body.culturalHistoricalInfo || null,
        ecologicalInfo: body.ecologicalInfo || null,
        activities: body.activities || [],
        accessibility: body.accessibility || null,
        bestSeasons: body.bestSeasons || [],
        estimatedDuration: body.estimatedDuration || null,
        entryFee: body.entryFee || { amount: 0, currency: 'ETB' },
        highlights: body.highlights || [],
        travelTips: body.travelTips || [],
        isFeatured: Boolean(body.isFeatured),
        status: body.status || 'published',
        seoMetadata: body.seoMetadata || {},
        createdById: adminId,
        updatedById: adminId
      }
    });

    logger.info({
      action: 'destination.create',
      destinationId: destination.id,
      name: destination.name,
      adminId
    }, 'Destination created by admin');

    res.status(201).json({
      success: true,
      data: destination
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Update destination
// @route   PATCH /api/v1/destinations/:id
// @access  Private (Admin, Super Admin)
exports.updateDestination = async (req, res) => {
  try {
    const id = String(req.params.id);
    const existing = await prisma.destination.findUnique({ where: { id } });

    if (!existing) {
      return res.status(404).json({ success: false, message: 'Destination not found' });
    }

    const allowedFields = [
      'name', 'shortDescription', 'description', 'destinationType', 'location',
      'coverImage', 'images', 'gallery', 'culturalHistoricalInfo', 'ecologicalInfo',
      'activities', 'accessibility', 'bestSeasons', 'estimatedDuration', 'entryFee',
      'highlights', 'travelTips', 'isFeatured', 'status', 'seoMetadata'
    ];
    const updateData = { updatedById: String(req.user.id || req.user._id) };
    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        updateData[field] = req.body[field];
      }
    }

    if (req.body.slug) {
      const normalizedSlug = slugify(req.body.slug);
      const conflict = await prisma.destination.findFirst({
        where: {
          slug: normalizedSlug,
          id: { not: existing.id }
        }
      });
      if (conflict) {
        return res.status(400).json({ success: false, message: 'Destination slug already in use' });
      }
      updateData.slug = normalizedSlug;
    }

    const destination = await prisma.destination.update({
      where: { id },
      data: updateData
    });

    logger.info({
      action: 'destination.update',
      destinationId: destination.id,
      adminId: req.user.id || req.user._id
    }, 'Destination updated by admin');

    res.status(200).json({
      success: true,
      data: destination
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Delete destination (with safe referential integrity check)
// @route   DELETE /api/v1/destinations/:id
// @access  Private (Admin, Super Admin)
exports.deleteDestination = async (req, res) => {
  try {
    const id = String(req.params.id);
    const destination = await prisma.destination.findUnique({ where: { id } });

    if (!destination) {
      return res.status(404).json({ success: false, message: 'Destination not found' });
    }

    const activeServicesCount = await prisma.service.count({
      where: { destinationId: destination.id }
    });

    if (activeServicesCount > 0) {
      return res.status(400).json({
        success: false,
        message: `Cannot delete destination: ${activeServicesCount} tourism service(s) reference this destination. Please reassign or archive those services first.`,
        code: 'DESTINATION_IN_USE'
      });
    }

    await prisma.destination.delete({ where: { id } });

    logger.info({
      action: 'destination.delete',
      destinationId: id,
      adminId: req.user.id || req.user._id
    }, 'Destination deleted safely');

    res.status(200).json({
      success: true,
      message: 'Destination deleted successfully',
      data: {}
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Publish/unpublish destination
// @route   PATCH /api/v1/destinations/:id/publish
// @access  Private (Admin, Super Admin)
exports.publishDestination = async (req, res) => {
  try {
    const id = String(req.params.id);
    const existing = await prisma.destination.findUnique({ where: { id } });

    if (!existing) {
      return res.status(404).json({ success: false, message: 'Destination not found' });
    }

    const nextStatus = req.body.status || (existing.status === 'published' ? 'draft' : 'published');
    if (!['draft', 'published', 'archived'].includes(nextStatus)) {
      return res.status(400).json({ success: false, message: 'Invalid status value' });
    }

    const destination = await prisma.destination.update({
      where: { id },
      data: { status: nextStatus, updatedById: String(req.user.id || req.user._id) }
    });

    res.status(200).json({
      success: true,
      message: `Destination status updated to ${destination.status}`,
      data: destination
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Toggle featured destination
// @route   PATCH /api/v1/destinations/:id/feature
// @access  Private (Admin, Super Admin)
exports.featureDestination = async (req, res) => {
  try {
    const id = String(req.params.id);
    const existing = await prisma.destination.findUnique({ where: { id } });

    if (!existing) {
      return res.status(404).json({ success: false, message: 'Destination not found' });
    }

    const isFeatured = req.body.isFeatured !== undefined ? Boolean(req.body.isFeatured) : !existing.isFeatured;
    const destination = await prisma.destination.update({
      where: { id },
      data: { isFeatured, updatedById: String(req.user.id || req.user._id) }
    });

    res.status(200).json({
      success: true,
      message: `Destination featured status set to ${destination.isFeatured}`,
      data: destination
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};
