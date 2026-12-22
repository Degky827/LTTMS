const crypto = require('crypto');
const multer = require('multer');
const { prisma } = require('../config/database');
const { getKycStorage } = require('../storage');
const { transitionVendorStatus } = require('../services/vendorStateMachine');
const { encryptField, decryptField, blindIndex, extractIdLast4 } = require('../utils/cryptoField');
const { normalizeEthiopianPhone, isValidEthiopianTin, isValidLooseLicence } = require('../utils/ethiopianPhone');
const { parseEthiopianDateString, gregorianToEthiopian } = require('../utils/ethiopianCalendar');
const {
  detectFileTypeByMagicBytes,
  stripImageMetadata,
  scanBufferForViruses,
  generateSafeRandomFilename,
  sanitizeDownloadFilename,
  MAX_UPLOAD_BYTES
} = require('../utils/fileUploadSecurity');
const { recordAuditLog } = require('../utils/auditLogger');

const MAX_VENDOR_DOC_COUNT = Number(process.env.MAX_VENDOR_DOC_COUNT || 25);
const MAX_VENDOR_STORAGE_BYTES = Number(process.env.MAX_VENDOR_STORAGE_BYTES || 50 * 1024 * 1024);
const GENERIC_DUPLICATE_MESSAGE =
  'Unable to save application details. Please verify your registration numbers and try again.';

const kycMulter = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES }
});

function maskSensitive(value) {
  if (!value) return null;
  const s = String(value);
  if (s.length <= 4) return '****';
  return `${'*'.repeat(s.length - 4)}${s.slice(-4)}`;
}

function safeDecryptAndMask(encryptedVal, legacyPlainVal = null) {
  try {
    const plain = encryptedVal ? decryptField(encryptedVal) : legacyPlainVal;
    return plain ? maskSensitive(plain) : null;
  } catch {
    return null;
  }
}

async function hasActiveKycConsent(userId) {
  const latest = await prisma.consent.findFirst({
    where: {
      userId,
      purpose: { in: ['kyc_processing', 'terms_and_privacy'] }
    },
    orderBy: { timestamp: 'desc' }
  });
  return Boolean(latest && latest.granted === true);
}

async function requireVerifiedPhoneAndConsent(userId, { requireConsent = true } = {}) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) {
    const err = new Error('User not found');
    err.statusCode = 404;
    throw err;
  }
  if (user.phoneVerified !== true && user.isVerified !== true) {
    const err = new Error('Phone number (OTP) or email verification is required before vendor onboarding');
    err.statusCode = 403;
    err.code = 'PHONE_NOT_VERIFIED';
    throw err;
  }
  if (requireConsent) {
    const consentOk = await hasActiveKycConsent(userId);
    if (!consentOk) {
      const err = new Error('Explicit KYC data-processing consent is required before uploading or submitting');
      err.statusCode = 403;
      err.code = 'CONSENT_REQUIRED';
      throw err;
    }
  }
  return user;
}

function formatMaskedVendor(vendor) {
  return {
    id: vendor.id,
    businessName: vendor.businessName,
    businessNameAm: vendor.businessNameAm,
    businessType: vendor.businessType,
    vendorType: vendor.vendorType || 'general',
    location: vendor.location,
    subCity: vendor.subCity,
    kebele: vendor.kebele,
    lakeArea: vendor.lakeArea,
    phone: vendor.phone,
    contactLanguage: vendor.contactLanguage,
    preferredChannel: vendor.preferredChannel,
    verificationStatus: vendor.verificationStatus,
    status: vendor.status,
    tinMasked: safeDecryptAndMask(vendor.tinNumberEncrypted, vendor.taxId),
    tradeLicenseMasked: safeDecryptAndMask(vendor.tradeLicenseEncrypted, vendor.tradeLicenseNumber),
    tourismLicenseMasked: safeDecryptAndMask(vendor.tourismLicenseEncrypted, vendor.tourismLicenseNumber),
    ownerIdType: vendor.ownerIdType,
    ownerIdLast4: vendor.ownerIdLast4,
    submittedAt: vendor.submittedAt,
    rejectionReason: vendor.rejectionReason,
    suspendedReason: vendor.suspendedReason,
    updatedAt: vendor.updatedAt
  };
}

