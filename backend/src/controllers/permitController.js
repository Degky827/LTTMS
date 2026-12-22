const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { prisma } = require('../config/database');
const {
  PERMIT_TYPES,
  PERMIT_STATUS,
  VENDOR_TYPES,
  OUTBOX_STATUS
} = require('../constants/vendorStatuses');
const { getPermitRules } = require('../services/permitService');
const { getKycStorage } = require('../storage');
const { normalizeEthiopianPhone } = require('../utils/ethiopianPhone');
const { validatePasswordPolicy } = require('../utils/passwordPolicy');
const {
  detectFileTypeByMagicBytes,
  stripImageMetadata,
  scanBufferForViruses,
  generateSafeRandomFilename
} = require('../utils/fileUploadSecurity');
const { recordAuditLog } = require('../utils/auditLogger');
const sendEmail = require('../utils/email');
const logger = require('../utils/logger');

async function getPublicPermitRules(req, res) {
  try {
    const rawType = req.query.vendor_type || req.query.vendorType;
    const vendorType = rawType ? String(rawType).trim() : null;
    const includeDisabled = req.query.includeDisabled === 'true';
    const rules = await getPermitRules({ vendorType, includeDisabled });
    return res.status(200).json({ success: true, data: rules });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

/**
 * POST /api/v1/vendors/documents
 * Securely validates (JPG, PNG, PDF), scans, strips EXIF, and stores one permit file in private KYC storage.
 */
async function uploadPermitDocument(req, res) {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ success: false, message: 'No document file uploaded' });
    }

    const detected = detectFileTypeByMagicBytes(req.file.buffer);
    if (!detected || !['application/pdf', 'image/jpeg', 'image/png'].includes(detected.mime)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid file type. Only JPG, PNG, and PDF files are allowed.'
      });
    }

    const scanResult = await scanBufferForViruses(req.file.buffer, req.file.originalname);
    if (!scanResult.clean) {
      return res.status(400).json({ success: false, message: scanResult.reason || 'File failed security scan' });
    }

    const cleanedBuffer = await stripImageMetadata(req.file.buffer, detected.mime);
    const safeKey = generateSafeRandomFilename(detected.ext);
    const storage = getKycStorage();
    if (typeof storage.put === 'function') {
      await storage.put(safeKey, cleanedBuffer, detected.mime);
    } else {
      await storage.putObject({
        key: safeKey,
        body: cleanedBuffer,
        contentType: detected.mime
      });
    }

    return res.status(201).json({
      success: true,
      data: {
        file_ref: safeKey,
        fileRef: safeKey,
        mimeType: detected.mime,
        fileSize: cleanedBuffer.length
      }
    });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
}

/**
 * POST /api/v1/vendors/register
 * Atomic multi-step vendor registration creating user, vendor, consents, permits, notification, and audit log.
 */
