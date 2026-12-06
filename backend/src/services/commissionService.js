const { prisma } = require('../config/database');
const logger = require('../utils/logger');

const DEFAULT_PLATFORM_COMMISSION_RATE = 0.08; // 8% default platform rate

/**
 * Determine active commission rate for a vendor and service/category
 */
async function resolveCommissionRule({ vendorId = null, categoryId = null }) {
  const now = new Date();

  const dateFilter = {
    isActive: true,
    effectiveStartDate: { lte: now },
    OR: [{ effectiveEndDate: null }, { effectiveEndDate: { gte: now } }]
  };

  if (vendorId) {
    const vendorRule = await prisma.commissionRule.findFirst({
      where: {
        vendorId: String(vendorId),
        ...dateFilter
      },
      orderBy: { createdAt: 'desc' }
    });

    if (vendorRule) {
      return {
        ruleId: vendorRule.id,
        ruleName: vendorRule.name,
        rate: vendorRule.rate,
        type: 'vendor_override'
      };
    }
  }

  if (categoryId) {
    const categoryRule = await prisma.commissionRule.findFirst({
      where: {
        serviceCategoryId: String(categoryId),
        vendorId: null,
        ...dateFilter
      },
      orderBy: { createdAt: 'desc' }
    });

    if (categoryRule) {
      return {
        ruleId: categoryRule.id,
        ruleName: categoryRule.name,
        rate: categoryRule.rate,
        type: 'category_rule'
      };
    }
  }

  const globalRule = await prisma.commissionRule.findFirst({
    where: {
      vendorId: null,
      serviceCategoryId: null,
      ...dateFilter
    },
    orderBy: { createdAt: 'desc' }
  });

  if (globalRule) {
    return {
      ruleId: globalRule.id,
      ruleName: globalRule.name,
      rate: globalRule.rate,
      type: 'global_configured'
    };
  }

  return {
    ruleId: null,
    ruleName: 'Default Platform Commission (8%)',
    rate: DEFAULT_PLATFORM_COMMISSION_RATE,
    type: 'standard_default'
  };
}

/**
 * Calculate and record a commission transaction for a completed payment
 */
async function calculateAndRecordCommission({ booking, payment }) {
  if (!booking || !payment) {
    throw new Error('Booking and Payment are required for commission calculation');
  }

  const bookingId = String(booking.id || booking._id);
  const paymentId = String(payment.id || payment._id);

  const existing = await prisma.commissionTransaction.findFirst({
    where: {
      OR: [
        { paymentId },
        { bookingId }
      ]
    }
  });

  if (existing) {
    logger.info({ bookingId, commissionId: existing.id }, 'Commission transaction already exists');
    return existing;
  }

  const grossAmount = Math.round(Number(payment.amount || booking.totalAmount) * 100) / 100;
  const vendorId = String(
    booking.vendorId ||
    booking.vendor?.id ||
    booking.vendor?._id ||
    booking.vendor ||
    booking.service?.vendorId ||
    booking.service?.vendor ||
    payment.vendorId ||
    payment.vendor
  );
  const categoryId = booking.service?.categoryRefId || booking.service?.categoryRef || null;

  const rule = await resolveCommissionRule({ vendorId, categoryId });
  const commissionRate = rule.rate;

  const commissionAmount = Math.round(grossAmount * commissionRate * 100) / 100;
  const vendorEarning = Math.round((grossAmount - commissionAmount) * 100) / 100;

  const commission = await prisma.commissionTransaction.create({
    data: {
      bookingId,
      paymentId,
      vendorId,
      totalBookingAmount: grossAmount,
      commissionRate,
      commissionAmount,
      vendorEarning,
      currency: payment.currency || 'ETB',
      calculationRule: rule.type,
      ruleSnapshot: {
        ruleId: rule.ruleId,
        ruleName: rule.ruleName,
        rate: rule.rate,
        calculatedAt: new Date().toISOString()
      },
      status: 'earned'
    }
  });

  logger.info(
    {
      bookingId,
      grossAmount,
      commissionAmount,
      vendorEarning,
      commissionRate
    },
    'Commission transaction created'
  );

  return commission;
}

/**
 * Reverse or adjust commission upon refund approval
 */
async function reverseCommission({ bookingId, refundAmount }) {
  const commission = await prisma.commissionTransaction.findFirst({
    where: {
      bookingId: String(bookingId),
      status: { in: ['earned', 'pending'] }
    }
  });

  if (!commission) {
    return null;
  }

  const grossAmount = commission.totalBookingAmount;
  const ratio = Math.min(1, refundAmount / grossAmount);

  const reversedCommission = Math.round(commission.commissionAmount * ratio * 100) / 100;
  const reversedVendorShare = Math.round(commission.vendorEarning * ratio * 100) / 100;

  let updated = commission;
  if (ratio >= 0.999) {
    updated = await prisma.commissionTransaction.update({
      where: { id: commission.id },
      data: { status: 'reversed' }
    });
  }

  return {
    commissionId: updated.id,
    reversedCommission,
    reversedVendorShare,
    isFullReversal: updated.status === 'reversed'
  };
}

module.exports = {
  DEFAULT_PLATFORM_COMMISSION_RATE,
  resolveCommissionRule,
  calculateAndRecordCommission,
  reverseCommission
};