function formatMaskedDocument(doc) {
  return {
    id: doc.id,
    documentType: doc.documentType,
    documentGroupId: doc.documentGroupId,
    version: doc.version,
    isCurrent: doc.isCurrent,
    retiredAt: doc.retiredAt,
    originalFilename: sanitizeDownloadFilename(doc.originalFilename),
    mimeType: doc.mimeType,
    fileSize: doc.fileSize,
    documentNumberMasked: safeDecryptAndMask(doc.documentNumberEncrypted),
    issuingAuthority: doc.issuingAuthority,
    issueDateGregorian: doc.issueDateGregorian,
    expiryDateGregorian: doc.expiryDateGregorian,
    issueDateEt: doc.issueDateEt,
    expiryDateEt: doc.expiryDateEt,
    status: doc.status,
    rejectionReason: doc.rejectionReason,
    createdAt: doc.createdAt
  };
}

/**
 * GET /api/v1/categories/requirements
 * Returns active categories and their configurable KYC document requirements.
 */
async function getCategoryRequirements(req, res) {
  const categories = await prisma.category.findMany({
    where: { isActive: true },
    orderBy: { displayOrder: 'asc' },
    include: {
      documentRequirements: {
        where: { isActive: true },
        orderBy: { displayOrder: 'asc' }
      }
    }
  });

  return res.status(200).json({
    success: true,
    data: categories
  });
}

/**
 * GET /api/v1/vendors/me/application
 */
async function getMyApplication(req, res) {
  const userId = String(req.user.id || req.user._id);
  const vendor = await prisma.vendor.findUnique({
    where: { userId },
    include: {
      documents: { orderBy: [{ documentType: 'asc' }, { version: 'desc' }] },
      permits: { orderBy: { createdAt: 'desc' } },
      verificationHistory: { orderBy: { createdAt: 'desc' }, take: 20 }
    }
  });

  if (!vendor) {
    return res.status(200).json({
      success: true,
      data: { vendor: null, documents: [], permits: [], requirements: [], history: [] }
    });
  }

  const category = await prisma.category.findUnique({
    where: { slug: vendor.businessType },
    include: { documentRequirements: { orderBy: { displayOrder: 'asc' } } }
  });

  return res.status(200).json({
    success: true,
    data: {
      vendor: formatMaskedVendor(vendor),
      documents: vendor.documents.map(formatMaskedDocument),
      permits: vendor.permits || [],
      requirements: category?.documentRequirements || [],
      history: vendor.verificationHistory
    }
  });
}

/**
 * PUT /api/v1/vendors/me/draft
 * Create or update vendor draft with edit locks, encryption, ID minimization, and blind-index duplicate checks.
 */