async function registerVendorWithPermits(req, res) {
  try {
    const body = req.body || {};
    const rawVendorType = String(body.vendor_type || body.vendorType || '').trim();
    if (!VENDOR_TYPES.includes(rawVendorType)) {
      return res.status(400).json({
        success: false,
        message: `Invalid vendor_type. Allowed: ${VENDOR_TYPES.join(', ')}`
      });
    }

    const fullName = String(body.full_name || body.name || '').trim();
    const businessName = String(body.business_name || body.businessName || '').trim();
    const location = String(body.location || body.landing_place || '').trim();
    const rawPhone = String(body.phone || '').trim();
    const rawEmail = body.email ? String(body.email).toLowerCase().trim() : null;
    const rawChannel = String(body.preferred_channel || body.preferredChannel || 'sms').trim().toLowerCase();
    const preferredChannel = ['sms', 'telegram', 'web'].includes(rawChannel) ? rawChannel : 'sms';
    const telegramChatId = body.telegram_chat_id || body.telegramChatId || null;
    const contactLanguage = (body.contact_language || body.contactLanguage) === 'am' ? 'am' : 'en';

    if (fullName.length < 2) {
      return res.status(400).json({ success: false, message: 'Full name is required (min 2 characters)' });
    }
    if (businessName.length < 2) {
      return res.status(400).json({ success: false, message: 'Business or cooperative name is required' });
    }
    if (location.length < 2) {
      return res.status(400).json({ success: false, message: 'Landing place or location is required' });
    }

    const normalizedPhone = normalizeEthiopianPhone(rawPhone);
    if (!normalizedPhone) {
      return res.status(400).json({ success: false, message: 'Valid Ethiopian phone number (+251 or 09/07) is required' });
    }

    if (body.consent_accepted !== true && body.consentAccepted !== true) {
      return res.status(400).json({ success: false, message: 'Privacy notice and consent acceptance is required' });
    }

    const isProxyActor = Boolean(req.user && ['admin', 'cooperative_leader'].includes(req.user.role));
    const password = body.password ? String(body.password) : (isProxyActor ? crypto.randomBytes(16).toString('hex') : '');
    if (!isProxyActor) {
      const pwCheck = validatePasswordPolicy(password);
      if (!pwCheck.valid) {
        return res.status(400).json({ success: false, message: pwCheck.message });
      }
    }

    // One account per phone number
    const existingByPhone = await prisma.user.findUnique({ where: { phone: normalizedPhone } });
    if (existingByPhone) {
      return res.status(409).json({ success: false, message: 'An account with this phone number already exists' });
    }

    const resolvedEmail = rawEmail || `${normalizedPhone.replace('+', '')}@phone.laketana.et`;
    if (rawEmail) {
      const existingByEmail = await prisma.user.findUnique({ where: { email: resolvedEmail } });
      if (existingByEmail) {
        return res.status(409).json({ success: false, message: 'An account with this email already exists' });
      }
    }

    // Server-side permit_rules enforcement
    const submittedDocs = Array.isArray(body.documents || body.permits) ? (body.documents || body.permits) : [];
    const now = new Date();
    const normalizedDocs = [];
    for (const d of submittedDocs) {
      const pt = String(d.permit_type || d.permitType || '').trim();
      if (!PERMIT_TYPES.includes(pt)) {
        return res.status(400).json({ success: false, message: `Invalid permit_type '${pt}'` });
      }
      const fileRef = String(d.file_ref || d.fileRef || '').trim();
      if (!fileRef) {
        return res.status(400).json({ success: false, message: `Uploaded file reference is required for ${pt}` });
      }
      const expRaw = d.expires_at || d.expiresAt || null;
      let expiresAt = null;
      if (expRaw) {
        expiresAt = new Date(expRaw);
        if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= now.getTime()) {
          return res.status(400).json({ success: false, message: `Expiry date for ${pt} must be in the future` });
        }
      }
      normalizedDocs.push({
        permitType: pt,
        permitNumber: d.permit_number || d.permitNumber ? String(d.permit_number || d.permitNumber).trim() : null,
        issuer: d.issuer ? String(d.issuer).trim() : null,
        fileRef,
        expiresAt
      });
    }

    const activeRules = await getPermitRules({ vendorType: rawVendorType, includeDisabled: false });
    const uploadedTypes = new Set(normalizedDocs.map((d) => d.permitType));
    for (const rule of activeRules) {
      const reqTypes = Array.isArray(rule.requiredPermitTypes) ? rule.requiredPermitTypes : [];
      if (reqTypes.length === 0) continue;
      const satisfied = rule.matchMode === 'any'
        ? reqTypes.some((t) => uploadedTypes.has(t))
        : reqTypes.every((t) => uploadedTypes.has(t));
      if (!satisfied) {
        return res.status(400).json({
          success: false,
          code: 'REQUIRED_PERMITS_MISSING',
          message: `Missing required document(s) for ${rawVendorType}: ${reqTypes.join(rule.matchMode === 'any' ? ' or ' : ', ')}`
        });
      }
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    const noticeVersion = String(body.consent_notice_version || body.consentNoticeVersion || '2026-12-v2-fish-rental');
    const outboxChannel = preferredChannel === 'web' ? 'in_app' : preferredChannel;
    const proxyConsentCode = isProxyActor ? String(Math.floor(100000 + Math.random() * 900000)) : null;

    let plainEmailToken = null;
    let hashedEmailToken = null;
    let emailTokenExpire = null;
    if (rawEmail) {
      plainEmailToken = crypto.randomBytes(32).toString('hex');
      hashedEmailToken = crypto.createHash('sha256').update(plainEmailToken).digest('hex');
      emailTokenExpire = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    }

    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: fullName,
          email: resolvedEmail,
          phone: normalizedPhone,
          password: hashedPassword,
          role: 'vendor',
          customerType: 'individual',
          languagePreference: contactLanguage,
          isActive: true,
          ...(hashedEmailToken ? { verificationToken: hashedEmailToken, verificationTokenExpire: emailTokenExpire } : {})
        }
      });

      const vendor = await tx.vendor.create({
        data: {
          userId: user.id,
          createdByUserId: isProxyActor ? String(req.user.id || req.user._id) : null,
          businessName,
          businessType: body.business_type || body.businessType || 'boat_operator',
          vendorType: rawVendorType,
          location,
          phone: normalizedPhone,
          smsNumber: normalizedPhone,
          telegramChatId: telegramChatId ? String(telegramChatId).trim() : null,
          contactLanguage,
          preferredChannel,
          verificationStatus: 'pending',
          status: 'pending',
          submittedAt: now
        }
      });

      const consentPurposes = ['terms_and_privacy', 'booking_and_payment', 'kyc_verification'];
      if (typeof tx.consent?.createMany === 'function') {
        await tx.consent.createMany({
          data: consentPurposes.map((purpose) => ({
            userId: user.id,
            purpose,
            granted: true,
            noticeVersion,
            timestamp: now
          }))
        });
      }

      const permits = [];
      for (const doc of normalizedDocs) {
        const permit = await tx.vendorPermit.create({
          data: {
            vendorId: vendor.id,
            permitType: doc.permitType,
            permitNumber: doc.permitNumber,
            issuer: doc.issuer,
            fileRef: doc.fileRef,
            expiresAt: doc.expiresAt,
            status: 'pending'
          }
        });
        permits.push(permit);
      }

      if (isProxyActor && typeof tx.otpVerification?.create === 'function') {
        await tx.otpVerification.create({
          data: {
            phone: normalizedPhone,
            codeHash: crypto.createHash('sha256').update(proxyConsentCode).digest('hex'),
            purpose: 'proxy_consent',
            expiresAt: new Date(now.getTime() + 24 * 3600000)
          }
        });
      }

      const enMsg = isProxyActor
        ? `Lake Tana: Your vendor account was registered on your behalf. Confirm consent with code ${proxyConsentCode}. Admin review is pending.`
        : `Lake Tana: Your vendor registration (${rawVendorType}) is submitted for admin review. You will receive an SMS with the result.`;
      const amMsg = isProxyActor
        ? `ጣና ሐይቅ፦ የአቅራቢ መለያዎ በእርስዎ ስም ተመዝግቧል። ፈቃድዎን በኮድ ${proxyConsentCode} ያረጋግጡ።`
        : `ጣና ሐይቅ፦ የአቅራቢ ምዝገባዎ ለአስተዳዳሪ ግምገማ ቀርቧል። ውጤቱን በSMS ያገኛሉ።`;

      if (typeof tx.notification?.create === 'function') {
        await tx.notification.create({
          data: {
            recipientId: user.id,
            recipientRole: 'vendor',
            senderId: isProxyActor ? String(req.user.id || req.user._id) : null,
            type: 'vendor_registration_submitted',
            title: 'Vendor Registration Submitted',
            message: contactLanguage === 'am' ? amMsg : enMsg,
            channel: outboxChannel,
            deliveryStatus: OUTBOX_STATUS.PENDING,
            payload: { en: enMsg, am: amMsg, vendorType: rawVendorType, proxyConsent: isProxyActor },
            relatedResource: { resourceType: 'Vendor', resourceId: vendor.id }
          }
        });
      }

      if (typeof tx.auditLog?.create === 'function') {
        await tx.auditLog.create({
          data: {
            actorId: isProxyActor ? String(req.user.id || req.user._id) : user.id,
            action: isProxyActor ? 'vendor.proxy_registered' : 'vendor.registered',
            targetType: 'Vendor',
            targetId: vendor.id,
            newState: {
              vendorType: rawVendorType,
              verificationStatus: 'pending',
              createdByUserId: isProxyActor ? String(req.user.id || req.user._id) : null,
              permitCount: permits.length
            },
            ipAddress: req.ip || null,
            userAgent: req.headers?.['user-agent'] || null
          }
        });
      }

      return { user, vendor, permits };
    });

    let emailVerificationSent = false;
    if (rawEmail && plainEmailToken) {
      const configuredOrigin = (process.env.FRONTEND_ORIGIN || 'http://localhost:3000').split(',')[0].trim().replace(/\/+$/, '');
      const reqOrigin = typeof req.get === 'function' ? req.get('origin')?.trim().replace(/\/+$/, '') : '';
      const frontendOrigin = reqOrigin || configuredOrigin;
      const verifyUrl = `${frontendOrigin}/verify-email/${plainEmailToken}`;
      try {
        await sendEmail({
          to: created.user.email,
          subject: 'Verify your Lake Tana account',
          template: 'email-verification',
          context: { name: created.user.name, url: verifyUrl }
        });
        emailVerificationSent = true;
      } catch (emailErr) {
        logger.warn({ err: emailErr.message, userId: created.user.id }, 'Vendor registration email verification send note');
      }
    }

    return res.status(201).json({
      success: true,
      message: 'Vendor registration submitted for verification',
      data: {
        userId: created.user.id,
        vendorId: created.vendor.id,
        vendorType: created.vendor.vendorType,
        verificationStatus: created.vendor.verificationStatus,
        permits: created.permits,
        proxyConsentRequired: isProxyActor,
        emailVerificationSent
      }
    });
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, message: err.message });
  }
}

