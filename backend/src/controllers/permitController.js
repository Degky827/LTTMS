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
const { recordAuditLog } = require('../utils/auditLogger');
const logger = require('../utils/logger');

async function getPublicPermitRules(req, res) {
  try {
    const vendorType = req.query.vendorType ? String(req.query.vendorType).trim() : null;
    const includeDisabled = req.query.includeDisabled === 'true';
    const rules = await getPermitRules({ vendorType, includeDisabled });
    return res.status(200).json({ success: true, data: rules });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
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
  listMyPermits,
  submitMyPermit,
  assistedRegisterVendor,
  listVendorPermits,
  decideVendorPermit,
  listPermitRules,
  updatePermitRule
};
