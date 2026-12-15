const { prisma } = require('../config/database');
const { VENDOR_STATUS, ACTOR_TYPE } = require('../constants/vendorStatuses');

const VENDOR_STATUSES = Object.values(VENDOR_STATUS);

/**
 * Central Vendor KYC State-Transition Table (enforced server-side).
 * Note: under_review -> submitted is restricted exclusively to the claim-release path.
 */
const ALLOWED_TRANSITIONS = Object.freeze({
  [VENDOR_STATUS.DRAFT]: [VENDOR_STATUS.SUBMITTED],
  [VENDOR_STATUS.SUBMITTED]: [VENDOR_STATUS.UNDER_REVIEW, VENDOR_STATUS.DRAFT],
  [VENDOR_STATUS.UNDER_REVIEW]: [
    VENDOR_STATUS.APPROVED,
    VENDOR_STATUS.NEEDS_INFO,
    VENDOR_STATUS.REJECTED,
    VENDOR_STATUS.SUBMITTED,
    VENDOR_STATUS.DRAFT
  ],
  [VENDOR_STATUS.NEEDS_INFO]: [VENDOR_STATUS.SUBMITTED],
  [VENDOR_STATUS.REJECTED]: [VENDOR_STATUS.SUBMITTED],
  [VENDOR_STATUS.APPROVED]: [VENDOR_STATUS.SUSPENDED],
  [VENDOR_STATUS.SUSPENDED]: [VENDOR_STATUS.UNDER_REVIEW]
});

function canTransition(fromStatus, toStatus) {
  const from = String(fromStatus || VENDOR_STATUS.DRAFT).toLowerCase();
  const to = String(toStatus || '').toLowerCase();
  const allowed = ALLOWED_TRANSITIONS[from] || [];
  return allowed.includes(to);
}

/**
 * Execute a vendor verification status transition atomically inside a DB transaction
 * with PostgreSQL row-level locking (FOR UPDATE) so concurrent transitions cannot both succeed.
 */
async function transitionVendorStatus({
  prismaClient = prisma,
  vendorId,
  targetStatus,
  actorId = null,
  actorType = ACTOR_TYPE.USER,
  action,
  reason = null,
  notes = null,
  ipAddress = null,
  userAgent = null,
  allowClaimRelease = false,
  extraVendorData = {},
  beforeValidate = null
}) {
  const normalizedTarget = String(targetStatus || '').toLowerCase();
  if (!VENDOR_STATUSES.includes(normalizedTarget)) {
    const err = new Error(`Invalid target vendor status: ${targetStatus}`);
    err.statusCode = 400;
    throw err;
  }

  return prismaClient.$transaction(async (tx) => {
    if (typeof tx.$queryRaw === 'function') {
      await tx.$queryRaw`SELECT id FROM vendors WHERE id = ${vendorId} FOR UPDATE`;
    }

    const vendor = await tx.vendor.findUnique({ where: { id: vendorId } });
    if (!vendor) {
      const err = new Error('Vendor application not found');
      err.statusCode = 404;
      throw err;
    }

    const currentStatus = String(vendor.verificationStatus || VENDOR_STATUS.DRAFT).toLowerCase();
    if (!canTransition(currentStatus, normalizedTarget)) {
      const err = new Error(`Invalid status transition from '${currentStatus}' to '${normalizedTarget}'`);
      err.statusCode = 409;
      err.code = 'INVALID_STATE_TRANSITION';
      throw err;
    }

    if (
      currentStatus === VENDOR_STATUS.UNDER_REVIEW &&
      normalizedTarget === VENDOR_STATUS.SUBMITTED &&
      !allowClaimRelease
    ) {
      const err = new Error('Transition under_review -> submitted is only allowed via claim release');
      err.statusCode = 403;
      err.code = 'CLAIM_RELEASE_ONLY';
      throw err;
    }

    if (typeof beforeValidate === 'function') {
      await beforeValidate(tx, vendor, currentStatus, normalizedTarget);
    }

    const updatedVendor = await tx.vendor.update({
      where: { id: vendorId },
      data: {
        verificationStatus: normalizedTarget,
        ...extraVendorData
      }
    });

    const history = await tx.vendorVerificationHistory.create({
      data: {
        vendorId,
        action: action || `status.${normalizedTarget}`,
        previousStatus: currentStatus,
        newStatus: normalizedTarget,
        actorId: actorType === ACTOR_TYPE.SYSTEM ? null : actorId,
        actorType,
        reason,
        notes
      }
    });

    const audit = await tx.auditLog.create({
      data: {
        actorId: actorType === ACTOR_TYPE.SYSTEM ? null : actorId,
        action: action || `vendor.status.${normalizedTarget}`,
        targetType: 'Vendor',
        targetId: vendorId,
        previousState: { verificationStatus: currentStatus, status: vendor.status },
        newState: { verificationStatus: normalizedTarget, status: updatedVendor.status },
        ipAddress,
        userAgent,
        metadata: {
          actorType,
          ...(reason ? { reason } : {})
        }
      }
    });

    return { vendor: updatedVendor, history, audit };
  });
}

module.exports = {
  VENDOR_STATUSES,
  ALLOWED_TRANSITIONS,
  canTransition,
  transitionVendorStatus
};