async function listMyPermits(req, res) {
  try {
    const userId = String(req.user.id || req.user._id);
    const vendor = await prisma.vendor.findUnique({ where: { userId } });
    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor profile not found' });
    }
    const permits = await prisma.vendorPermit.findMany({
      where: { vendorId: vendor.id },
      orderBy: { createdAt: 'desc' }
    });
    return res.status(200).json({ success: true, data: permits });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function submitMyPermit(req, res) {
  try {
    const userId = String(req.user.id || req.user._id);
    const vendor = await prisma.vendor.findUnique({ where: { userId } });
    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor profile not found' });
    }

    const { permitType, permitNumber, issuer, fileRef, expiresAt } = req.body || {};
    if (!PERMIT_TYPES.includes(permitType)) {
      return res.status(400).json({ success: false, message: 'Invalid permitType' });
    }

    const permit = await prisma.vendorPermit.create({
      data: {
        vendorId: vendor.id,
        permitType,
        permitNumber: permitNumber ? String(permitNumber).trim() : null,
        issuer: issuer ? String(issuer).trim() : null,
        fileRef: fileRef ? String(fileRef).trim() : null,
        expiresAt: expiresAt ? new Date(expiresAt) : null,
        status: PERMIT_STATUS.PENDING
      }
    });

    await recordAuditLog({
      actorId: userId,
      action: 'vendor.permit.submitted',
      targetType: 'VendorPermit',
      targetId: permit.permitId,
      newState: { permitType, status: permit.status, vendorId: vendor.id },
      req
    });

    return res.status(201).json({ success: true, data: permit });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
}

/**
 * POST /api/v1/vendors/assisted-register
 * Allows an admin or cooperative_leader to register a vendor on behalf of someone without a smartphone.
 */
async function assistedRegisterVendor(req, res) {
  try {
    const actorId = String(req.user.id || req.user._id);
    const {
      name,
      email: rawEmail,
      phone,
      businessName,
      vendorType: rawVendorType,
      businessType,
      location,
      contactLanguage,
      permits
    } = req.body || {};

    if (!name || !String(name).trim()) {
      return res.status(400).json({ success: false, message: 'Vendor owner name is required' });
    }
    if (!businessName || !String(businessName).trim()) {
      return res.status(400).json({ success: false, message: 'Business name is required' });
    }

    const vendorType = VENDOR_TYPES.includes(rawVendorType) ? rawVendorType : 'general';
    const cleanPhone = phone ? String(phone).trim() : null;
    const resolvedEmail = rawEmail
      ? String(rawEmail).toLowerCase().trim()
      : `${(cleanPhone || crypto.randomBytes(6).toString('hex')).replace(/[^a-zA-Z0-9]/g, '')}@assisted.laketana.et`;

    const existing = await prisma.user.findUnique({ where: { email: resolvedEmail } });
    if (existing) {
      return res.status(409).json({ success: false, message: 'An account with this email already exists' });
    }

    const tempPassword = crypto.randomBytes(16).toString('hex');
    const hashedPassword = await bcrypt.hash(tempPassword, 10);

    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: String(name).trim(),
          email: resolvedEmail,
          phone: cleanPhone,
          password: hashedPassword,
          role: 'vendor',
          customerType: 'individual',
          languagePreference: contactLanguage === 'am' ? 'am' : 'en',
          isVerified: true,
          isActive: true
        }
      });

      const vendor = await tx.vendor.create({
        data: {
          userId: user.id,
          createdByUserId: actorId,
          businessName: String(businessName).trim(),
          businessType: businessType || 'boat_operator',
          vendorType,
          location: location ? String(location).trim() : 'Bahir Dar',
          phone: cleanPhone,
          smsNumber: cleanPhone,
          contactLanguage: contactLanguage === 'am' ? 'am' : 'en',
          verificationStatus: 'submitted',
          status: 'pending'
        }
      });

      const createdPermits = [];
      if (Array.isArray(permits) && permits.length > 0) {
        for (const p of permits) {
          if (!PERMIT_TYPES.includes(p.permitType)) continue;
          const created = await tx.vendorPermit.create({
            data: {
              vendorId: vendor.id,
              permitType: p.permitType,
              permitNumber: p.permitNumber ? String(p.permitNumber).trim() : null,
              issuer: p.issuer ? String(p.issuer).trim() : null,
              fileRef: p.fileRef ? String(p.fileRef).trim() : null,
              expiresAt: p.expiresAt ? new Date(p.expiresAt) : null,
              status: PERMIT_STATUS.PENDING
            }
          });
          createdPermits.push(created);
        }
      }

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'vendor.assisted_register',
          targetType: 'Vendor',
          targetId: vendor.id,
          newState: {
            vendorId: vendor.id,
            userId: user.id,
            vendorType,
            createdByUserId: actorId,
            permitCount: createdPermits.length
          },
          ipAddress: req.ip || null,
          userAgent: req.headers?.['user-agent'] || null
        }
      });

      return { user, vendor, permits: createdPermits };
    });

    logger.info({ actorId, vendorId: result.vendor.id, vendorType }, 'Assisted vendor registration completed');

    return res.status(201).json({
      success: true,
      message: 'Vendor registered on behalf of owner',
      data: {
        vendor: result.vendor,
        permits: result.permits,
        user: {
          id: result.user.id,
          name: result.user.name,
          email: result.user.email,
          phone: result.user.phone,
          role: result.user.role
        }
      }
    });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
}