async function upsertMyDraft(req, res) {
  try {
    const userId = String(req.user.id || req.user._id);
    await requireVerifiedPhoneAndConsent(userId, { requireConsent: true });

    const existing = await prisma.vendor.findUnique({ where: { userId } });
    const status = String(existing?.verificationStatus || 'draft').toLowerCase();

    if (existing && ['submitted', 'under_review'].includes(status)) {
      return res.status(409).json({
        success: false,
        message: 'Application is currently under review and read-only. Withdraw it first to make edits.'
      });
    }

    if (existing && status === 'suspended') {
      return res.status(409).json({
        success: false,
        message: 'Suspended applications can only upload renewed documents.'
      });
    }

    const body = req.body || {};

    if (existing && status === 'approved') {
      const identityKeys = [
        'businessName',
        'businessNameAm',
        'businessType',
        'tinNumber',
        'tradeLicenseNumber',
        'tourismLicenseNumber',
        'ownerIdType',
        'ownerIdNumber'
      ];
      const attemptedIdentityEdit = identityKeys.some((k) => body[k] !== undefined);
      if (attemptedIdentityEdit) {
        return res.status(409).json({
          success: false,
          message: 'Identity and licence fields are locked for approved vendors.'
        });
      }
    }

    // Validate & prepare sensitive fields
    let tinEncrypted;
    let tinIdx;
    if (body.tinNumber !== undefined) {
      if (!isValidEthiopianTin(body.tinNumber)) {
        return res.status(400).json({ success: false, message: 'TIN must be a 10-digit number' });
      }
      tinEncrypted = encryptField(body.tinNumber);
      tinIdx = blindIndex(body.tinNumber);
    }

    let tradeEncrypted;
    let tradeIdx;
    if (body.tradeLicenseNumber !== undefined && String(body.tradeLicenseNumber).trim() !== '') {
      if (!isValidLooseLicence(body.tradeLicenseNumber)) {
        return res.status(400).json({ success: false, message: 'Trade licence number must be 3-64 printable characters' });
      }
      tradeEncrypted = encryptField(body.tradeLicenseNumber);
      tradeIdx = blindIndex(body.tradeLicenseNumber);
    }

    let tourismEncrypted;
    let tourismIdx;
    if (body.tourismLicenseNumber !== undefined && String(body.tourismLicenseNumber).trim() !== '') {
      if (!isValidLooseLicence(body.tourismLicenseNumber)) {
        return res.status(400).json({ success: false, message: 'Tourism licence number must be 3-64 printable characters' });
      }
      tourismEncrypted = encryptField(body.tourismLicenseNumber);
      tourismIdx = blindIndex(body.tourismLicenseNumber);
    }

    // Duplicate blind-index check ignoring the vendor's own record
    const dupConditions = [];
    if (tinIdx) dupConditions.push({ tinBlindIndex: tinIdx });
    if (tradeIdx) dupConditions.push({ tradeLicenseBlindIndex: tradeIdx });
    if (tourismIdx) dupConditions.push({ tourismLicenseBlindIndex: tourismIdx });

    if (dupConditions.length > 0) {
      const duplicate = await prisma.vendor.findFirst({
        where: {
          ...(existing ? { id: { not: existing.id } } : {}),
          OR: dupConditions
        },
        select: { id: true }
      });
      if (duplicate) {
        return res.status(409).json({ success: false, message: GENERIC_DUPLICATE_MESSAGE });
      }
    }

    const normalizedPhone = body.phone ? normalizeEthiopianPhone(body.phone) : undefined;
    if (body.phone && !normalizedPhone) {
      return res.status(400).json({ success: false, message: 'Valid Ethiopian phone number (+251 9xx/7xx) is required' });
    }

    const ownerIdLast4 =
      body.ownerIdNumber !== undefined
        ? extractIdLast4(body.ownerIdNumber)
        : body.ownerIdLast4 !== undefined
          ? extractIdLast4(body.ownerIdLast4)
          : undefined;

    const updateData = {
      ...(body.businessName !== undefined ? { businessName: String(body.businessName).trim() } : {}),
      ...(body.businessNameAm !== undefined ? { businessNameAm: String(body.businessNameAm).trim() } : {}),
      ...(body.businessType !== undefined ? { businessType: String(body.businessType).trim() } : {}),
      ...(body.location !== undefined ? { location: String(body.location).trim() } : {}),
      ...(body.subCity !== undefined ? { subCity: String(body.subCity).trim() } : {}),
      ...(body.kebele !== undefined ? { kebele: String(body.kebele).trim() } : {}),
      ...(body.lakeArea !== undefined ? { lakeArea: String(body.lakeArea).trim() } : {}),
      ...(normalizedPhone !== undefined ? { phone: normalizedPhone } : {}),
      ...(body.contactLanguage !== undefined ? { contactLanguage: body.contactLanguage === 'am' ? 'am' : 'en' } : {}),
      ...(body.preferredChannel !== undefined && ['web', 'sms', 'telegram'].includes(body.preferredChannel)
        ? { preferredChannel: body.preferredChannel }
        : {}),
      ...(tinEncrypted !== undefined ? { tinNumberEncrypted: tinEncrypted, tinBlindIndex: tinIdx } : {}),
      ...(tradeEncrypted !== undefined ? { tradeLicenseEncrypted: tradeEncrypted, tradeLicenseBlindIndex: tradeIdx } : {}),
      ...(tourismEncrypted !== undefined
        ? { tourismLicenseEncrypted: tourismEncrypted, tourismLicenseBlindIndex: tourismIdx }
        : {}),
      ...(body.ownerIdType !== undefined ? { ownerIdType: String(body.ownerIdType).trim() } : {}),
      ...(ownerIdLast4 !== undefined ? { ownerIdLast4 } : {})
    };

    if (updateData.businessName) {
      const duplicateBusiness = await prisma.vendor.findFirst({
        where: {
          businessName: { equals: updateData.businessName, mode: 'insensitive' },
          ...(existing ? { id: { not: existing.id } } : {})
        },
        select: { id: true }
      });
      if (duplicateBusiness) {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_BUSINESS_NAME',
          message: 'This business name is already registered by another vendor. Please choose a different business name.'
        });
      }
    }

    let vendor;
    if (existing) {
      vendor = await prisma.vendor.update({
        where: { id: existing.id },
        data: updateData
      });
    } else {
      if (!updateData.businessName || !updateData.location) {
        return res.status(400).json({
          success: false,
          message: 'businessName and location are required to create a vendor draft'
        });
      }
      vendor = await prisma.vendor.create({
        data: {
          userId,
          verificationStatus: 'draft',
          status: 'pending',
          ...updateData
        }
      });
    }

    return res.status(200).json({
      success: true,
      data: formatMaskedVendor(vendor)
    });
  } catch (err) {
    if (err?.code === 'P2002') {
      const target = Array.isArray(err.meta?.target) ? err.meta.target.join(',') : String(err.meta?.target || '');
      const isBusinessName = target.includes('business_name') || target.includes('businessName');
      const isTin = target.includes('tin');
      return res.status(409).json({
        success: false,
        code: isBusinessName ? 'DUPLICATE_BUSINESS_NAME' : isTin ? 'DUPLICATE_TIN' : 'DUPLICATE_RECORD',
        message: isBusinessName
          ? 'This business name is already registered by another vendor. Please choose a different business name.'
          : isTin
            ? 'This 10-digit TIN is already registered to another vendor account.'
            : 'A vendor record with these details already exists.'
      });
    }
    return res.status(err.statusCode || 400).json({
      success: false,
      code: err.code,
      message: err.message
    });
  }
}

