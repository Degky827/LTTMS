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

// @desc    List all defined eco-badges and criteria
// @route   GET /api/v1/eco-badges
// @access  Public
exports.getEcoBadges = async (req, res) => {
  try {
    const isAdmin = req.user && ['admin', 'super_admin'].includes(req.user.role);
    const where = isAdmin ? {} : { isActive: true };

    const badges = await prisma.ecoBadge.findMany({
      where,
      orderBy: [{ tier: 'asc' }, { name: 'asc' }]
    });

    res.status(200).json({
      success: true,
      count: badges.length,
      data: badges
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Create eco-badge definition (Admin only)
// @route   POST /api/v1/eco-badges
// @access  Private (Admin, Super Admin)
exports.createEcoBadge = async (req, res) => {
  try {
    const { name, slug: rawSlug, tier, description, criteria, icon, isActive } = req.body;
    const slug = rawSlug ? slugify(rawSlug) : slugify(name);

    const badge = await prisma.ecoBadge.create({
      data: {
        name,
        slug,
        tier: tier || 'bronze',
        description,
        criteria: criteria || [],
        icon: icon || 'leaf',
        isActive: isActive !== undefined ? Boolean(isActive) : true
      }
    });

    logger.info({
      action: 'eco_badge.create',
      badgeId: badge.id,
      name: badge.name,
      adminId: req.user.id || req.user._id
    }, 'Eco badge definition created');

    res.status(201).json({
      success: true,
      data: badge
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Get badges awarded to a specific vendor
// @route   GET /api/v1/eco-badges/vendor/:id
// @access  Public
exports.getVendorEcoBadges = async (req, res) => {
  try {
    const vendor = await prisma.vendor.findUnique({
      where: { id: String(req.params.id) },
      select: { id: true, businessName: true, ecoCertification: true, ecoBadgeTier: true, ecoBadges: true }
    });

    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor not found' });
    }

    const approvedApplications = await prisma.ecoBadgeApplication.findMany({
      where: {
        vendorId: vendor.id,
        status: 'approved'
      },
      include: { badge: true }
    });

    res.status(200).json({
      success: true,
      data: {
        vendorId: vendor.id,
        businessName: vendor.businessName,
        ecoCertification: vendor.ecoCertification,
        ecoBadgeTier: vendor.ecoBadgeTier,
        badges: approvedApplications.map(app => ({
          badge: app.badge,
          validUntil: app.validUntil,
          approvedAt: app.reviewedAt
        }))
      }
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Apply for an eco-badge
// @route   POST /api/v1/eco-badges/applications
// @access  Private (Vendor)
exports.applyForEcoBadge = async (req, res) => {
  try {
    const userId = String(req.user.id || req.user._id);
    const vendor = await prisma.vendor.findUnique({ where: { userId } });

    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor profile not found' });
    }

    const { badgeId, sustainabilityPractices, evidenceDocuments = [] } = req.body;
    const badge = await prisma.ecoBadge.findUnique({ where: { id: String(badgeId) } });
    if (!badge || !badge.isActive) {
      return res.status(404).json({ success: false, message: 'Eco badge not found or not active' });
    }

    const pendingApp = await prisma.ecoBadgeApplication.findFirst({
      where: {
        vendorId: vendor.id,
        badgeId: badge.id,
        status: { in: ['submitted', 'under_review'] }
      }
    });

    if (pendingApp) {
      return res.status(400).json({
        success: false,
        message: 'An application for this badge is already currently under review'
      });
    }

    const application = await prisma.ecoBadgeApplication.create({
      data: {
        vendorId: vendor.id,
        badgeId: badge.id,
        sustainabilityPractices: sustainabilityPractices || {},
        evidenceDocuments: Array.isArray(evidenceDocuments) ? evidenceDocuments : [],
        status: 'submitted'
      }
    });

    await prisma.ecoBadgeHistory.create({
      data: {
        vendorId: vendor.id,
        badgeId: badge.id,
        action: 'applied',
        actorId: userId,
        notes: `Applied for ${badge.name} badge with ${evidenceDocuments.length} evidence document(s)`
      }
    });

    logger.info({
      action: 'eco_badge.applied',
      applicationId: application.id,
      vendorId: vendor.id,
      badgeId: badge.id
    }, 'Vendor applied for eco-badge');

    res.status(201).json({
      success: true,
      message: 'Eco-badge application submitted for review',
      data: application
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Get current vendor's eco-badge applications
// @route   GET /api/v1/eco-badges/applications/me
// @access  Private (Vendor)
exports.getMyBadgeApplications = async (req, res) => {
  try {
    const userId = String(req.user.id || req.user._id);
    const vendor = await prisma.vendor.findUnique({ where: { userId } });

    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor profile not found' });
    }

    const [applications, history] = await Promise.all([
      prisma.ecoBadgeApplication.findMany({
        where: { vendorId: vendor.id },
        include: { badge: true },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.ecoBadgeHistory.findMany({
        where: { vendorId: vendor.id },
        include: {
          badge: true,
          actor: { select: { id: true, name: true, role: true } }
        },
        orderBy: { createdAt: 'desc' }
      })
    ]);

    res.status(200).json({
      success: true,
      data: {
        applications,
        history
      }
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    List all eco-badge applications (Admin only)
// @route   GET /api/v1/eco-badges/applications
// @access  Private (Admin, Super Admin)
exports.getAdminBadgeApplications = async (req, res) => {
  try {
    const where = req.query.status ? { status: req.query.status } : {};
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 50);
    const skip = (page - 1) * limit;

    const [total, applications] = await Promise.all([
      prisma.ecoBadgeApplication.count({ where }),
      prisma.ecoBadgeApplication.findMany({
        where,
        include: {
          vendor: { select: { id: true, businessName: true, businessType: true, location: true } },
          badge: true,
          reviewer: { select: { id: true, name: true, email: true } }
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      })
    ]);

    const totalPages = Math.max(Math.ceil(total / limit), 1);

    res.status(200).json({
      success: true,
      count: applications.length,
      total,
      page,
      totalPages,
      limit,
      data: applications
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Approve eco-badge application (Admin only)
// @route   PATCH /api/v1/eco-badges/applications/:id/approve
// @access  Private (Admin, Super Admin)
exports.approveBadgeApplication = async (req, res) => {
  try {
    const id = String(req.params.id);
    const existing = await prisma.ecoBadgeApplication.findUnique({
      where: { id },
      include: { badge: true, vendor: true }
    });

    if (!existing) {
      return res.status(404).json({ success: false, message: 'Application not found' });
    }

    const adminId = String(req.user.id || req.user._id);
    const validityMonths = req.body.validUntilMonths || 12;
    const validUntil = new Date();
    validUntil.setMonth(validUntil.getMonth() + validityMonths);

    const application = await prisma.ecoBadgeApplication.update({
      where: { id },
      data: {
        status: 'approved',
        reviewerId: adminId,
        reviewedAt: new Date(),
        validUntil
      },
      include: { badge: true, vendor: true }
    });

    const vendor = existing.vendor;
    if (vendor) {
      const currentBadges = Array.isArray(vendor.ecoBadges) ? [...vendor.ecoBadges] : [];
      if (!currentBadges.includes(existing.badgeId)) {
        currentBadges.push(existing.badgeId);
      }
      await prisma.vendor.update({
        where: { id: vendor.id },
        data: {
          ecoCertification: true,
          ...(existing.badge?.tier ? { ecoBadgeTier: existing.badge.tier } : {}),
          ecoBadges: currentBadges
        }
      });
    }

    await prisma.ecoBadgeHistory.create({
      data: {
        vendorId: existing.vendorId,
        badgeId: existing.badgeId,
        action: 'approved',
        actorId: adminId,
        notes: req.body.notes || `Eco-badge approved with validity until ${validUntil.toISOString().split('T')[0]}`
      }
    });

    logger.info({
      action: 'eco_badge.approved',
      applicationId: application.id,
      vendorId: existing.vendorId,
      badgeId: existing.badgeId,
      adminId
    }, 'Eco badge application approved by admin');

    res.status(200).json({
      success: true,
      message: 'Eco-badge application approved and badge awarded to vendor',
      data: application
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Reject eco-badge application (Admin only)
// @route   PATCH /api/v1/eco-badges/applications/:id/reject
// @access  Private (Admin, Super Admin)
exports.rejectBadgeApplication = async (req, res) => {
  try {
    const id = String(req.params.id);
    const { rejectionReason, notes } = req.body;
    if (!rejectionReason) {
      return res.status(400).json({ success: false, message: 'Rejection reason is required' });
    }

    const existing = await prisma.ecoBadgeApplication.findUnique({
      where: { id },
      include: { badge: true, vendor: true }
    });

    if (!existing) {
      return res.status(404).json({ success: false, message: 'Application not found' });
    }

    const adminId = String(req.user.id || req.user._id);
    const application = await prisma.ecoBadgeApplication.update({
      where: { id },
      data: {
        status: 'rejected',
        reviewerId: adminId,
        reviewedAt: new Date(),
        rejectionReason
      },
      include: { badge: true, vendor: true }
    });

    await prisma.ecoBadgeHistory.create({
      data: {
        vendorId: existing.vendorId,
        badgeId: existing.badgeId,
        action: 'rejected',
        actorId: adminId,
        notes: notes || rejectionReason
      }
    });

    logger.info({
      action: 'eco_badge.rejected',
      applicationId: application.id,
      vendorId: existing.vendorId,
      reason: rejectionReason,
      adminId
    }, 'Eco badge application rejected by admin');

    res.status(200).json({
      success: true,
      message: 'Eco-badge application rejected',
      data: application
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};
