const { prisma } = require('../config/database');
const authService = require('../services/authService');
const { recordAuditLog } = require('../utils/auditLogger');
const { getKycStorage, extractKycKey } = require('../storage');
const logger = require('../utils/logger');

// @desc    Export authenticated user's personal data (JSON download)
// @route   GET /api/v1/auth/me/export
// @access  Private
exports.exportMyData = async (req, res) => {
  try {
    const userId = String(req.user.id || req.user._id);

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        bio: true,
        languagePreference: true,
        isVerified: true,
        createdAt: true,
        updatedAt: true
      }
    });

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const [consents, vendorProfile, bookings, reviews, supportTickets] = await Promise.all([
      typeof prisma?.consent?.findMany === 'function'
        ? prisma.consent.findMany({ where: { userId }, orderBy: { timestamp: 'desc' } }).catch(() => [])
        : [],
      typeof prisma?.vendor?.findUnique === 'function'
        ? prisma.vendor
            .findUnique({
              where: { userId },
              include: {
                documents: {
                  select: {
                    id: true,
                    documentType: true,
                    originalFilename: true,
                    mimeType: true,
                    fileSize: true,
                    status: true,
                    createdAt: true
                  }
                }
              }
            })
            .catch(() => null)
        : null,
      typeof prisma?.booking?.findMany === 'function'
        ? prisma.booking
            .findMany({
              where: { userId },
              select: {
                id: true,
                bookingNumber: true,
                bookingDate: true,
                status: true,
                paymentStatus: true,
                totalAmount: true,
                createdAt: true
              },
              orderBy: { createdAt: 'desc' }
            })
            .catch(() => [])
        : [],
      typeof prisma?.review?.findMany === 'function'
        ? prisma.review
            .findMany({
              where: { userId },
              select: { id: true, rating: true, comment: true, createdAt: true },
              orderBy: { createdAt: 'desc' }
            })
            .catch(() => [])
        : [],
      typeof prisma?.supportTicket?.findMany === 'function'
        ? prisma.supportTicket
            .findMany({
              where: { userId },
              select: { id: true, subject: true, status: true, createdAt: true },
              orderBy: { createdAt: 'desc' }
            })
            .catch(() => [])
        : []
    ]);

    await recordAuditLog({
      actorId: userId,
      action: 'user.data.export',
      targetType: 'User',
      targetId: userId,
      req
    });

    const payload = {
      success: true,
      exportedAt: new Date().toISOString(),
      notice: 'Lake Tana Eco-Tourism Booking Marketplace — Personal Data Export (Proclamation 1321/2024)',
      user,
      consents,
      vendorProfile,
      bookings,
      reviews,
      supportTickets
    };

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="lttms-my-data-${userId}.json"`);
    res.status(200).json(payload);
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to export personal data' });
  }
};

// @desc    Submit a data deletion request for DPO / admin review
// @route   POST /api/v1/auth/me/deletion-request
// @access  Private
exports.requestAccountDeletion = async (req, res) => {
  try {
    const userId = String(req.user.id || req.user._id);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : null;

    const existingPending = await prisma.deletionRequest.findFirst({
      where: { userId, status: 'pending' }
    });

    if (existingPending) {
      return res.status(409).json({
        success: false,
        message: 'You already have a pending deletion request under review.',
        data: existingPending
      });
    }

    const requestRecord = await prisma.deletionRequest.create({
      data: {
        userId,
        reason: reason || null,
        status: 'pending'
      }
    });

    await recordAuditLog({
      actorId: userId,
      action: 'user.deletion.requested',
      targetType: 'DeletionRequest',
      targetId: requestRecord.id,
      metadata: { reason: reason || null },
      req
    });

    res.status(201).json({
      success: true,
      message: 'Your deletion request has been submitted to our Data Protection Officer for review.',
      data: requestRecord
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    List authenticated user's deletion requests
// @route   GET /api/v1/auth/me/deletion-request
// @access  Private
exports.getMyDeletionRequests = async (req, res) => {
  try {
    const userId = String(req.user.id || req.user._id);
    const requests = await prisma.deletionRequest.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 10
    });
    res.status(200).json({ success: true, data: requests });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Admin / DPO list deletion requests
// @route   GET /api/v1/admin/privacy/deletion-requests
// @access  Private (Admin, Super Admin, DPO)
exports.getAdminDeletionRequests = async (req, res) => {
  try {
    const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined;
    const where = status ? { status } : {};

    const requests = await prisma.deletionRequest.findMany({
      where,
      include: {
        user: { select: { id: true, name: true, email: true, role: true, isActive: true } },
        reviewer: { select: { id: true, name: true, role: true } }
      },
      orderBy: { createdAt: 'desc' },
      take: 100
    });

    res.status(200).json({ success: true, data: requests });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Admin / DPO approve or reject a deletion request
// @route   PUT /api/v1/admin/privacy/deletion-requests/:id
// @access  Private (Admin, Super Admin, DPO)
exports.processDeletionRequest = async (req, res) => {
  try {
    const id = String(req.params.id);
    const { decision, notes } = req.body || {};

    if (!['approved', 'rejected'].includes(decision)) {
      return res.status(400).json({
        success: false,
        message: 'Decision must be either "approved" or "rejected"'
      });
    }

    const trimmedNotes = typeof notes === 'string' ? notes.trim() : '';
    if (!trimmedNotes) {
      return res.status(400).json({
        success: false,
        message: 'Review notes are required when processing a deletion request'
      });
    }

    const existing = await prisma.deletionRequest.findUnique({
      where: { id },
      include: { user: { select: { id: true, email: true, role: true } } }
    });

    if (!existing) {
      return res.status(404).json({ success: false, message: 'Deletion request not found' });
    }

    if (existing.status !== 'pending') {
      return res.status(400).json({
        success: false,
        message: `Deletion request has already been processed (${existing.status})`
      });
    }

    const reviewerId = String(req.user.id || req.user._id);

    if (decision === 'rejected') {
      const updated = await prisma.deletionRequest.update({
        where: { id },
        data: {
          status: 'rejected',
          reviewerId,
          reviewNotes: trimmedNotes,
          reviewedAt: new Date()
        }
      });

      await recordAuditLog({
        actorId: reviewerId,
        action: 'user.deletion.rejected',
        targetType: 'DeletionRequest',
        targetId: id,
        previousState: { status: existing.status },
        newState: { status: 'rejected' },
        metadata: { targetUserId: existing.userId, notes: trimmedNotes },
        req
      });

      return res.status(200).json({ success: true, data: updated });
    }

    // Approved: delete stored KYC objects from object storage (local or S3)
    // Note: if bucket object versioning is enabled on S3, deleteObject inserts a delete marker;
    // configure a lifecycle rule to expire noncurrent versions after your retention window.
    if (typeof prisma?.vendor?.findUnique === 'function') {
      const vendor = await prisma.vendor
        .findUnique({
          where: { userId: existing.userId },
          include: { documents: true }
        })
        .catch(() => null);

      if (vendor?.documents?.length) {
        const storage = getKycStorage();
        for (const doc of vendor.documents) {
          const key = extractKycKey(doc.fileUrl);
          if (key) {
            await storage.delete(key).catch((err) => {
              logger.warn({ err: err.message, key }, 'Failed deleting KYC object during data deletion');
            });
          }
        }
        if (typeof prisma?.vendorDocument?.deleteMany === 'function') {
          await prisma.vendorDocument.deleteMany({ where: { vendorId: vendor.id } }).catch(() => {});
        }
      }
    }

    // Anonymize personal identifiers on User while preserving referential integrity for financial ledgers
    await prisma.user.update({
      where: { id: existing.userId },
      data: {
        isActive: false,
        name: 'Deleted User',
        email: `deleted_${existing.userId}@deleted.laketana.local`,
        phone: null,
        avatar: null,
        bio: null
      }
    });

    await authService.revokeAllUserTokens(existing.userId, 'data_deletion_approved');

    const updated = await prisma.deletionRequest.update({
      where: { id },
      data: {
        status: 'completed',
        reviewerId,
        reviewNotes: trimmedNotes,
        reviewedAt: new Date()
      }
    });

    await recordAuditLog({
      actorId: reviewerId,
      action: 'user.deletion.approved',
      targetType: 'DeletionRequest',
      targetId: id,
      previousState: { status: existing.status },
      newState: { status: 'completed' },
      metadata: { targetUserId: existing.userId, notes: trimmedNotes },
      req
    });

    return res.status(200).json({
      success: true,
      message: 'Deletion request approved, KYC objects removed, and personal data anonymized.',
      data: updated
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

const PRIVACY_NOTICE_VERSION = '2026-12-v2-fish-rental';
const ALLOWED_CONSENT_PURPOSES = ['kyc_processing', 'notifications_sms_telegram', 'terms_and_privacy', 'marketplace_orders'];

// @desc    Get bilingual privacy notice (marked draft pending legal review)
// @route   GET /api/v1/auth/privacy-notice
// @access  Public
exports.getPrivacyNotice = async (_req, res) => {
  return res.status(200).json({
    success: true,
    data: {
      version: PRIVACY_NOTICE_VERSION,
      isDraft: true,
      pendingLegalReview: true,
      purposes: ALLOWED_CONSENT_PURPOSES,
      notices: {
        en: {
          draftBanner: 'DRAFT NOTICE — Pending legal review against Ethiopian Proclamation No. 1321/2024.',
          title: 'Vendor KYC, Rentals, Fish Market & Personal Data Privacy Notice',
          summary:
            'We collect your phone number, business details, TIN/licence/permit numbers (encrypted at rest), owner ID type + last 4 digits, KYC document copies, rental handover/deposit records, and fish catch/order pickup details solely to verify eligibility, coordinate pickup, and prevent fraud on Lake Tana Eco-Tourism Marketplace.',
          retention:
            'Approved vendor KYC records are retained while active; rejected/abandoned applications are scheduled for retention cleanup. You may export or request deletion at any time.',
          localization: 'Production KYC data and files are hosted in-country.'
        },
        am: {
          draftBanner: 'ረቂቅ ማስታወቂያ — በኢትዮጵያ የግል መረጃ ጥበቃ አዋጅ ቁጥር 1321/2024 መሠረት የሕግ ግምገማ በመጠባበቅ ላይ።',
          title: 'የአቅራቢ KYC፣ የኪራይ፣ የዓሣ ገበያ እና የግል መረጃ ግላዊነት ማስታወቂያ',
          summary:
            'ስልክ ቁጥርዎን፣ የንግድ መረጃዎን፣ TIN/የፈቃድ ቁጥሮችን (በምስጠራ የተጠበቁ)፣ የመታወቂያ ዓይነት እና የመጨረሻ 4 አሃዞችን፣ የKYC ሰነዶችን፣ የኪራይ ርክክብ መረጃዎችን እና የዓሣ ግብይት/መውሰጃ ዝርዝሮችን የምንሰበስበው ብቁነትን ለማረጋገጥ እና ግብይትን ለማቀናጀት ብቻ ነው።',
          retention:
            'የተቀበሉ መረጃዎች በአገልግሎት ጊዜ ይቀመጣሉ፤ ውድቅ የተደረጉ ማመልከቻዎች በመደበኛ የማጽዳት መርሐግብር ይሰረዛሉ። በማንኛውም ጊዜ መረጃዎን ማውረድ ወይም መሰረዝ መጠየቅ ይችላሉ።',
          localization: 'የምርት KYC መረጃዎች እና ፋይሎች በሀገር ውስጥ ይቀመጣሉ።'
        }
      }
    }
  });
};

// @desc    Get latest consent status per purpose for authenticated user
// @route   GET /api/v1/auth/me/consents
// @access  Private
exports.getMyConsents = async (req, res) => {
  try {
    const userId = String(req.user.id || req.user._id);
    const rows = await prisma.consent.findMany({
      where: { userId },
      orderBy: { timestamp: 'desc' }
    });
    const latestByPurpose = {};
    for (const row of rows) {
      if (!latestByPurpose[row.purpose]) {
        latestByPurpose[row.purpose] = row;
      }
    }
    return res.status(200).json({
      success: true,
      data: {
        noticeVersion: PRIVACY_NOTICE_VERSION,
        consents: latestByPurpose
      }
    });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Record purpose-specific consent
// @route   POST /api/v1/auth/me/consents
// @access  Private
exports.recordConsent = async (req, res) => {
  try {
    const userId = String(req.user.id || req.user._id);
    const purpose = String(req.body?.purpose || '').trim();
    const noticeVersion = String(req.body?.noticeVersion || PRIVACY_NOTICE_VERSION).trim();
    const granted = req.body?.granted !== false;

    if (!ALLOWED_CONSENT_PURPOSES.includes(purpose)) {
      return res.status(400).json({
        success: false,
        message: `Invalid consent purpose. Allowed: ${ALLOWED_CONSENT_PURPOSES.join(', ')}`
      });
    }

    const record = await prisma.consent.create({
      data: {
        userId,
        purpose,
        noticeVersion,
        granted
      }
    });

    await recordAuditLog({
      actorId: userId,
      action: granted ? 'user.consent.granted' : 'user.consent.withdrawn',
      targetType: 'Consent',
      targetId: record.id,
      newState: { purpose, noticeVersion, granted },
      req
    });

    return res.status(201).json({ success: true, data: record });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Withdraw purpose-specific consent
// @route   POST /api/v1/auth/me/consents/withdraw
// @access  Private
exports.withdrawConsent = async (req, res) => {
  req.body = { ...(req.body || {}), granted: false };
  return exports.recordConsent(req, res);
};