/**
 * POST /api/v1/vendors/me/documents
 * Append-only versioned KYC document upload with EXIF stripping, malware check, and per-vendor caps.
 */
async function uploadMyKycDocument(req, res) {
  try {
    const userId = String(req.user.id || req.user._id);
    await requireVerifiedPhoneAndConsent(userId, { requireConsent: true });

    const vendor = await prisma.vendor.findUnique({ where: { userId } });
    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor draft must be created before uploading documents' });
    }

    const vStatus = String(vendor.verificationStatus || 'draft').toLowerCase();
    if (['submitted', 'under_review'].includes(vStatus)) {
      return res.status(409).json({
        success: false,
        message: 'Application is under review and read-only. Withdraw it first to upload documents.'
      });
    }

    const documentType = String(req.body?.documentType || '').trim();
    const rawFileHash = req.file?.buffer
      ? crypto.createHash('sha256').update(req.file.buffer).digest('hex')
      : null;

    const rawIdemKey = req.headers['idempotency-key'] || req.body?.idempotencyKey;
    const idempotencyKey = rawIdemKey ? String(rawIdemKey).trim().slice(0, 128) : null;
    if (idempotencyKey) {
      const existingByIdem = await prisma.vendorDocument.findFirst({
        where: { vendorId: vendor.id, idempotencyKey }
      });
      if (existingByIdem) {
        const diffType = documentType && existingByIdem.documentType !== documentType;
        const diffFile = rawFileHash && existingByIdem.fileHash && existingByIdem.fileHash !== rawFileHash;
        if (diffType || diffFile) {
          return res.status(409).json({
            success: false,
            code: 'IDEMPOTENCY_KEY_CONFLICT',
            message: 'Idempotency-Key was already used for a different document or file.'
          });
        }
        return res.status(200).json({
          success: true,
          idempotentReplay: true,
          data: formatMaskedDocument(existingByIdem)
        });
      }
    }

    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ success: false, message: 'No document file uploaded' });
    }

    if (!documentType) {
      return res.status(400).json({ success: false, message: 'documentType is required' });
    }

    // Per-vendor count & storage caps
    const existingDocs = await prisma.vendorDocument.findMany({
      where: { vendorId: vendor.id },
      select: { id: true, fileSize: true, documentType: true, version: true, documentGroupId: true, isCurrent: true }
    });

    if (existingDocs.length >= MAX_VENDOR_DOC_COUNT) {
      return res.status(429).json({
        success: false,
        message: `Maximum document limit (${MAX_VENDOR_DOC_COUNT}) reached for this vendor account.`
      });
    }

    const usedBytes = existingDocs.reduce((sum, d) => sum + Number(d.fileSize || 0), 0);
    if (usedBytes + req.file.buffer.length > MAX_VENDOR_STORAGE_BYTES) {
      return res.status(413).json({
        success: false,
        message: 'Per-vendor KYC storage quota exceeded.'
      });
    }

    const detected = detectFileTypeByMagicBytes(req.file.buffer);
    if (!detected || !['application/pdf', 'image/jpeg', 'image/png'].includes(detected.mime)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid file type. Only PDF, JPG, and PNG files are allowed.'
      });
    }

    const scanResult = await scanBufferForViruses(req.file.buffer, req.file.originalname);
    if (!scanResult.clean) {
      return res.status(400).json({ success: false, message: scanResult.reason || 'File failed security scan' });
    }

    const cleanedBuffer = await stripImageMetadata(req.file.buffer, detected.mime);

    // Optional metadata + Ethiopian or Gregorian date parsing
    const docNumber = req.body?.documentNumber ? String(req.body.documentNumber).trim() : null;
    if (docNumber && !isValidLooseLicence(docNumber)) {
      return res.status(400).json({ success: false, message: 'Document number must be 3-64 printable characters' });
    }

    const docNumIdx = docNumber ? blindIndex(docNumber) : null;
    if (docNumIdx) {
      const dupDoc = await prisma.vendorDocument.findFirst({
        where: {
          vendorId: { not: vendor.id },
          documentNumberBlindIndex: docNumIdx
        },
        select: { id: true }
      });
      if (dupDoc) {
        return res.status(409).json({ success: false, message: GENERIC_DUPLICATE_MESSAGE });
      }
    }

    let issueDateGregorian = req.body?.issueDate ? new Date(req.body.issueDate) : null;
    let issueDateEt = req.body?.issueDateEt ? String(req.body.issueDateEt).trim() : null;
    if (issueDateEt) {
      const parsedEt = parseEthiopianDateString(issueDateEt);
      issueDateEt = parsedEt.formatted;
      issueDateGregorian = parsedEt.gregorianDate;
    } else if (issueDateGregorian && !Number.isNaN(issueDateGregorian.getTime())) {
      issueDateEt = gregorianToEthiopian(issueDateGregorian).formatted;
    } else {
      issueDateGregorian = null;
    }

    let expiryDateGregorian = req.body?.expiryDate ? new Date(req.body.expiryDate) : null;
    let expiryDateEt = req.body?.expiryDateEt ? String(req.body.expiryDateEt).trim() : null;
    if (expiryDateEt) {
      const parsedEt = parseEthiopianDateString(expiryDateEt);
      expiryDateEt = parsedEt.formatted;
      expiryDateGregorian = parsedEt.gregorianDate;
    } else if (expiryDateGregorian && !Number.isNaN(expiryDateGregorian.getTime())) {
      expiryDateEt = gregorianToEthiopian(expiryDateGregorian).formatted;
    } else {
      expiryDateGregorian = null;
    }

    const storageKey = generateSafeRandomFilename(detected.ext);
    const kycStorage = getKycStorage();
    await kycStorage.put(storageKey, cleanedBuffer, { contentType: detected.mime });

    const sameTypeDocs = existingDocs.filter((d) => d.documentType === documentType);
    const nextVersion = sameTypeDocs.reduce((max, d) => Math.max(max, Number(d.version || 1)), 0) + 1;
    const documentGroupId =
      sameTypeDocs.find((d) => d.documentGroupId)?.documentGroupId || `${vendor.id}:${documentType}`;

    // If vendor is already APPROVED, keep old approved version valid (isCurrent=true)
    // and mark the new replacement as pending_review (isCurrent=false) until admin decides.
    const isApprovedVendor = vStatus === 'approved';

    const createdDoc = await prisma.$transaction(async (tx) => {
      if (!isApprovedVendor && sameTypeDocs.length > 0) {
        await tx.vendorDocument.updateMany({
          where: { vendorId: vendor.id, documentType, isCurrent: true },
          data: { isCurrent: false, retiredAt: new Date() }
        });
      }

      const doc = await tx.vendorDocument.create({
        data: {
          vendorId: vendor.id,
          documentType,
          idempotencyKey,
          fileHash: rawFileHash,
          documentGroupId,
          version: nextVersion,
          isCurrent: !isApprovedVendor,
          fileUrl: `kyc://${storageKey}`,
          originalFilename: sanitizeDownloadFilename(req.file.originalname, `doc${detected.ext}`),
          mimeType: detected.mime,
          fileSize: cleanedBuffer.length,
          documentNumberEncrypted: docNumber ? encryptField(docNumber) : null,
          documentNumberBlindIndex: docNumIdx,
          issuingAuthority: req.body?.issuingAuthority ? String(req.body.issuingAuthority).trim() : null,
          issueDateGregorian,
          expiryDateGregorian,
          issueDateEt,
          expiryDateEt,
          status: isApprovedVendor ? 'pending_review' : 'submitted'
        }
      });

      await tx.auditLog.create({
        data: {
          actorId: userId,
          action: 'vendor.kyc_document.uploaded',
          targetType: 'VendorDocument',
          targetId: doc.id,
          newState: { documentType, version: nextVersion, isCurrent: !isApprovedVendor },
          ipAddress: req.ip,
          userAgent: req.headers['user-agent']
        }
      });

      return doc;
    });

    return res.status(201).json({
      success: true,
      data: formatMaskedDocument(createdDoc)
    });
  } catch (err) {
    if (err?.code === 'P2002' && (req.headers['idempotency-key'] || req.body?.idempotencyKey)) {
      const rawIdemKey = req.headers['idempotency-key'] || req.body?.idempotencyKey;
      const idempotencyKey = String(rawIdemKey).trim().slice(0, 128);
      const userId = String(req.user?.id || req.user?._id || '');
      const vendor = userId ? await prisma.vendor.findUnique({ where: { userId } }) : null;
      if (vendor) {
        const existing = await prisma.vendorDocument.findFirst({ where: { vendorId: vendor.id, idempotencyKey } });
        if (existing) {
          return res.status(200).json({
            success: true,
            idempotentReplay: true,
            data: formatMaskedDocument(existing)
          });
        }
      }
    }
    return res.status(err.statusCode || 400).json({
      success: false,
      code: err.code,
      message: err.message
    });
  }
}

