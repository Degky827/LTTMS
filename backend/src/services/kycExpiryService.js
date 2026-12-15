const { prisma } = require('../config/database');
const { transitionVendorStatus } = require('./vendorStateMachine');
const { onVendorSuspended } = require('../controllers/adminVerificationController');
const { VENDOR_STATUS, ACTOR_TYPE, OUTBOX_STATUS } = require('../constants/vendorStatuses');

const WARNING_THRESHOLDS = [30, 14, 7];

/**
 * Format a Date as YYYY-MM-DD in Africa/Addis_Ababa (UTC+3).
 */
function getAddisAbabaDateStr(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Addis_Ababa',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
}

/**
 * Whole calendar days remaining until expiryDate in Africa/Addis_Ababa.
 * Negative means expired.
 */
function daysRemainingInAddisAbaba(expiryDate, now = new Date()) {
  const expStr = getAddisAbabaDateStr(new Date(expiryDate));
  const nowStr = getAddisAbabaDateStr(now);
  const expUtc = Date.parse(`${expStr}T00:00:00Z`);
  const nowUtc = Date.parse(`${nowStr}T00:00:00Z`);
  return Math.round((expUtc - nowUtc) / (24 * 60 * 60 * 1000));
}

/**
 * Check approved vendors' required current documents for upcoming warnings (30/14/7 days)
 * and auto-suspension past configurable graceDays (default 0).
 */
async function runLicenceExpiryCheck({
  prismaClient = prisma,
  now = new Date(),
  graceDays = Number(process.env.EXPIRY_GRACE_DAYS || 0)
} = {}) {
  const approvedVendors = await prismaClient.vendor.findMany({
    where: { verificationStatus: VENDOR_STATUS.APPROVED },
    include: {
      documents: { where: { isCurrent: true } }
    }
  });

  let warnedCount = 0;
  let suspendedCount = 0;
  const digestItems = [];

  for (const vendor of approvedVendors) {
    const requiredTypes = Array.isArray(vendor.requiredDocsSnapshot)
      ? vendor.requiredDocsSnapshot.filter((r) => r.isRequired && r.requiresExpiry).map((r) => r.documentType)
      : (vendor.documents || []).filter((d) => d.expiryDateGregorian).map((d) => d.documentType);

    const requiredDocs = (vendor.documents || []).filter(
      (d) => requiredTypes.includes(d.documentType) && d.expiryDateGregorian
    );

    let shouldSuspend = false;
    let expiredDocType = null;

    for (const doc of requiredDocs) {
      const daysLeft = daysRemainingInAddisAbaba(doc.expiryDateGregorian, now);

      if (daysLeft < -graceDays) {
        shouldSuspend = true;
        expiredDocType = doc.documentType;
        break;
      }

      // Check 30 / 14 / 7 thresholds; send ONLY the most urgent unsent threshold
      const sentThresholds = Array.isArray(doc.expiryWarnedThresholds) ? doc.expiryWarnedThresholds : [];
      const eligible = WARNING_THRESHOLDS.filter((t) => daysLeft <= t && !sentThresholds.includes(t));
      if (eligible.length > 0) {
        const mostUrgent = Math.min(...eligible);
        const updatedThresholds = Array.from(new Set([...sentThresholds, ...eligible])).sort((a, b) => b - a);

        await prismaClient.$transaction(async (tx) => {
          await tx.vendorDocument.update({
            where: { id: doc.id },
            data: {
              expiryWarnedAt: now,
              expiryWarnedThresholds: updatedThresholds
            }
          });

          const en = `Your ${doc.documentType} expires in ${Math.max(0, daysLeft)} day(s). Please upload a renewed document.`;
          const am = `የ${doc.documentType} ሰነድዎ በ${Math.max(0, daysLeft)} ቀን ውስጥ ጊዜው ያበቃል። እባክዎ የታደሰ ሰነድ ይላኩ።`;

          await tx.notification.create({
            data: {
              recipientId: vendor.userId,
              recipientRole: 'vendor',
              senderId: null,
              type: 'vendor_licence_expiry_warning',
              title: `Licence Expiry Warning (${mostUrgent}d)`,
              message: en,
              channel: vendor.preferredChannel || 'sms',
              deliveryStatus: OUTBOX_STATUS.PENDING,
              payload: { threshold: mostUrgent, en, am },
              relatedResource: { resourceType: 'VendorDocument', resourceId: doc.id }
            }
          });
        });

        warnedCount++;
        digestItems.push({ vendorId: vendor.id, action: 'warned', threshold: mostUrgent });
      }
    }

    if (shouldSuspend) {
      const reason = `Required document '${expiredDocType}' expired`;
      await transitionVendorStatus({
        prismaClient,
        vendorId: vendor.id,
        targetStatus: VENDOR_STATUS.SUSPENDED,
        actorId: null,
        actorType: ACTOR_TYPE.SYSTEM,
        action: 'system.kyc.auto_suspended',
        reason,
        extraVendorData: {
          status: 'suspended',
          suspendedAt: now,
          suspendedReason: reason
        },
        beforeValidate: async (tx, lockedVendor) => {
          await onVendorSuspended(tx, lockedVendor.id);
          await tx.notification.create({
            data: {
              recipientId: lockedVendor.userId,
              recipientRole: 'vendor',
              senderId: null,
              type: 'vendor_kyc_status',
              title: 'KYC Status: SUSPENDED',
              message: 'Your vendor account has been suspended due to an expired licence. Upload a renewed document to restore review.',
              channel: lockedVendor.preferredChannel || 'sms',
              deliveryStatus: OUTBOX_STATUS.PENDING,
              payload: {
                status: VENDOR_STATUS.SUSPENDED,
                reason,
                en: 'Your vendor account has been suspended due to an expired licence. Upload a renewed document to restore review.',
                am: 'የንግድ/ቱሪዝም ፈቃድዎ ጊዜው ስላለፈ መለያዎ ታግዷል። የታደሰ ሰነድ በመላክ ግምገማውን ማስቀጠል ይችላሉ።'
              },
              relatedResource: { resourceType: 'Vendor', resourceId: lockedVendor.id }
            }
          });
        }
      });

      suspendedCount++;
      digestItems.push({ vendorId: vendor.id, action: 'suspended' });
    }
  }

  // Admin daily digest if any warnings or suspensions occurred
  if (digestItems.length > 0 && typeof prismaClient.user?.findMany === 'function') {
    const admins = await prismaClient.user.findMany({
      where: { role: { in: ['admin', 'super_admin'] }, isActive: true },
      select: { id: true }
    });
    for (const admin of admins) {
      await prismaClient.notification.create({
        data: {
          recipientId: admin.id,
          recipientRole: 'admin',
          senderId: null,
          type: 'admin_kyc_expiry_digest',
          title: 'Daily KYC Expiry Digest',
          message: `KYC expiry sweep: ${warnedCount} warning(s), ${suspendedCount} suspension(s).`,
          channel: 'in_app',
          deliveryStatus: OUTBOX_STATUS.SENT,
          payload: { warnedCount, suspendedCount, items: digestItems }
        }
      });
    }
  }

  return { warnedCount, suspendedCount, digestCount: digestItems.length };
}

module.exports = {
  WARNING_THRESHOLDS,
  getAddisAbabaDateStr,
  daysRemainingInAddisAbaba,
  runLicenceExpiryCheck
};
