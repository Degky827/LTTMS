const { prisma } = require('../config/database');
const { PERMIT_TYPES, PERMIT_STATUS, VENDOR_TYPES, OUTBOX_STATUS } = require('../constants/vendorStatuses');
const { recordAuditLog } = require('../utils/auditLogger');

const DEFAULT_PERMIT_RULES = [
  {
    id: 'rule_shore_fisher_primary',
    vendorType: 'shore_fisher',
    ruleKey: 'fishing_primary',
    requiredPermitTypes: ['fishing_permit', 'cooperative_membership'],
    matchMode: 'any',
    enabled: true,
    description: 'Shore fishers require a fishing permit or cooperative membership'
  },
  {
    id: 'rule_boat_fisher_primary',
    vendorType: 'boat_fisher',
    ruleKey: 'fishing_primary',
    requiredPermitTypes: ['fishing_permit', 'cooperative_membership'],
    matchMode: 'any',
    enabled: true,
    description: 'Boat fishers require a fishing permit or cooperative membership'
  },
  {
    id: 'rule_rental_owner_vessel',
    vendorType: 'rental_owner',
    ruleKey: 'rental_vessel_registration',
    requiredPermitTypes: ['vessel_registration'],
    matchMode: 'all',
    enabled: true,
    description: 'Rental owners require vessel registration'
  },
  {
    id: 'rule_rental_owner_permit',
    vendorType: 'rental_owner',
    ruleKey: 'rental_permit_directive_1162',
    requiredPermitTypes: ['rental_permit'],
    matchMode: 'all',
    enabled: false,
    description: 'Inland Water Transport Directive 1162/2026 written rental permit (toggleable)'
  }
];

async function getPermitRules({ vendorType = null, includeDisabled = false, prismaClient = prisma } = {}) {
  const where = {
    ...(vendorType ? { vendorType } : {}),
    ...(!includeDisabled ? { enabled: true } : {})
  };

  if (prismaClient?.permitRule?.findMany) {
    const rows = await prismaClient.permitRule.findMany({
      where,
      orderBy: [{ vendorType: 'asc' }, { ruleKey: 'asc' }]
    });
    if (rows.length > 0 || includeDisabled) {
      return rows;
    }
  }

  return DEFAULT_PERMIT_RULES.filter((r) => {
    if (vendorType && r.vendorType !== vendorType) return false;
    if (!includeDisabled && !r.enabled) return false;
    return true;
  });
}

function evaluateVendorPermits({ vendorType, permits = [], rules = [], now = new Date() }) {
  const enabledRules = (rules || []).filter((r) => r.enabled && r.vendorType === vendorType);
  if (enabledRules.length === 0) {
    return { allowed: true, missingPermits: [], missingRules: [], rulesEvaluated: 0 };
  }

  const nowMs = new Date(now).getTime();
  const approvedTypes = new Set(
    (permits || [])
      .filter((p) => {
        if (p.status !== PERMIT_STATUS.APPROVED) return false;
        if (p.expiresAt && new Date(p.expiresAt).getTime() <= nowMs) return false;
        return true;
      })
      .map((p) => p.permitType)
  );

  const missingPermits = [];
  const missingRules = [];

  for (const rule of enabledRules) {
    const required = Array.isArray(rule.requiredPermitTypes) ? rule.requiredPermitTypes : [];
    if (required.length === 0) continue;

    if (rule.matchMode === 'any') {
      const satisfied = required.some((t) => approvedTypes.has(t));
      if (!satisfied) {
        missingRules.push({
          ruleKey: rule.ruleKey,
          matchMode: 'any',
          requiredPermitTypes: required
        });
        for (const t of required) {
          if (!missingPermits.includes(t)) missingPermits.push(t);
        }
      }
    } else {
      const missingForRule = required.filter((t) => !approvedTypes.has(t));
      if (missingForRule.length > 0) {
        missingRules.push({
          ruleKey: rule.ruleKey,
          matchMode: 'all',
          requiredPermitTypes: missingForRule
        });
        for (const t of missingForRule) {
          if (!missingPermits.includes(t)) missingPermits.push(t);
        }
      }
    }
  }

  return {
    allowed: missingRules.length === 0,
    missingPermits,
    missingRules,
    rulesEvaluated: enabledRules.length
  };
}

