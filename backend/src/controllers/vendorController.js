const { prisma } = require('../config/database');
const path = require('path');
const { getKycStorage, extractKycKey } = require('../services/storage');
const logger = require('../utils/logger');
const sendEmail = require('../utils/email');
const { recordAuditLog } = require('../utils/auditLogger');
const { notifyVendorDecision } = require('../services/notifications/vendorNotifier');

const slugify = (text) => {
  return text
    .toString()
    .toLowerCase()
    .trim()
    .replace(/[\s\W-]+/g, '-')
    .replace(/^-+|-+$/g, '');
};

const ALLOWED_VENDOR_FIELDS = [
  'businessName', 'businessDescription', 'businessType', 'registrationNumber',
  'licenseNumber', 'tradeLicenseNumber', 'tourismLicenseNumber', 'taxId',
  'contactLanguage', 'smsNumber', 'telegramChatId',
  'logo', 'coverImage', 'gallery', 'establishedDate',
  'businessEmail', 'phone', 'altPhone', 'website', 'socialLinks', 'location',
  'address', 'city', 'region', 'zone', 'woreda', 'coordinates', 'operatingHours',
  'languages', 'servicesOffered', 'destinations', 'ecoTourismInfo', 'description',
  'licenseFile'
];

function extractVendorData(body) {
  const data = {};
  for (const field of ALLOWED_VENDOR_FIELDS) {
    if (body[field] !== undefined) data[field] = body[field];
  }
  return data;
}

