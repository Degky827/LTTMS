const { prisma } = require('../config/database');
const { getKycStorage } = require('../storage');
const { transitionVendorStatus } = require('../services/vendorStateMachine');
const { VENDOR_STATUS, ADMIN_DECISION, OUTBOX_STATUS } = require('../constants/vendorStatuses');
const { decryptField } = require('../utils/cryptoField');
const { sanitizeDownloadFilename } = require('../utils/fileUploadSecurity');
const { recordAuditLog } = require('../utils/auditLogger');
const logger = require('../utils/logger');

const CLAIM_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_REASON_LENGTH = 500;
const UNUSUAL_VIEW_WINDOW_MS = 5 * 60 * 1000;
const UNUSUAL_VIEW_THRESHOLD = Number(process.env.ADMIN_DOC_VIEW_WARN_THRESHOLD || 30);

const adminViewTracker = new Map();

function trackAdminDocView(adminId) {
  const now = Date.now();
  const recent = (adminViewTracker.get(adminId) || []).filter((ts) => now - ts < UNUSUAL_VIEW_WINDOW_MS);
  recent.push(now);
  adminViewTracker.set(adminId, recent);
  if (recent.length >= UNUSUAL_VIEW_THRESHOLD) {
    logger.warn({ adminId, count: recent.length }, 'Unusual admin KYC document view volume detected');
  }
  return recent.length;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeReason(rawReason, { required = false } = {}) {
  const trimmed = String(rawReason || '').trim();
  if (!trimmed) {
    if (required) {
      const err = new Error('A reason is required for this decision');
      err.statusCode = 400;
      throw err;
    }
    return null;
  }
  if (trimmed.length > MAX_REASON_LENGTH) {
    const err = new Error(`Reason must not exceed ${MAX_REASON_LENGTH} characters`);
    err.statusCode = 400;
    throw err;
  }
  return escapeHtml(trimmed);
}

function maskValue(value) {
  if (!value) return null;
  const s = String(value);
  if (s.length <= 4) return '****';
  return `${'*'.repeat(s.length - 4)}${s.slice(-4)}`;
}

function safeMasked(encryptedVal, legacyPlain = null) {
  try {
    const plain = encryptedVal ? decryptField(encryptedVal) : legacyPlain;
    return plain ? maskValue(plain) : null;
  } catch {
    return null;
  }
}

function buildBilingualDecisionMessage(status, reason = null) {
  const suffixEn = reason ? ` Reason: ${reason}` : '';
  const suffixAm = reason ? ` ምክንያት፦ ${reason}` : '';

  const templates = {
    approved: {
      en: 'Your Lake Tana vendor KYC application has been approved. You can now publish listings.',
      am: 'የጣና ሐይቅ የአቅራቢነት KYC ማመልከቻዎ ጸድቋል። አሁን አገልግሎቶችን መመዝገብ ይችላሉ።'
    },
    needs_info: {
      en: `Your Lake Tana vendor KYC application needs additional information.${suffixEn}`,
      am: `የጣና ሐይቅ የአቅራቢነት KYC ማመልከቻዎ ተጨማሪ መረጃ ያስፈልገዋል።${suffixAm}`
    },
    rejected: {
      en: `Your Lake Tana vendor KYC application was not approved.${suffixEn}`,
      am: `የጣና ሐይቅ የአቅራቢነት KYC ማመልከቻዎ ውድቅ ተደርጓል።${suffixAm}`
    },
    suspended: {
      en: `Your Lake Tana vendor account has been suspended.${suffixEn}`,
      am: `የጣና ሐይቅ የአቅራቢነት መለያዎ ታግዷል።${suffixAm}`
    }
  };

  return templates[status] || {
    en: `Your KYC application status is now ${status}.${suffixEn}`,
    am: `የKYC ማመልከቻዎ ሁኔታ ${status} ሆኗል።${suffixAm}`
  };
}

/**
 * V2 listing-visibility hook called inside the suspension transaction.
 */
async function onVendorSuspended(tx, vendorId) {
  if (typeof tx?.service?.updateMany === 'function') {
    await tx.service.updateMany({
      where: { vendorId },
      data: { availability: false, status: 'suspended' }
    });
  }
}

function assertNotSelfReview(vendor, adminId) {
  if (vendor && String(vendor.userId) === String(adminId)) {
    const err = new Error('Administrators cannot review or decide on their own vendor account');
    err.statusCode = 403;
    err.code = 'SELF_REVIEW_FORBIDDEN';
    throw err;
  }
}

/**
 * GET /api/v1/admin/vendors/queue
 * Paginated, filterable queue with zero sensitive TIN/licence/ID values.
 */
async function getVerificationQueue(req, res) {
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(50, Math.max(1, Number(req.query.limit || 20)));
  const status = req.query.status ? String(req.query.status).trim() : undefined;
  const businessType = req.query.businessType ? String(req.query.businessType).trim() : undefined;

  const where = {
    ...(status ? { verificationStatus: status } : { verificationStatus: { in: ['submitted', 'under_review', 'needs_info'] } }),
    ...(businessType ? { businessType } : {})
  };

  const [total, items] = await Promise.all([
    prisma.vendor.count({ where }),
    prisma.vendor.findMany({
      where,
      orderBy: [{ submittedAt: 'asc' }, { updatedAt: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true,
        businessName: true,
        businessNameAm: true,
        businessType: true,
        location: true,
        subCity: true,
        verificationStatus: true,
        status: true,
        reviewedById: true,
        claimedAt: true,
        submittedAt: true,
        createdAt: true,
        updatedAt: true
      }
    })
  ]);

  return res.status(200).json({
    success: true,
    data: items,
    meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 }
  });
}

/**
 * GET /api/v1/admin/vendors/:id/kyc
 * Detailed admin KYC view with masked sensitive fields by default.
 */
async function getVendorKycDetail(req, res) {
  const vendorId = String(req.params.id);
  const vendor = await prisma.vendor.findUnique({
    where: { id: vendorId },
    include: {
      documents: { orderBy: [{ documentType: 'asc' }, { version: 'desc' }] },
      verificationHistory: { orderBy: { createdAt: 'desc' }, take: 30 }
    }
  });

  if (!vendor) {
    return res.status(404).json({ success: false, message: 'Vendor application not found' });
  }

  return res.status(200).json({
    success: true,
    data: {
      id: vendor.id,
      userId: vendor.userId,
      businessName: vendor.businessName,
      businessNameAm: vendor.businessNameAm,
      businessType: vendor.businessType,
      location: vendor.location,
      subCity: vendor.subCity,
      kebele: vendor.kebele,
      lakeArea: vendor.lakeArea,
      verificationStatus: vendor.verificationStatus,
      status: vendor.status,
      reviewedById: vendor.reviewedById,
      claimedAt: vendor.claimedAt,
      submittedAt: vendor.submittedAt,
      rejectionReason: vendor.rejectionReason,
      suspendedReason: vendor.suspendedReason,
      tinMasked: safeMasked(vendor.tinNumberEncrypted, vendor.taxId),
      tradeLicenseMasked: safeMasked(vendor.tradeLicenseEncrypted, vendor.tradeLicenseNumber),
      tourismLicenseMasked: safeMasked(vendor.tourismLicenseEncrypted, vendor.tourismLicenseNumber),
      ownerIdType: vendor.ownerIdType,
      ownerIdLast4: vendor.ownerIdLast4,
      requiredDocsSnapshot: vendor.requiredDocsSnapshot,
      documents: (vendor.documents || []).map((d) => ({
        id: d.id,
        documentType: d.documentType,
        documentGroupId: d.documentGroupId,
        version: d.version,
        isCurrent: d.isCurrent,
        retiredAt: d.retiredAt,
        originalFilename: sanitizeDownloadFilename(d.originalFilename),
        mimeType: d.mimeType,
        fileSize: d.fileSize,
        documentNumberMasked: safeMasked(d.documentNumberEncrypted),
        issuingAuthority: d.issuingAuthority,
        issueDateGregorian: d.issueDateGregorian,
        expiryDateGregorian: d.expiryDateGregorian,
        issueDateEt: d.issueDateEt,
        expiryDateEt: d.expiryDateEt,
        checklist: d.checklist,
        status: d.status,
        rejectionReason: d.rejectionReason,
        createdAt: d.createdAt
      })),
      history: vendor.verificationHistory || []
    }
  });
}

/**
 * POST /api/v1/admin/vendors/:id/claim
 * Claims a submitted (or expired-claim under_review) application with row locking and AuditLog.
 */
async function claimVendorApplication(req, res) {
  try {
    const vendorId = String(req.params.id);
    const adminId = String(req.user.id || req.user._id);

    const updated = await prisma.$transaction(async (tx) => {
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id FROM vendors WHERE id = ${vendorId} FOR UPDATE`;
      }

      const vendor = await tx.vendor.findUnique({ where: { id: vendorId } });
      if (!vendor) {
        const err = new Error('Vendor application not found');
        err.statusCode = 404;
        throw err;
      }

      assertNotSelfReview(vendor, adminId);

      const currentStatus = String(vendor.verificationStatus || 'draft').toLowerCase();
      if (!['submitted', 'under_review'].includes(currentStatus)) {
        const err = new Error(`Cannot claim application in status '${currentStatus}'`);
        err.statusCode = 409;
        throw err;
      }

      if (currentStatus === 'under_review' && vendor.reviewedById && String(vendor.reviewedById) !== adminId) {
        const claimedTime = vendor.claimedAt ? new Date(vendor.claimedAt).getTime() : 0;
        const isExpired = !claimedTime || Date.now() - claimedTime > CLAIM_TTL_MS;
        if (!isExpired) {
          const err = new Error('Application is currently claimed by another reviewer');
          err.statusCode = 409;
          err.code = 'ALREADY_CLAIMED';
          throw err;
        }
      }

      const now = new Date();
      const saved = await tx.vendor.update({
        where: { id: vendorId },
        data: {
          verificationStatus: 'under_review',
          reviewedById: adminId,
          claimedAt: now
        }
      });

      await tx.auditLog.create({
        data: {
          actorId: adminId,
          action: 'admin.kyc.claimed',
          targetType: 'Vendor',
          targetId: vendorId,
          previousState: { verificationStatus: currentStatus, reviewedById: vendor.reviewedById },
          newState: { verificationStatus: 'under_review', reviewedById: adminId },
          ipAddress: req.ip,
          userAgent: req.headers['user-agent']
        }
      });

      return saved;
    });

    return res.status(200).json({
      success: true,
      data: {
        id: updated.id,
        verificationStatus: updated.verificationStatus,
        reviewedById: updated.reviewedById,
        claimedAt: updated.claimedAt
      }
    });
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, code: err.code, message: err.message });
  }
}

/**
 * POST /api/v1/admin/vendors/:id/release
 * Releases an under_review claim back to submitted and writes AuditLog.
 */
async function releaseVendorApplication(req, res) {
  try {
    const vendorId = String(req.params.id);
    const adminId = String(req.user.id || req.user._id);
    const isSuperAdmin = req.user.role === 'super_admin';

    const result = await transitionVendorStatus({
      vendorId,
      targetStatus: VENDOR_STATUS.SUBMITTED,
      actorId: adminId,
      action: 'admin.kyc.released',
      allowClaimRelease: true,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      extraVendorData: { reviewedById: null, claimedAt: null },
      beforeValidate: async (_tx, vendor) => {
        if (vendor.reviewedById && String(vendor.reviewedById) !== adminId && !isSuperAdmin) {
          const err = new Error('Only the claiming reviewer or a super_admin can release this claim');
          err.statusCode = 403;
          throw err;
        }
      }
    });

    return res.status(200).json({
      success: true,
      data: {
        id: result.vendor.id,
        verificationStatus: result.vendor.verificationStatus,
        reviewedById: result.vendor.reviewedById
      }
    });
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, code: err.code, message: err.message });
  }
}

/**
 * POST /api/v1/admin/vendors/:id/reveal
 * Decrypts one sensitive field on demand and writes an AuditLog entry.
 */
async function revealVendorSensitiveField(req, res) {
  const vendorId = String(req.params.id);
  const adminId = String(req.user.id || req.user._id);
  const field = String(req.body?.field || '').trim();
  const documentId = req.body?.documentId ? String(req.body.documentId).trim() : null;

  const allowedFields = ['tinNumber', 'tradeLicenseNumber', 'tourismLicenseNumber', 'documentNumber'];
  if (!allowedFields.includes(field)) {
    return res.status(400).json({ success: false, message: 'Invalid field requested for reveal' });
  }

  const vendor = await prisma.vendor.findUnique({ where: { id: vendorId } });
  if (!vendor) {
    return res.status(404).json({ success: false, message: 'Vendor application not found' });
  }

  let revealedValue = null;
  if (field === 'tinNumber') {
    revealedValue = vendor.tinNumberEncrypted ? decryptField(vendor.tinNumberEncrypted) : vendor.taxId;
  } else if (field === 'tradeLicenseNumber') {
    revealedValue = vendor.tradeLicenseEncrypted
      ? decryptField(vendor.tradeLicenseEncrypted)
      : vendor.tradeLicenseNumber;
  } else if (field === 'tourismLicenseNumber') {
    revealedValue = vendor.tourismLicenseEncrypted
      ? decryptField(vendor.tourismLicenseEncrypted)
      : vendor.tourismLicenseNumber;
  } else if (field === 'documentNumber') {
    if (!documentId) {
      return res.status(400).json({ success: false, message: 'documentId is required to reveal documentNumber' });
    }
    const doc = await prisma.vendorDocument.findUnique({ where: { id: documentId } });
    if (!doc || String(doc.vendorId) !== vendorId) {
      return res.status(404).json({ success: false, message: 'Document not found for this vendor' });
    }
    revealedValue = doc.documentNumberEncrypted ? decryptField(doc.documentNumberEncrypted) : null;
  }

  await recordAuditLog({
    actorId: adminId,
    action: 'admin.kyc.field_revealed',
    targetType: documentId ? 'VendorDocument' : 'Vendor',
    targetId: documentId || vendorId,
    metadata: { field, vendorId },
    ipAddress: req.ip,
    userAgent: req.headers['user-agent']
  });

  return res.status(200).json({
    success: true,
    data: { field, value: revealedValue }
  });
}

/**
 * GET /api/v1/admin/vendors/:id/documents/:docId/view
 * Streams KYC document to admin with nosniff + AuditLog + unusual-volume warning.
 */
async function viewVendorKycDocument(req, res) {
  try {
    const vendorId = String(req.params.id);
    const docId = String(req.params.docId);
    const adminId = String(req.user.id || req.user._id);

    const doc = await prisma.vendorDocument.findUnique({ where: { id: docId } });
    if (!doc || String(doc.vendorId) !== vendorId) {
      return res.status(404).json({ success: false, message: 'KYC document not found for this vendor' });
    }

    trackAdminDocView(adminId);

    const storage = getKycStorage();
    const key = String(doc.fileUrl || '').replace(/^kyc:\/\//, '');
    const stream = await storage.getStream(key);

    await recordAuditLog({
      actorId: adminId,
      action: 'admin.kyc_document.viewed',
      targetType: 'VendorDocument',
      targetId: doc.id,
      metadata: { vendorId, version: doc.version },
      ipAddress: req.ip,
      userAgent: req.headers['user-agent']
    });

    const safeName = sanitizeDownloadFilename(doc.originalFilename, `kyc-${doc.id}`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);

    if (typeof stream.pipe === 'function') {
      return stream.pipe(res);
    }
    const chunks = [];
    for await (const chunk of stream) {
      chunks.push(chunk);
    }
    return res.send(Buffer.concat(chunks));
  } catch (err) {
    return res.status(err.statusCode || 404).json({ success: false, message: err.message });
  }
}

/**
 * PATCH /api/v1/admin/vendors/:id/documents/:docId/check
 * Saves version-scoped 4-point checklist; can flag needs_reupload or promote pending_review doc.
 */
async function checkVendorDocument(req, res) {
  try {
    const vendorId = String(req.params.id);
    const docId = String(req.params.docId);
    const adminId = String(req.user.id || req.user._id);

    const vendor = await prisma.vendor.findUnique({ where: { id: vendorId } });
    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor application not found' });
    }
    assertNotSelfReview(vendor, adminId);

    const doc = await prisma.vendorDocument.findUnique({ where: { id: docId } });
    if (!doc || String(doc.vendorId) !== vendorId) {
      return res.status(404).json({ success: false, message: 'KYC document not found for this vendor' });
    }

    const rawChecklist = req.body?.checklist || {};
    const checklist = {
      valid: Boolean(rawChecklist.valid),
      nameMatches: Boolean(rawChecklist.nameMatches),
      notExpired: Boolean(rawChecklist.notExpired),
      numberRecorded: Boolean(rawChecklist.numberRecorded)
    };

    const nextDocStatus = req.body?.status ? String(req.body.status).trim() : doc.status;
    if (!['submitted', 'pending_review', 'approved', 'needs_reupload', 'rejected'].includes(nextDocStatus)) {
      return res.status(400).json({ success: false, message: 'Invalid document status' });
    }

    const reason = sanitizeReason(req.body?.reason, {
      required: ['needs_reupload', 'rejected'].includes(nextDocStatus)
    });

    const updatedDoc = await prisma.$transaction(async (tx) => {
      // Promoting a pending_review replacement on an approved vendor retires the previous current version
      const promoteReplacement = doc.status === 'pending_review' && nextDocStatus === 'approved';
      if (promoteReplacement) {
        await tx.vendorDocument.updateMany({
          where: { vendorId, documentType: doc.documentType, isCurrent: true, id: { not: doc.id } },
          data: { isCurrent: false, retiredAt: new Date() }
        });
      }

      const saved = await tx.vendorDocument.update({
        where: { id: doc.id },
        data: {
          checklist,
          status: nextDocStatus,
          ...(promoteReplacement ? { isCurrent: true } : {}),
          ...(reason !== null ? { rejectionReason: reason } : {}),
          reviewerId: adminId,
          reviewedAt: new Date()
        }
      });

      await tx.auditLog.create({
        data: {
          actorId: adminId,
          action: 'admin.kyc_document.checked',
          targetType: 'VendorDocument',
          targetId: doc.id,
          previousState: { status: doc.status, checklist: doc.checklist, isCurrent: doc.isCurrent },
          newState: { status: saved.status, checklist, isCurrent: saved.isCurrent, version: doc.version },
          ipAddress: req.ip,
          userAgent: req.headers['user-agent']
        }
      });

      return saved;
    });

    return res.status(200).json({ success: true, data: updatedDoc });
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, code: err.code, message: err.message });
  }
}

/**
 * POST /api/v1/admin/vendors/:id/decision
 * Atomically transitions vendor status, enforces checklist/expiry gate on approve,
 * prevents self-review, runs suspension hook, and writes transactional outbox notification.
 */
async function decideVendorApplication(req, res) {
  try {
    const vendorId = String(req.params.id);
    const adminId = String(req.user.id || req.user._id);
    const decision = String(req.body?.decision || '').trim().toLowerCase();

    const decisionToStatus = {
      [ADMIN_DECISION.APPROVE]: VENDOR_STATUS.APPROVED,
      [ADMIN_DECISION.NEEDS_INFO]: VENDOR_STATUS.NEEDS_INFO,
      [ADMIN_DECISION.REJECT]: VENDOR_STATUS.REJECTED,
      [ADMIN_DECISION.SUSPEND]: VENDOR_STATUS.SUSPENDED
    };

    const targetStatus = decisionToStatus[decision];
    if (!targetStatus) {
      return res.status(400).json({ success: false, message: 'Invalid decision. Use approve, needs_info, reject, or suspend.' });
    }

    const reason = sanitizeReason(req.body?.reason, {
      required: ['needs_info', 'rejected', 'suspended'].includes(targetStatus)
    });

    const extraVendorData = {
      reviewedById: adminId,
      reviewedAt: new Date(),
      claimedAt: null,
      ...(targetStatus === 'approved' ? { status: 'approved', approvedAt: new Date(), rejectionReason: null } : {}),
      ...(targetStatus === 'rejected' ? { status: 'rejected', rejectionReason: reason } : {}),
      ...(targetStatus === 'needs_info' ? { status: 'pending', rejectionReason: reason } : {}),
      ...(targetStatus === 'suspended' ? { status: 'suspended', suspendedAt: new Date(), suspendedReason: reason } : {})
    };

    const result = await transitionVendorStatus({
      vendorId,
      targetStatus,
      actorId: adminId,
      action: `admin.kyc.${decision}`,
      reason,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      extraVendorData,
      beforeValidate: async (tx, lockedVendor) => {
        assertNotSelfReview(lockedVendor, adminId);

        if (targetStatus === 'approved') {
          let requiredReqs = Array.isArray(lockedVendor.requiredDocsSnapshot)
            ? lockedVendor.requiredDocsSnapshot.filter((r) => r.isRequired)
            : null;

          if (!requiredReqs) {
            const cat = await tx.category.findUnique({
              where: { slug: lockedVendor.businessType },
              include: { documentRequirements: { where: { isActive: true } } }
            });
            requiredReqs = (cat?.documentRequirements || []).filter((r) => r.isRequired);
          }

          const currentDocs = await tx.vendorDocument.findMany({
            where: { vendorId: lockedVendor.id, isCurrent: true }
          });

          const now = new Date();
          for (const reqItem of requiredReqs) {
            const doc = currentDocs.find((d) => d.documentType === reqItem.documentType);
            if (!doc) {
              const err = new Error(`Cannot approve: missing required document '${reqItem.documentType}'`);
              err.statusCode = 400;
              throw err;
            }
            if (reqItem.requiresExpiry && (!doc.expiryDateGregorian || new Date(doc.expiryDateGregorian) <= now)) {
              const err = new Error(`Cannot approve: required document '${reqItem.documentType}' is expired`);
              err.statusCode = 400;
              throw err;
            }
            const chk = doc.checklist || {};
            if (!chk.valid || !chk.nameMatches || !chk.notExpired || !chk.numberRecorded) {
              const err = new Error(
                `Cannot approve: checklist incomplete for current version of '${reqItem.documentType}'`
              );
              err.statusCode = 400;
              throw err;
            }
          }
        }

        if (targetStatus === 'suspended') {
          await onVendorSuspended(tx, lockedVendor.id);
        }

        // Transactional outbox notification (written in same transaction, no admin identity or PII)
        const bilingual = buildBilingualDecisionMessage(targetStatus, reason);
        await tx.notification.create({
          data: {
            recipientId: lockedVendor.userId,
            recipientRole: 'vendor',
            senderId: null,
            type: 'vendor_kyc_status',
            title: `KYC Status: ${targetStatus.toUpperCase()}`,
            message: bilingual.en,
            channel: lockedVendor.preferredChannel || 'sms',
            deliveryStatus: OUTBOX_STATUS.PENDING,
            payload: {
              status: targetStatus,
              reason: reason || null,
              en: bilingual.en,
              am: bilingual.am
            },
            relatedResource: { resourceType: 'Vendor', resourceId: lockedVendor.id }
          }
        });
      }
    });

    return res.status(200).json({
      success: true,
      data: {
        id: result.vendor.id,
        verificationStatus: result.vendor.verificationStatus,
        status: result.vendor.status
      }
    });
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, code: err.code, message: err.message });
  }
}

/**
 * Admin CRUD for CategoryDocumentRequirement (soft-deactivate only, audited).
 */
async function listCategoryMatrix(req, res) {
  const categoryId = String(req.params.id);
  const items = await prisma.categoryDocumentRequirement.findMany({
    where: { categoryId },
    orderBy: { displayOrder: 'asc' }
  });
  return res.status(200).json({ success: true, data: items });
}

async function createCategoryRequirement(req, res) {
  const categoryId = String(req.params.id);
  const adminId = String(req.user.id || req.user._id);
  const body = req.body || {};

  const created = await prisma.$transaction(async (tx) => {
    const reqRow = await tx.categoryDocumentRequirement.create({
      data: {
        categoryId,
        documentType: String(body.documentType).trim(),
        labelEn: String(body.labelEn).trim(),
        labelAm: String(body.labelAm || body.labelEn).trim(),
        descriptionEn: body.descriptionEn ? String(body.descriptionEn).trim() : null,
        descriptionAm: body.descriptionAm ? String(body.descriptionAm).trim() : null,
        isRequired: body.isRequired !== false,
        requiresExpiry: body.requiresExpiry !== false,
        isProvisional: body.isProvisional !== undefined ? Boolean(body.isProvisional) : true,
        isActive: true,
        displayOrder: Number(body.displayOrder || 0)
      }
    });

    await tx.auditLog.create({
      data: {
        actorId: adminId,
        action: 'admin.kyc_matrix.created',
        targetType: 'CategoryDocumentRequirement',
        targetId: reqRow.id,
        newState: reqRow,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent']
      }
    });

    return reqRow;
  });

  return res.status(201).json({ success: true, data: created });
}

async function updateCategoryRequirement(req, res) {
  const reqId = String(req.params.reqId);
  const adminId = String(req.user.id || req.user._id);
  const existing = await prisma.categoryDocumentRequirement.findUnique({ where: { id: reqId } });
  if (!existing) {
    return res.status(404).json({ success: false, message: 'Requirement not found' });
  }

  const body = req.body || {};
  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.categoryDocumentRequirement.update({
      where: { id: reqId },
      data: {
        ...(body.labelEn !== undefined ? { labelEn: String(body.labelEn).trim() } : {}),
        ...(body.labelAm !== undefined ? { labelAm: String(body.labelAm).trim() } : {}),
        ...(body.isRequired !== undefined ? { isRequired: Boolean(body.isRequired) } : {}),
        ...(body.requiresExpiry !== undefined ? { requiresExpiry: Boolean(body.requiresExpiry) } : {}),
        ...(body.isProvisional !== undefined ? { isProvisional: Boolean(body.isProvisional) } : {}),
        ...(body.isActive !== undefined ? { isActive: Boolean(body.isActive) } : {}),
        ...(body.displayOrder !== undefined ? { displayOrder: Number(body.displayOrder) } : {})
      }
    });

    await tx.auditLog.create({
      data: {
        actorId: adminId,
        action: 'admin.kyc_matrix.updated',
        targetType: 'CategoryDocumentRequirement',
        targetId: reqId,
        previousState: existing,
        newState: row,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent']
      }
    });

    return row;
  });

  return res.status(200).json({ success: true, data: updated });
}

async function deactivateCategoryRequirement(req, res) {
  const reqId = String(req.params.reqId);
  const adminId = String(req.user.id || req.user._id);
  const existing = await prisma.categoryDocumentRequirement.findUnique({ where: { id: reqId } });
  if (!existing) {
    return res.status(404).json({ success: false, message: 'Requirement not found' });
  }

  const deactivated = await prisma.$transaction(async (tx) => {
    const row = await tx.categoryDocumentRequirement.update({
      where: { id: reqId },
      data: { isActive: false }
    });

    await tx.auditLog.create({
      data: {
        actorId: adminId,
        action: 'admin.kyc_matrix.deactivated',
        targetType: 'CategoryDocumentRequirement',
        targetId: reqId,
        previousState: { isActive: existing.isActive },
        newState: { isActive: false },
        ipAddress: req.ip,
        userAgent: req.headers['user-agent']
      }
    });

    return row;
  });

  return res.status(200).json({ success: true, data: deactivated });
}

module.exports = {
  getVerificationQueue,
  getVendorKycDetail,
  claimVendorApplication,
  releaseVendorApplication,
  revealVendorSensitiveField,
  viewVendorKycDocument,
  checkVendorDocument,
  decideVendorApplication,
  listCategoryMatrix,
  createCategoryRequirement,
  updateCategoryRequirement,
  deactivateCategoryRequirement,
  onVendorSuspended,
  buildBilingualDecisionMessage,
  CLAIM_TTL_MS
};