async function listVendorPermits(req, res) {
  try {
    const vendorId = String(req.params.id);
    const permits = await prisma.vendorPermit.findMany({
      where: { vendorId },
      orderBy: { createdAt: 'desc' },
      include: {
        verifiedBy: { select: { id: true, name: true, email: true } }
      }
    });
    return res.status(200).json({ success: true, data: permits });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function decideVendorPermit(req, res) {
  try {
    const permitId = String(req.params.permitId);
    const adminId = String(req.user.id || req.user._id);
    const { decision, status: rawStatus, reason, rejectReason } = req.body || {};

    const normalized = String(decision || rawStatus || '').trim().toLowerCase();
    const targetStatus =
      normalized === 'approve' || normalized === 'approved'
        ? PERMIT_STATUS.APPROVED
        : normalized === 'reject' || normalized === 'rejected'
          ? PERMIT_STATUS.REJECTED
          : null;

    if (!targetStatus) {
      return res.status(400).json({ success: false, message: 'Decision must be approve or reject' });
    }

    const finalReason = String(rejectReason || reason || '').trim() || null;
    if (targetStatus === PERMIT_STATUS.REJECTED && !finalReason) {
      return res.status(400).json({ success: false, message: 'A rejection reason is required' });
    }

    const existing = await prisma.vendorPermit.findUnique({
      where: { permitId },
      include: { vendor: { select: { id: true, userId: true, preferredChannel: true } } }
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Vendor permit not found' });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.vendorPermit.update({
        where: { permitId },
        data: {
          status: targetStatus,
          verifiedById: adminId,
          verifiedAt: new Date(),
          rejectReason: targetStatus === PERMIT_STATUS.REJECTED ? finalReason : null
        }
      });

      await tx.auditLog.create({
        data: {
          actorId: adminId,
          action: `admin.permit.${targetStatus}`,
          targetType: 'VendorPermit',
          targetId: permitId,
          previousState: { status: existing.status, rejectReason: existing.rejectReason },
          newState: { status: saved.status, rejectReason: saved.rejectReason, verifiedById: adminId },
          ipAddress: req.ip || null,
          userAgent: req.headers?.['user-agent'] || null
        }
      });

      if (existing.vendor?.userId && tx.notification?.create) {
        const en =
          targetStatus === PERMIT_STATUS.APPROVED
            ? `Your ${existing.permitType} permit has been approved.`
            : `Your ${existing.permitType} permit was rejected. Reason: ${finalReason}`;
        const am =
          targetStatus === PERMIT_STATUS.APPROVED
            ? `የ${existing.permitType} ፈቃድዎ ጸድቋል።`
            : `የ${existing.permitType} ፈቃድዎ ውድቅ ተደርጓል። ምክንያት፦ ${finalReason}`;

        await tx.notification.create({
          data: {
            recipientId: existing.vendor.userId,
            recipientRole: 'vendor',
            senderId: adminId,
            type: 'vendor_permit_decision',
            title: `Permit ${targetStatus.toUpperCase()}`,
            message: en,
            channel: existing.vendor.preferredChannel || 'sms',
            deliveryStatus: OUTBOX_STATUS.PENDING,
            payload: { permitId, permitType: existing.permitType, status: targetStatus, en, am },
            relatedResource: { resourceType: 'VendorPermit', resourceId: permitId }
          }
        });
      }

      return saved;
    });

    return res.status(200).json({ success: true, data: updated });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
}

async function listPermitRules(req, res) {
  try {
    const rules = await getPermitRules({ includeDisabled: true });
    return res.status(200).json({ success: true, data: rules });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function updatePermitRule(req, res) {
  try {
    const id = String(req.params.id);
    const adminId = String(req.user.id || req.user._id);
    const existing = await prisma.permitRule.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Permit rule not found' });
    }

    const { enabled, requiredPermitTypes, matchMode, description } = req.body || {};
    const data = {
      ...(enabled !== undefined ? { enabled: Boolean(enabled) } : {}),
      ...(Array.isArray(requiredPermitTypes) ? { requiredPermitTypes } : {}),
      ...(matchMode && ['any', 'all'].includes(matchMode) ? { matchMode } : {}),
      ...(description !== undefined ? { description } : {}),
      updatedById: adminId
    };

    const updated = await prisma.permitRule.update({
      where: { id },
      data
    });

    await recordAuditLog({
      actorId: adminId,
      action: 'admin.permit_rule.updated',
      targetType: 'PermitRule',
      targetId: id,
      previousState: {
        enabled: existing.enabled,
        requiredPermitTypes: existing.requiredPermitTypes,
        matchMode: existing.matchMode
      },
      newState: data,
      req
    });

    return res.status(200).json({ success: true, data: updated });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
}

module.exports = {
  getPublicPermitRules,
  uploadPermitDocument,
  registerVendorWithPermits,
  listMyPermits,
  submitMyPermit,
  assistedRegisterVendor,
  listVendorPermits,
  decideVendorPermit,
  listPermitRules,
  updatePermitRule
};