async function checkVendorPermitsForPublish(vendorId, { prismaClient = prisma, now = new Date() } = {}) {
  const vendor = await prismaClient.vendor.findUnique({
    where: { id: String(vendorId) },
    select: { id: true, vendorType: true, userId: true }
  });

  if (!vendor) {
    return { allowed: false, missingPermits: [], missingRules: [], reason: 'Vendor not found' };
  }

  const vendorType = vendor.vendorType || 'general';
  const [rules, permits] = await Promise.all([
    getPermitRules({ vendorType, includeDisabled: false, prismaClient }),
    prismaClient.vendorPermit.findMany({
      where: { vendorId: vendor.id }
    })
  ]);

  return evaluateVendorPermits({ vendorType, permits, rules, now });
}

/**
 * Scheduled job: mark expired vendor permits and suspend related published listings
 * if the vendor no longer satisfies its required permit rules.
 */
async function runPermitExpiryCheck({ prismaClient = prisma, now = new Date() } = {}) {
  const expiredPermits = await prismaClient.vendorPermit.findMany({
    where: {
      status: PERMIT_STATUS.APPROVED,
      expiresAt: { lt: now }
    }
  });

  if (expiredPermits.length === 0) {
    return { expiredPermitCount: 0, suspendedVendorCount: 0, suspendedListingCount: 0 };
  }

  const affectedVendorIds = new Set();

  for (const permit of expiredPermits) {
    await prismaClient.vendorPermit.update({
      where: { permitId: permit.permitId },
      data: { status: PERMIT_STATUS.EXPIRED }
    });

    await recordAuditLog({
      actorId: null,
      action: 'system.permit.expired',
      targetType: 'VendorPermit',
      targetId: permit.permitId,
      previousState: { status: permit.status, expiresAt: permit.expiresAt },
      newState: { status: PERMIT_STATUS.EXPIRED },
      metadata: { vendorId: permit.vendorId, permitType: permit.permitType }
    });

    affectedVendorIds.add(permit.vendorId);
  }

  let suspendedVendorCount = 0;
  let suspendedListingCount = 0;

  for (const vendorId of affectedVendorIds) {
    const check = await checkVendorPermitsForPublish(vendorId, { prismaClient, now });
    if (!check.allowed) {
      const updateResult = await prismaClient.service.updateMany({
        where: { vendorId, status: 'published' },
        data: { status: 'suspended', availability: false }
      });

      const count = updateResult?.count || 0;
      suspendedVendorCount++;
      suspendedListingCount += count;

      await recordAuditLog({
        actorId: null,
        action: 'system.listings.suspended_permit_expired',
        targetType: 'Vendor',
        targetId: vendorId,
        previousState: { listingsStatus: 'published' },
        newState: { listingsStatus: 'suspended', suspendedCount: count },
        metadata: { missingPermits: check.missingPermits }
      });

      const vendor = await prismaClient.vendor.findUnique({
        where: { id: vendorId },
        select: { id: true, userId: true, preferredChannel: true }
      });

      if (vendor && prismaClient.notification?.create) {
        const en = 'One or more of your required permits have expired. Your published listings have been suspended until a renewed permit is approved.';
        const am = 'ከሚያስፈልጉት ፈቃዶችዎ አንዱ ወይም ከዚያ በላይ ጊዜው አልፎበታል። የታደሰ ፈቃድ እስኪጸድቅ ድረስ የታተሙ ዝርዝሮችዎ ታግደዋል።';

        await prismaClient.notification.create({
          data: {
            recipientId: vendor.userId,
            recipientRole: 'vendor',
            senderId: null,
            type: 'vendor_permit_expired',
            title: 'Permit Expired - Listings Suspended',
            message: en,
            channel: vendor.preferredChannel || 'sms',
            deliveryStatus: OUTBOX_STATUS.PENDING,
            payload: { en, am, missingPermits: check.missingPermits },
            relatedResource: { resourceType: 'Vendor', resourceId: vendor.id }
          }
        });
      }
    }
  }

  return {
    expiredPermitCount: expiredPermits.length,
    suspendedVendorCount,
    suspendedListingCount
  };
}

module.exports = {
  PERMIT_TYPES,
  PERMIT_STATUS,
  VENDOR_TYPES,
  DEFAULT_PERMIT_RULES,
  getPermitRules,
  evaluateVendorPermits,
  checkVendorPermitsForPublish,
  runPermitExpiryCheck
};