/**
 * GET /api/v1/vendors/me/documents/:docId/access
 * Authenticated streaming access only (no public/signed URLs for local storage); logs AuditLog.
 */
async function accessMyKycDocument(req, res) {
  try {
    const userId = String(req.user.id || req.user._id);
    const docId = String(req.params.docId);

    const doc = await prisma.vendorDocument.findUnique({
      where: { id: docId },
      include: { vendor: { select: { id: true, userId: true } } }
    });

    if (!doc || !doc.vendor || String(doc.vendor.userId) !== userId) {
      return res.status(403).json({ success: false, message: 'Access denied to this KYC document' });
    }

    const storage = getKycStorage();
    const key = String(doc.fileUrl || '').replace(/^kyc:\/\//, '');
    const stream = await storage.getStream(key);

    await recordAuditLog({
      actorId: userId,
      action: 'vendor.kyc_document.viewed',
      targetType: 'VendorDocument',
      targetId: doc.id,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent']
    });

    const safeName = sanitizeDownloadFilename(doc.originalFilename, `document-${doc.id}`);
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
 * DELETE /api/v1/vendors/me/documents/:docId
 * Soft-retires a draft document (never deletes historical records/files); enforces ownership & edit lock.
 */
async function retireMyKycDocument(req, res) {
  const userId = String(req.user.id || req.user._id);
  const docId = String(req.params.docId);

  const doc = await prisma.vendorDocument.findUnique({
    where: { id: docId },
    include: { vendor: { select: { id: true, userId: true, verificationStatus: true } } }
  });

  if (!doc || !doc.vendor || String(doc.vendor.userId) !== userId) {
    return res.status(403).json({ success: false, message: 'Access denied to this KYC document' });
  }

  const vStatus = String(doc.vendor.verificationStatus || 'draft').toLowerCase();
  if (!['draft', 'needs_info', 'rejected'].includes(vStatus)) {
    return res.status(409).json({
      success: false,
      message: `Documents cannot be retired while application is '${vStatus}'`
    });
  }

  await prisma.$transaction(async (tx) => {
    await tx.vendorDocument.update({
      where: { id: doc.id },
      data: { isCurrent: false, retiredAt: new Date(), status: 'retired' }
    });
    await tx.auditLog.create({
      data: {
        actorId: userId,
        action: 'vendor.kyc_document.retired',
        targetType: 'VendorDocument',
        targetId: doc.id,
        previousState: { isCurrent: doc.isCurrent, status: doc.status },
        newState: { isCurrent: false, status: 'retired' },
        ipAddress: req.ip,
        userAgent: req.headers['user-agent']
      }
    });
  });

  return res.status(200).json({ success: true, message: 'Document version retired' });
}

/**
 * POST /api/v1/vendors/me/submit
 * Validates consent, TIN, required unexpired documents, and transitions via locked transaction.
 */
async function submitMyApplication(req, res) {
  try {
    const userId = String(req.user.id || req.user._id);
    await requireVerifiedPhoneAndConsent(userId, { requireConsent: true });

    const existing = await prisma.vendor.findUnique({ where: { userId } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Vendor draft not found' });
    }

    const currentStatus = String(existing.verificationStatus || 'draft').toLowerCase();
    const targetStatus = currentStatus === 'suspended' ? 'under_review' : 'submitted';

    const extraVendorData = { submittedAt: new Date() };
    const result = await transitionVendorStatus({
      vendorId: existing.id,
      targetStatus,
      actorId: userId,
      action: currentStatus === 'suspended' ? 'vendor.renewal.submitted' : 'vendor.application.submitted',
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      beforeValidate: async (tx, lockedVendor) => {
        const plainTin = lockedVendor.tinNumberEncrypted
          ? decryptField(lockedVendor.tinNumberEncrypted)
          : lockedVendor.taxId;
        if (!isValidEthiopianTin(plainTin)) {
          const err = new Error('A valid 10-digit TIN is required before submitting');
          err.statusCode = 400;
          throw err;
        }

        const category = await tx.category.findUnique({
          where: { slug: lockedVendor.businessType },
          include: { documentRequirements: { where: { isActive: true }, orderBy: { displayOrder: 'asc' } } }
        });
        const activeReqs = category?.documentRequirements || [];
        extraVendorData.requiredDocsSnapshot = activeReqs.map((r) => ({
          documentType: r.documentType,
          labelEn: r.labelEn,
          labelAm: r.labelAm,
          isRequired: r.isRequired,
          requiresExpiry: r.requiresExpiry,
          isProvisional: r.isProvisional
        }));
        const requiredReqs = activeReqs.filter((r) => r.isRequired);

        const currentDocs = await tx.vendorDocument.findMany({
          where: { vendorId: lockedVendor.id, isCurrent: true }
        });

        const now = new Date();
        for (const reqItem of requiredReqs) {
          const matching = currentDocs.find((d) => d.documentType === reqItem.documentType);
          if (!matching) {
            const err = new Error(`Missing required document: ${reqItem.documentType}`);
            err.statusCode = 400;
            throw err;
          }
          if (reqItem.requiresExpiry && (!matching.expiryDateGregorian || new Date(matching.expiryDateGregorian) <= now)) {
            const err = new Error(`Required document '${reqItem.documentType}' is missing or expired`);
            err.statusCode = 400;
            throw err;
          }
        }
      },
      extraVendorData
    });

    return res.status(200).json({
      success: true,
      data: formatMaskedVendor(result.vendor)
    });
  } catch (err) {
    if (err?.code === 'P2002') {
      const target = Array.isArray(err.meta?.target) ? err.meta.target.join(',') : String(err.meta?.target || '');
      const isBusinessName = target.includes('business_name') || target.includes('businessName');
      const isTin = target.includes('tin');
      return res.status(409).json({
        success: false,
        code: isBusinessName ? 'DUPLICATE_BUSINESS_NAME' : isTin ? 'DUPLICATE_TIN' : 'DUPLICATE_RECORD',
        message: isBusinessName
          ? 'This business name is already registered by another vendor. Please choose a different business name.'
          : isTin
            ? 'This 10-digit TIN is already registered to another vendor account.'
            : 'A vendor record with these details already exists.'
      });
    }
    return res.status(err.statusCode || 400).json({
      success: false,
      code: err.code,
      message: err.message
    });
  }
}

/**
 * POST /api/v1/vendors/me/withdraw
 * Allows vendor to withdraw a submitted/under_review application back to draft.
 */
async function withdrawMyApplication(req, res) {
  try {
    const userId = String(req.user.id || req.user._id);
    const existing = await prisma.vendor.findUnique({ where: { userId } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Vendor application not found' });
    }

    const result = await transitionVendorStatus({
      vendorId: existing.id,
      targetStatus: 'draft',
      actorId: userId,
      action: 'vendor.application.withdrawn',
      ipAddress: req.ip,
      userAgent: req.headers['user-agent']
    });

    return res.status(200).json({
      success: true,
      data: formatMaskedVendor(result.vendor)
    });
  } catch (err) {
    if (err?.code === 'P2002') {
      const target = Array.isArray(err.meta?.target) ? err.meta.target.join(',') : String(err.meta?.target || '');
      const isBusinessName = target.includes('business_name') || target.includes('businessName');
      const isTin = target.includes('tin');
      return res.status(409).json({
        success: false,
        code: isBusinessName ? 'DUPLICATE_BUSINESS_NAME' : isTin ? 'DUPLICATE_TIN' : 'DUPLICATE_RECORD',
        message: isBusinessName
          ? 'This business name is already registered by another vendor. Please choose a different business name.'
          : isTin
            ? 'This 10-digit TIN is already registered to another vendor account.'
            : 'A vendor record with these details already exists.'
      });
    }
    return res.status(err.statusCode || 400).json({
      success: false,
      code: err.code,
      message: err.message
    });
  }
}

module.exports = {
  kycMulter,
  getCategoryRequirements,
  getMyApplication,
  upsertMyDraft,
  uploadMyKycDocument,
  accessMyKycDocument,
  retireMyKycDocument,
  submitMyApplication,
  withdrawMyApplication
};