// @desc    Register or create vendor business profile
// @route   POST /api/v1/vendors/profile
// @access  Private (User)
exports.registerVendor = async (req, res) => {
  try {
    const userId = String(req.user.id || req.user._id);

    const existingVendor = await prisma.vendor.findUnique({ where: { userId } });
    if (existingVendor) {
      return res.status(400).json({
        success: false,
        message: 'User already has a vendor profile'
      });
    }

    const data = extractVendorData(req.body);
    data.userId = userId;
    data.slug = slugify(data.businessName);
    data.status = 'pending';
    data.verificationStatus = 'draft';

    const vendor = await prisma.vendor.create({ data });

    await prisma.vendorVerificationHistory.create({
      data: {
        vendorId: vendor.id,
        action: 'profile_submitted',
        previousStatus: null,
        newStatus: 'pending',
        actorId: userId,
        notes: 'Initial vendor business profile created'
      }
    });

    logger.info({
      action: 'vendor.profile.create',
      vendorId: vendor.id,
      businessName: vendor.businessName,
      userId
    }, 'Vendor business profile created');

    res.status(201).json({
      success: true,
      data: vendor
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Get current authenticated vendor's own full profile
// @route   GET /api/v1/vendors/profile/me
// @access  Private (Vendor)
exports.getMyVendorProfile = async (req, res) => {
  try {
    const userId = String(req.user.id || req.user._id);
    const vendor = await prisma.vendor.findUnique({
      where: { userId },
      include: {
        user: { select: { id: true, name: true, email: true, phone: true, role: true } }
      }
    });

    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor profile not found for this user'
      });
    }

    const [documents, history] = await Promise.all([
      prisma.vendorDocument.findMany({
        where: { vendorId: vendor.id },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.vendorVerificationHistory.findMany({
        where: { vendorId: vendor.id },
        include: { actor: { select: { id: true, name: true, role: true } } },
        orderBy: { createdAt: 'desc' }
      })
    ]);

    res.status(200).json({
      success: true,
      data: {
        ...vendor,
        documents,
        verificationHistory: history
      }
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Update current vendor's permitted business information
// @route   PATCH /api/v1/vendors/profile/me
// @access  Private (Vendor)
exports.updateMyVendorProfile = async (req, res) => {
  try {
    const userId = String(req.user.id || req.user._id);
    const vendor = await prisma.vendor.findUnique({ where: { userId } });

    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: 'Vendor profile not found'
      });
    }

    const data = extractVendorData(req.body);
    if (data.businessName) {
      data.slug = slugify(data.businessName);
      const conflict = await prisma.vendor.findFirst({
        where: {
          businessName: data.businessName,
          id: { not: vendor.id }
        }
      });
      if (conflict) {
        return res.status(400).json({
          success: false,
          message: 'Business name already in use by another vendor'
        });
      }
    }

    const updated = await prisma.vendor.update({
      where: { id: vendor.id },
      data,
      include: { user: { select: { id: true, name: true, email: true, phone: true } } }
    });

    logger.info({
      action: 'vendor.profile.update',
      vendorId: vendor.id,
      userId
    }, 'Vendor updated business profile');

    res.status(200).json({
      success: true,
      data: updated
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Get all vendors (Public gets approved only; Admin gets full search/filter)
// @route   GET /api/v1/vendors
// @access  Public (Filterable for Admin)
exports.getVendors = async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 50);
    const skip = (page - 1) * limit;

    const isAdmin = req.user && ['admin', 'super_admin'].includes(req.user.role);
    const where = {};

    if (!isAdmin) {
      where.status = 'approved';
    } else {
      if (req.query.status) where.status = req.query.status;
      if (req.query.verificationStatus) where.verificationStatus = req.query.verificationStatus;
    }

    if (req.query.businessType) {
      where.businessType = req.query.businessType;
    }

    if (req.query.ecoCertification === 'true') {
      where.ecoCertification = true;
    }

    if (req.query.search) {
      const q = req.query.search.trim();
      where.OR = [
        { businessName: { contains: q, mode: 'insensitive' } },
        { location: { contains: q, mode: 'insensitive' } },
        { city: { contains: q, mode: 'insensitive' } },
        { description: { contains: q, mode: 'insensitive' } },
        { businessDescription: { contains: q, mode: 'insensitive' } }
      ];
    }

    const [total, vendors] = await Promise.all([
      prisma.vendor.count({ where }),
      prisma.vendor.findMany({
        where,
        include: {
          user: { select: { id: true, name: true, email: true, phone: true } }
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      })
    ]);

    const totalPages = Math.max(Math.ceil(total / limit), 1);

    res.status(200).json({
      success: true,
      count: vendors.length,
      total,
      page,
      totalPages,
      limit,
      data: vendors,
      pagination: {
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1
      }
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Get single vendor by id or slug
// @route   GET /api/v1/vendors/:id
// @access  Public
exports.getVendor = async (req, res) => {
  try {
    const id = String(req.params.id);
    const vendor = await prisma.vendor.findFirst({
      where: {
        OR: [
          { id },
          { slug: id.toLowerCase() }
        ]
      },
      include: {
        user: { select: { id: true, name: true, email: true, phone: true } }
      }
    });

    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor not found' });
    }

    const userId = req.user ? String(req.user.id || req.user._id) : null;
    const isOwner = Boolean(userId && vendor.userId === userId);
    const isAdmin = req.user && ['admin', 'super_admin'].includes(req.user.role);

    if (vendor.status !== 'approved' && !isOwner && !isAdmin) {
      return res.status(404).json({ success: false, message: 'Vendor not found' });
    }

    const services = await prisma.service.findMany({
      where: {
        vendorId: vendor.id,
        status: 'published'
      },
      select: {
        id: true,
        title: true,
        slug: true,
        price: true,
        currency: true,
        category: true,
        duration: true,
        rating: true,
        coverImage: true,
        images: true
      }
    });

    res.status(200).json({
      success: true,
      data: {
        ...vendor,
        services
      }
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Vendor upload KYC verification document
// @route   POST /api/v1/vendors/verification/documents
// @access  Private (Vendor)
exports.uploadVerificationDocument = async (req, res) => {
  try {
    const userId = String(req.user.id || req.user._id);
    const vendor = await prisma.vendor.findUnique({ where: { userId } });

    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor profile not found' });
    }

    const { documentType, fileUrl, originalFilename, mimeType, fileSize } = req.body;

    const document = await prisma.vendorDocument.create({
      data: {
        vendorId: vendor.id,
        documentType,
        fileUrl,
        originalFilename,
        mimeType,
        fileSize: Number(fileSize),
        status: 'submitted'
      }
    });

    await prisma.vendorVerificationHistory.create({
      data: {
        vendorId: vendor.id,
        action: 'document_submitted',
        previousStatus: vendor.verificationStatus,
        newStatus: vendor.verificationStatus,
        actorId: userId,
        notes: `Uploaded KYC document: ${documentType} (${originalFilename})`
      }
    });

    res.status(201).json({
      success: true,
      message: 'KYC document uploaded successfully',
      data: document
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Download private KYC verification document (Owner vendor or Admin/DPO only)
// @route   GET /api/v1/vendors/verification/documents/:documentId/download
// @access  Private (Owner vendor or Admin/SuperAdmin/DPO)
exports.downloadVerificationDocument = async (req, res) => {
  try {
    const documentId = String(req.params.documentId);
    const doc = await prisma.vendorDocument.findUnique({
      where: { id: documentId },
      include: { vendor: { select: { id: true, userId: true } } }
    });

    if (!doc || !doc.vendor) {
      return res.status(404).json({ success: false, message: 'Verification document not found' });
    }

    const requesterId = String(req.user.id || req.user._id);
    const isAdminOrDpo = ['admin', 'super_admin', 'dpo'].includes(req.user.role);
    const isOwner = doc.vendor.userId && doc.vendor.userId.toString() === requesterId;

    if (!isAdminOrDpo && !isOwner) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: You are not authorized to download this KYC document'
      });
    }

    const key = extractKycKey(doc.fileUrl);
    const storage = getKycStorage();
    const safeFilename = path.basename(doc.originalFilename || key).replace(/"/g, '');

    if (req.query.mode === 'url' && storage.driver === 's3') {
      const ttl = Number(process.env.S3_PRESIGN_TTL_SECONDS || 90);
      const signedUrl = await storage.getSignedUrl(key, ttl, {
        contentType: doc.mimeType,
        originalFilename: safeFilename
      });
      return res.status(200).json({
        success: true,
        url: signedUrl,
        expiresInSeconds: ttl
      });
    }

    const existsInfo = await storage.exists(key);
    if (!existsInfo.exists) {
      return res.status(404).json({
        success: false,
        message: 'Document file not found in private storage'
      });
    }

    const stream = await storage.getStream(key);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${safeFilename}"`);
    if (typeof stream.pipe === 'function') {
      return stream.pipe(res);
    }
    const chunks = [];
    for await (const chunk of stream) {
      chunks.push(chunk);
    }
    return res.send(Buffer.concat(chunks));
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, message: err.message });
  }
};

// @desc    Delete a KYC verification document and its stored object
// @route   DELETE /api/v1/vendors/verification/documents/:documentId
// @access  Private (Owner vendor or Admin/SuperAdmin/DPO)
exports.deleteVerificationDocument = async (req, res) => {
  try {
    const documentId = String(req.params.documentId);
    const doc = await prisma.vendorDocument.findUnique({
      where: { id: documentId },
      include: { vendor: { select: { id: true, userId: true } } }
    });

    if (!doc || !doc.vendor) {
      return res.status(404).json({ success: false, message: 'Verification document not found' });
    }

    const requesterId = String(req.user.id || req.user._id);
    const isAdminOrDpo = ['admin', 'super_admin', 'dpo'].includes(req.user.role);
    const isOwner = doc.vendor.userId && doc.vendor.userId.toString() === requesterId;

    if (!isAdminOrDpo && !isOwner) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: You are not authorized to delete this KYC document'
      });
    }

    const key = extractKycKey(doc.fileUrl);
    const storage = getKycStorage();
    await storage.delete(key);

    await prisma.vendorDocument.delete({ where: { id: documentId } });

    return res.status(200).json({
      success: true,
      message: 'KYC document deleted from database and object storage'
    });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Vendor view KYC verification status and document list
// @route   GET /api/v1/vendors/verification/status
// @access  Private (Vendor)
exports.getVerificationStatus = async (req, res) => {
  try {
    const userId = String(req.user.id || req.user._id);
    const vendor = await prisma.vendor.findUnique({ where: { userId } });

    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor profile not found' });
    }

    const [documents, history] = await Promise.all([
      prisma.vendorDocument.findMany({
        where: { vendorId: vendor.id },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.vendorVerificationHistory.findMany({
        where: { vendorId: vendor.id },
        include: { actor: { select: { id: true, name: true, role: true } } },
        orderBy: { createdAt: 'desc' }
      })
    ]);

    res.status(200).json({
      success: true,
      data: {
        vendorId: vendor.id,
        businessName: vendor.businessName,
        accountStatus: vendor.status,
        verificationStatus: vendor.verificationStatus,
        rejectionReason: vendor.rejectionReason,
        adminNotes: vendor.adminNotes,
        documents,
        history
      }
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Vendor submit profile and documents for verification
// @route   POST /api/v1/vendors/verification/submit
// @access  Private (Vendor)
exports.submitVerification = async (req, res) => {
  try {
    const userId = String(req.user.id || req.user._id);
    const vendor = await prisma.vendor.findUnique({ where: { userId } });

    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor profile not found' });
    }

    const documentsCount = await prisma.vendorDocument.count({ where: { vendorId: vendor.id } });
    if (documentsCount === 0) {
      return res.status(400).json({
        success: false,
        message: 'Please upload at least one verification document (e.g. business license) before submitting for review'
      });
    }

    const previousStatus = vendor.verificationStatus;
    const updated = await prisma.vendor.update({
      where: { id: vendor.id },
      data: {
        verificationStatus: 'under_review',
        status: 'under_review'
      }
    });

    await prisma.vendorVerificationHistory.create({
      data: {
        vendorId: vendor.id,
        action: 'profile_submitted',
        previousStatus,
        newStatus: 'under_review',
        actorId: userId,
        notes: 'Vendor submitted full business profile and KYC documents for administrative review'
      }
    });

    logger.info({
      action: 'vendor.verification.submit',
      vendorId: vendor.id,
      userId
    }, 'Vendor submitted profile for verification');

    res.status(200).json({
      success: true,
      message: 'Application submitted for review. An administrator will verify your credentials shortly.',
      data: updated
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Approve vendor application (Admin only)
// @route   PATCH /api/v1/vendors/:id/approve
// @access  Private (Admin, Super Admin)
exports.approveVendor = async (req, res) => {
  try {
    const id = String(req.params.id);
    const trimmedReason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';
    if (!trimmedReason) {
      return res.status(400).json({
        success: false,
        message: 'An approval reason is required'
      });
    }

    const existing = await prisma.vendor.findUnique({
      where: { id },
      include: { user: true }
    });

    if (!existing) {
      return res.status(404).json({ success: false, message: 'Vendor not found' });
    }

    const adminId = String(req.user.id || req.user._id);
    const previousStatus = existing.status;

    const vendor = await prisma.vendor.update({
      where: { id },
      data: {
        status: 'approved',
        verificationStatus: 'approved',
        approvedAt: new Date(),
        rejectionReason: null,
        reviewedById: adminId,
        reviewedAt: new Date(),
        adminNotes: req.body.notes || trimmedReason
      },
      include: { user: true }
    });

    if (vendor.user) {
      await prisma.user.update({
        where: { id: vendor.user.id },
        data: { role: 'vendor' }
      });
    }

    await prisma.vendorDocument.updateMany({
      where: { vendorId: vendor.id, status: 'submitted' },
      data: { status: 'approved', reviewerId: adminId, reviewedAt: new Date() }
    });

    await prisma.vendorVerificationHistory.create({
      data: {
        vendorId: vendor.id,
        action: 'approved',
        previousStatus,
        newStatus: 'approved',
        actorId: adminId,
        reason: trimmedReason,
        notes: req.body.notes || trimmedReason
      }
    });

    await recordAuditLog({
      actorId: adminId,
      action: 'vendor.kyc.approved',
      targetType: 'Vendor',
      targetId: vendor.id,
      previousState: { status: previousStatus, verificationStatus: existing.verificationStatus },
      newState: { status: 'approved', verificationStatus: 'approved' },
      metadata: { reason: trimmedReason },
      req
    });

    logger.info({
      action: 'vendor.approved',
      vendorId: vendor.id,
      reason: trimmedReason,
      adminId
    }, 'Vendor approved');

    if (vendor.user?.email) {
      await sendEmail({
        to: vendor.user.email,
        subject: 'Vendor Account Approved - Lake Tana Tourism',
        template: 'vendor-approved',
        context: {
          name: vendor.user.name,
          businessName: vendor.businessName,
          reason: trimmedReason,
          url: `${process.env.FRONTEND_ORIGIN || 'http://localhost:3000'}/vendor/dashboard`
        }
      }).catch(err => logger.warn({ err: err.message }, 'Failed to send approval email'));
    }

    await notifyVendorDecision({ vendor, decision: 'approved', reason: trimmedReason }).catch(() => {});

    res.status(200).json({
      success: true,
      message: 'Vendor approved successfully',
      data: vendor
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Reject vendor application (Admin only)
// @route   PATCH /api/v1/vendors/:id/reject
// @access  Private (Admin, Super Admin)
exports.rejectVendor = async (req, res) => {
  try {
    const id = String(req.params.id);
    const { reason, notes } = req.body;

    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (!trimmedReason) {
      return res.status(400).json({
        success: false,
        message: 'A rejection reason is required'
      });
    }

    const existing = await prisma.vendor.findUnique({
      where: { id },
      include: { user: true }
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Vendor not found' });
    }

    const adminId = String(req.user.id || req.user._id);
    const previousStatus = existing.status;

    const vendor = await prisma.vendor.update({
      where: { id },
      data: {
        status: 'rejected',
        verificationStatus: 'rejected',
        rejectionReason: trimmedReason,
        reviewedById: adminId,
        reviewedAt: new Date(),
        ...(notes ? { adminNotes: notes } : {})
      },
      include: { user: true }
    });

    if (vendor.user && vendor.user.role === 'vendor') {
      await prisma.user.update({
        where: { id: vendor.user.id },
        data: { role: 'tourist' }
      });
    }

    await prisma.vendorVerificationHistory.create({
      data: {
        vendorId: vendor.id,
        action: 'rejected',
        previousStatus,
        newStatus: 'rejected',
        actorId: adminId,
        reason: trimmedReason,
        notes: notes || trimmedReason
      }
    });

    await recordAuditLog({
      actorId: adminId,
      action: 'vendor.kyc.rejected',
      targetType: 'Vendor',
      targetId: vendor.id,
      previousState: { status: previousStatus, verificationStatus: existing.verificationStatus },
      newState: { status: 'rejected', verificationStatus: 'rejected' },
      metadata: { reason: trimmedReason },
      req
    });

    logger.info({
      action: 'vendor.rejected',
      vendorId: vendor.id,
      reason: trimmedReason,
      adminId
    }, 'Vendor rejected');

    if (vendor.user?.email) {
      await sendEmail({
        to: vendor.user.email,
        subject: 'Vendor Application Update - Lake Tana Tourism',
        template: 'vendor-rejected',
        context: {
          name: vendor.user.name,
          businessName: vendor.businessName,
          reason: trimmedReason
        }
      }).catch(err => logger.warn({ err: err.message }, 'Failed to send rejection email'));
    }

    await notifyVendorDecision({ vendor, decision: 'rejected', reason: trimmedReason }).catch(() => {});

    res.status(200).json({
      success: true,
      message: 'Vendor application rejected',
      data: vendor
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Suspend vendor (Admin only; hides published services)
// @route   PATCH /api/v1/vendors/:id/suspend
// @access  Private (Admin, Super Admin)
exports.suspendVendor = async (req, res) => {
  try {
    const id = String(req.params.id);
    const { reason, notes } = req.body;

    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (!trimmedReason) {
      return res.status(400).json({
        success: false,
        message: 'A suspension reason is required'
      });
    }

    const existing = await prisma.vendor.findUnique({
      where: { id },
      include: { user: true }
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Vendor not found' });
    }

    const adminId = String(req.user.id || req.user._id);
    const previousStatus = existing.status;

    const vendor = await prisma.vendor.update({
      where: { id },
      data: {
        status: 'suspended',
        suspendedReason: trimmedReason,
        suspendedAt: new Date(),
        ...(notes ? { adminNotes: notes } : {})
      },
      include: { user: true }
    });

    await prisma.service.updateMany({
      where: { vendorId: vendor.id },
      data: { availability: false }
    });

    await prisma.vendorVerificationHistory.create({
      data: {
        vendorId: vendor.id,
        action: 'suspended',
        previousStatus,
        newStatus: 'suspended',
        actorId: adminId,
        reason: trimmedReason,
        notes: notes || trimmedReason
      }
    });

    await recordAuditLog({
      actorId: adminId,
      action: 'vendor.kyc.suspended',
      targetType: 'Vendor',
      targetId: vendor.id,
      previousState: { status: previousStatus, verificationStatus: existing.verificationStatus },
      newState: { status: 'suspended', verificationStatus: existing.verificationStatus },
      metadata: { reason: trimmedReason },
      req
    });

    logger.warn({
      action: 'vendor.suspended',
      vendorId: vendor.id,
      reason: trimmedReason,
      adminId
    }, 'Vendor suspended and active services made unavailable');

    if (vendor.user?.email) {
      await sendEmail({
        to: vendor.user.email,
        subject: 'Vendor Account Suspended - Lake Tana Tourism',
        template: 'vendor-rejected',
        context: {
          name: vendor.user.name,
          businessName: vendor.businessName,
          reason: trimmedReason
        }
      }).catch(err => logger.warn({ err: err.message }, 'Failed to send suspension email'));
    }

    await notifyVendorDecision({ vendor, decision: 'suspended', reason: trimmedReason }).catch(() => {});

    res.status(200).json({
      success: true,
      message: 'Vendor suspended and public service listings deactivated',
      data: vendor
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Reactivate suspended vendor (Admin only)
// @route   PATCH /api/v1/vendors/:id/reactivate
// @access  Private (Admin, Super Admin)
exports.reactivateVendor = async (req, res) => {
  try {
    const id = String(req.params.id);
    const existing = await prisma.vendor.findUnique({
      where: { id },
      include: { user: true }
    });

    if (!existing) {
      return res.status(404).json({ success: false, message: 'Vendor not found' });
    }

    const adminId = String(req.user.id || req.user._id);
    const previousStatus = existing.status;

    const vendor = await prisma.vendor.update({
      where: { id },
      data: {
        status: 'approved',
        suspendedReason: null,
        suspendedAt: null
      },
      include: { user: true }
    });

    await prisma.service.updateMany({
      where: { vendorId: vendor.id, status: 'published' },
      data: { availability: true }
    });

    if (vendor.user) {
      await prisma.user.update({
        where: { id: vendor.user.id },
        data: { role: 'vendor' }
      });
    }

    await prisma.vendorVerificationHistory.create({
      data: {
        vendorId: vendor.id,
        action: 'reactivated',
        previousStatus,
        newStatus: 'approved',
        actorId: adminId,
        notes: req.body.notes || 'Vendor reactivated by administrator'
      }
    });

    logger.info({
      action: 'vendor.reactivated',
      vendorId: vendor.id,
      adminId
    }, 'Vendor reactivated');

    res.status(200).json({
      success: true,
      message: 'Vendor reactivated successfully and published services restored',
      data: vendor
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};
