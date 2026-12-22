const crypto = require('crypto');
const { prisma } = require('../config/database');
const logger = require('../utils/logger');
const { recordAuditLog } = require('../utils/auditLogger');

const FALLBACK_DEFAULT_RATE = 0.05; // 5% platform default stored in CommissionSettings
const MAX_COMMISSION_RATE = 0.10;   // 10% maximum allowed admin rate

/**
 * Retrieve global commission settings from database (creating default 5% record if absent)
 */
async function getCommissionSettings() {
  try {
    if (prisma.commissionSettings?.findUnique) {
      const existing = await prisma.commissionSettings.findUnique({ where: { id: 'default' } });
      if (existing) return existing;
      if (prisma.commissionSettings?.create) {
        return await prisma.commissionSettings.create({
          data: {
            id: 'default',
            defaultRate: FALLBACK_DEFAULT_RATE,
            onboardingZeroEnabled: false,
            onboardingZeroDays: 30,
            settlementMode: 'monthly_vendor_payment'
          }
        });
      }
    }
  } catch (err) {
    logger.warn({ err: err.message }, 'Fallback to default commission settings');
  }

  return {
    id: 'default',
    defaultRate: FALLBACK_DEFAULT_RATE,
    onboardingZeroEnabled: false,
    onboardingZeroDays: 30,
    settlementMode: 'monthly_vendor_payment'
  };
}

/**
 * Update global commission settings (0-10% rate, onboarding 0% toggle, settlement mode)
 */
async function updateCommissionSettings(payload, adminUser) {
  const rate = Number(payload.defaultRate);
  if (Number.isNaN(rate) || rate < 0 || rate > MAX_COMMISSION_RATE) {
    const err = new Error('Commission rate must be between 0% and 10% (0.00 - 0.10)');
    err.statusCode = 400;
    throw err;
  }

  const prev = await getCommissionSettings();
  const adminId = adminUser ? String(adminUser.id || adminUser._id) : null;

  const data = {
    defaultRate: Math.round(rate * 10000) / 10000,
    onboardingZeroEnabled:
      payload.onboardingZeroEnabled !== undefined
        ? Boolean(payload.onboardingZeroEnabled)
        : prev.onboardingZeroEnabled,
    onboardingZeroDays:
      payload.onboardingZeroDays !== undefined
        ? Math.max(0, Math.min(365, parseInt(payload.onboardingZeroDays, 10) || 30))
        : prev.onboardingZeroDays,
    settlementMode: payload.settlementMode || prev.settlementMode || 'monthly_vendor_payment',
    updatedById: adminId
  };

  const updated = await prisma.commissionSettings.upsert({
    where: { id: 'default' },
    update: data,
    create: { id: 'default', ...data }
  });

  if (adminId) {
    await recordAuditLog({
      actorId: adminId,
      action: 'commission.settings.update',
      targetType: 'CommissionSettings',
      targetId: 'default',
      previousState: {
        defaultRate: prev.defaultRate,
        onboardingZeroEnabled: prev.onboardingZeroEnabled,
        onboardingZeroDays: prev.onboardingZeroDays,
        settlementMode: prev.settlementMode
      },
      newState: data
    });
  }

  return updated;
}

/**
 * Determine active commission rate for a vendor and service/category
 */
async function resolveCommissionRule({ vendorId = null, categoryId = null }) {
  const now = new Date();
  const settings = await getCommissionSettings();

  if (vendorId && prisma.vendor?.findUnique) {
    try {
      const vendor = await prisma.vendor.findUnique({
        where: { id: String(vendorId) },
        select: { id: true, approvedAt: true, onboardingZeroCommissionUntil: true }
      });

      if (vendor) {
        if (vendor.onboardingZeroCommissionUntil && new Date(vendor.onboardingZeroCommissionUntil) > now) {
          return {
            ruleId: null,
            ruleName: 'Vendor Onboarding 0% Rate',
            rate: 0,
            type: 'vendor_onboarding_zero'
          };
        }
        if (settings.onboardingZeroEnabled && vendor.approvedAt) {
          const graceEnd = new Date(
            new Date(vendor.approvedAt).getTime() + (settings.onboardingZeroDays || 30) * 86400000
          );
          if (graceEnd > now) {
            return {
              ruleId: null,
              ruleName: `Vendor Onboarding 0% (${settings.onboardingZeroDays} days)`,
              rate: 0,
              type: 'vendor_onboarding_zero'
            };
          }
        }
      }
    } catch {
      // Ignore if vendor delegate is mocked without select
    }
  }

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

  const configuredRate = Number(settings.defaultRate ?? FALLBACK_DEFAULT_RATE);
  return {
    ruleId: null,
    ruleName: `Platform Default Commission (${Math.round(configuredRate * 10000) / 100}%)`,
    rate: configuredRate,
    type: 'standard_default'
  };
}

/**
 * Calculate and record a commission transaction for an eligible booking/order/payment (idempotent)
 */
async function calculateAndRecordCommission({ booking = null, order = null, orderId: rawOrderId = null, payment = null }) {
  const bookingId = booking ? String(booking.id || booking._id) : null;
  const orderId = order ? String(order.id || order._id) : (rawOrderId ? String(rawOrderId) : null);

  if ((bookingId && orderId) || (!bookingId && !orderId)) {
    throw new Error('Exactly one of booking or orderId is required for commission calculation');
  }

  const paymentId = payment ? String(payment.id || payment._id) : null;

  const existing = await prisma.commissionTransaction.findFirst({
    where: {
      OR: [
        ...(paymentId ? [{ paymentId }] : []),
        ...(bookingId ? [{ bookingId }] : []),
        ...(orderId ? [{ orderId }] : [])
      ]
    }
  });

  if (existing) {
    logger.info({ bookingId, orderId, commissionId: existing.id }, 'Commission transaction already exists');
    return existing;
  }

  const source = booking || order || {};
  const grossAmount = Math.round(Number(payment?.amount || source.totalAmount || 0) * 100) / 100;
  const vendorId = String(
    source.vendorId ||
    source.vendor?.id ||
    source.vendor?._id ||
    source.vendor ||
    source.service?.vendorId ||
    source.service?.vendor ||
    payment?.vendorId ||
    payment?.vendor
  );
  const categoryId = source.service?.categoryRefId || source.service?.categoryRef || null;

  const [rule, settings] = await Promise.all([
    resolveCommissionRule({ vendorId, categoryId }),
    getCommissionSettings()
  ]);

  const commissionRate = rule.rate;
  const commissionAmount = Math.round(grossAmount * commissionRate * 100) / 100;
  const vendorEarning = Math.round((grossAmount - commissionAmount) * 100) / 100;
  const isPayOnPickup = payment?.paymentMethod === 'pay_on_pickup';
  const isSplitCollected =
    !isPayOnPickup &&
    (settings.settlementMode === 'aggregator_split' || payment?.provider === 'chapa_split');

  const commission = await prisma.commissionTransaction.create({
    data: {
      ...(bookingId ? { bookingId } : { orderId }),
      paymentId,
      vendorId,
      totalBookingAmount: grossAmount,
      commissionRate,
      commissionAmount,
      vendorEarning,
      collectedAmount: isSplitCollected ? commissionAmount : 0,
      adjustedAmount: 0,
      currency: payment?.currency || source.currency || 'ETB',
      calculationRule: rule.type,
      ruleSnapshot: {
        ruleId: rule.ruleId,
        ruleName: rule.ruleName,
        rate: rule.rate,
        settlementMode: isPayOnPickup ? 'pay_on_pickup_ledger' : settings.settlementMode,
        calculatedAt: new Date().toISOString()
      },
      status: 'earned',
      settlementStatus: isSplitCollected ? 'collected' : 'pending',
      settledAt: isSplitCollected ? new Date() : null
    }
  });

  logger.info(
    { bookingId, orderId, grossAmount, commissionAmount, vendorEarning, commissionRate },
    'Commission transaction created'
  );

  return commission;
}

/**
 * Reverse or adjust commission upon full or partial refund
 */
async function reverseCommission({ bookingId, refundAmount, reason = 'Booking refunded' }) {
  const commission = await prisma.commissionTransaction.findFirst({
    where: {
      bookingId: String(bookingId),
      status: { in: ['earned', 'pending', 'adjusted'] }
    }
  });

  if (!commission) {
    return null;
  }

  const grossAmount = commission.totalBookingAmount || 1;
  const ratio = Math.min(1, Math.max(0, Number(refundAmount) / grossAmount));

  const reversedCommission = Math.round(commission.commissionAmount * ratio * 100) / 100;
  const reversedVendorShare = Math.round(commission.vendorEarning * ratio * 100) / 100;
  const isFullReversal = ratio >= 0.999;

  const newCommissionAmount = isFullReversal
    ? 0
    : Math.max(0, Math.round((commission.commissionAmount - reversedCommission) * 100) / 100);
  const newVendorEarning = isFullReversal
    ? 0
    : Math.max(0, Math.round((commission.vendorEarning - reversedVendorShare) * 100) / 100);
  const newAdjustedAmount = Math.round(((commission.adjustedAmount || 0) + reversedCommission) * 100) / 100;

  const updated = await prisma.commissionTransaction.update({
    where: { id: commission.id },
    data: {
      status: isFullReversal ? 'reversed' : 'adjusted',
      settlementStatus: isFullReversal ? 'reversed' : 'adjusted',
      commissionAmount: newCommissionAmount,
      vendorEarning: newVendorEarning,
      adjustedAmount: newAdjustedAmount,
      adjustmentReason: reason
    }
  });

  return {
    commissionId: updated.id,
    reversedCommission,
    reversedVendorShare,
    isFullReversal
  };
}

/**
 * Aggregate Platform Revenue: earned vs collected vs pending/outstanding + daily/monthly/yearly breakdown
 */
async function getPlatformRevenueSummary({ period = 'monthly' } = {}) {
  const [transactions, settlements] = await Promise.all([
    prisma.commissionTransaction.findMany({
      select: {
        id: true,
        totalBookingAmount: true,
        commissionAmount: true,
        collectedAmount: true,
        adjustedAmount: true,
        status: true,
        settlementStatus: true,
        createdAt: true
      },
      orderBy: { createdAt: 'asc' }
    }),
    prisma.commissionSettlement?.findMany
      ? prisma.commissionSettlement.findMany({
          where: { status: 'received' },
          select: { amount: true, settlementDate: true, settlementMethod: true }
        })
      : Promise.resolve([])
  ]);

  let totalCommissionEarned = 0;
  let totalBookingVolume = 0;
  let totalRefundAdjustments = 0;
  let collectedFromTx = 0;
  let pendingCommission = 0;

  const bucketMap = new Map();

  for (const tx of transactions) {
    const earned = Number(tx.commissionAmount || 0);
    const collected = Number(tx.collectedAmount || 0);
    const adjusted = Number(tx.adjustedAmount || 0);
    const gross = Number(tx.totalBookingAmount || 0);

    totalRefundAdjustments += adjusted;

    if (tx.status !== 'reversed') {
      totalCommissionEarned += earned;
      totalBookingVolume += gross;
      collectedFromTx += Math.min(earned, collected);
      if (tx.settlementStatus === 'pending' || tx.settlementStatus === 'partially_collected') {
        pendingCommission += Math.max(0, earned - collected);
      }
    }

    const d = new Date(tx.createdAt);
    const key =
      period === 'daily'
        ? d.toISOString().slice(0, 10)
        : period === 'yearly'
        ? String(d.getUTCFullYear())
        : d.toISOString().slice(0, 7);

    const bucket = bucketMap.get(key) || {
      period: key,
      bookingsCount: 0,
      grossVolume: 0,
      commissionEarned: 0,
      commissionCollected: 0,
      commissionPending: 0
    };

    bucket.bookingsCount += 1;
    if (tx.status !== 'reversed') {
      bucket.grossVolume = Math.round((bucket.grossVolume + gross) * 100) / 100;
      bucket.commissionEarned = Math.round((bucket.commissionEarned + earned) * 100) / 100;
      bucket.commissionCollected = Math.round((bucket.commissionCollected + Math.min(earned, collected)) * 100) / 100;
      bucket.commissionPending = Math.round(Math.max(0, bucket.commissionEarned - bucket.commissionCollected) * 100) / 100;
    }
    bucketMap.set(key, bucket);
  }

  const totalSettlementsReceived = settlements.reduce((s, item) => s + Number(item.amount || 0), 0);
  const collectedCommission = Math.round(Math.max(collectedFromTx, totalSettlementsReceived) * 100) / 100;
  totalCommissionEarned = Math.round(totalCommissionEarned * 100) / 100;
  const outstandingCommission = Math.round(Math.max(0, totalCommissionEarned - collectedCommission) * 100) / 100;

  return {
    currency: 'ETB',
    totalBookingVolume: Math.round(totalBookingVolume * 100) / 100,
    totalCommissionEarned,
    collectedCommission,
    pendingCommission: Math.round(pendingCommission * 100) / 100,
    outstandingCommission,
    totalRefundAdjustments: Math.round(totalRefundAdjustments * 100) / 100,
    period,
    breakdown: Array.from(bucketMap.values())
  };
}

/**
 * Generate monthly vendor commission invoices for a given YYYY-MM
 */
async function generateMonthlyInvoices({ billingMonth, adminUser }) {
  const month = billingMonth || new Date().toISOString().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) {
    const err = new Error('billingMonth must be in YYYY-MM format');
    err.statusCode = 400;
    throw err;
  }

  const [yearNum, monthNum] = month.split('-').map(Number);
  const start = new Date(Date.UTC(yearNum, monthNum - 1, 1, 0, 0, 0));
  const end = new Date(Date.UTC(yearNum, monthNum, 1, 0, 0, 0));
  const dueDate = new Date(Date.UTC(yearNum, monthNum, 15, 23, 59, 59));

  const transactions = await prisma.commissionTransaction.findMany({
    where: {
      createdAt: { gte: start, lt: end },
      status: { in: ['earned', 'adjusted'] },
      commissionAmount: { gt: 0 }
    }
  });

  const byVendor = new Map();
  for (const tx of transactions) {
    const group = byVendor.get(tx.vendorId) || [];
    group.push(tx);
    byVendor.set(tx.vendorId, group);
  }

  const generated = [];
  for (const [vendorId, txList] of byVendor.entries()) {
    const totalBookings = txList.length;
    const totalBookingAmount = Math.round(txList.reduce((s, t) => s + Number(t.totalBookingAmount || 0), 0) * 100) / 100;
    const totalCommission = Math.round(txList.reduce((s, t) => s + Number(t.commissionAmount || 0), 0) * 100) / 100;
    const paidAmount = Math.round(txList.reduce((s, t) => s + Number(t.collectedAmount || 0), 0) * 100) / 100;
    const outstandingAmount = Math.round(Math.max(0, totalCommission - paidAmount) * 100) / 100;
    const status = outstandingAmount <= 0 ? 'paid' : dueDate < new Date() ? 'overdue' : 'pending';
    const invoiceNumber = `INV-${month.replace('-', '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const existing = await prisma.commissionInvoice.findUnique({
      where: { vendorId_billingMonth: { vendorId, billingMonth: month } }
    });

    const invoice = existing
      ? await prisma.commissionInvoice.update({
          where: { id: existing.id },
          data: {
            totalBookings,
            totalBookingAmount,
            totalCommission,
            paidAmount,
            outstandingAmount,
            status: existing.status === 'paid' ? 'paid' : status
          }
        })
      : await prisma.commissionInvoice.create({
          data: {
            invoiceNumber,
            vendorId,
            billingMonth: month,
            totalBookings,
            totalBookingAmount,
            totalCommission,
            paidAmount,
            outstandingAmount,
            status,
            dueDate,
            paidAt: status === 'paid' ? new Date() : null
          }
        });

    await prisma.commissionTransaction.updateMany({
      where: { id: { in: txList.map((t) => t.id) } },
      data: { invoiceId: invoice.id }
    });

    generated.push(invoice);
  }

  if (adminUser) {
    await recordAuditLog({
      actorId: String(adminUser.id || adminUser._id),
      action: 'commission.invoices.generate',
      targetType: 'CommissionInvoice',
      targetId: month,
      newState: { billingMonth: month, count: generated.length }
    });
  }

  return generated;
}

/**
 * Record an actual commission settlement received by the platform
 */
async function recordCommissionSettlement(payload, adminUser) {
  const amount = Math.round(Number(payload.amount || 0) * 100) / 100;
  if (amount <= 0) {
    const err = new Error('Settlement amount must be greater than zero');
    err.statusCode = 400;
    throw err;
  }

  const adminId = adminUser ? String(adminUser.id || adminUser._id) : null;
  const settlementReference =
    (payload.settlementReference && String(payload.settlementReference).trim()) ||
    `CSET-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

  const settlement = await prisma.commissionSettlement.create({
    data: {
      settlementReference,
      vendorId: payload.vendorId ? String(payload.vendorId) : null,
      invoiceId: payload.invoiceId ? String(payload.invoiceId) : null,
      amount,
      settlementMethod: payload.settlementMethod || 'monthly_vendor_payment',
      settlementDate: payload.settlementDate ? new Date(payload.settlementDate) : new Date(),
      status: 'received',
      recordedById: adminId,
      notes: payload.notes ? String(payload.notes).trim() : null
    },
    include: {
      vendor: { select: { id: true, businessName: true } },
      invoice: { select: { id: true, invoiceNumber: true, billingMonth: true } }
    }
  });

  if (payload.invoiceId) {
    const invoice = await prisma.commissionInvoice.findUnique({ where: { id: String(payload.invoiceId) } });
    if (invoice) {
      const nextPaid = Math.round((Number(invoice.paidAmount || 0) + amount) * 100) / 100;
      const nextOutstanding = Math.round(Math.max(0, Number(invoice.totalCommission) - nextPaid) * 100) / 100;
      const nextStatus = nextOutstanding <= 0 ? 'paid' : invoice.status;
      await prisma.commissionInvoice.update({
        where: { id: invoice.id },
        data: {
          paidAmount: nextPaid,
          outstandingAmount: nextOutstanding,
          status: nextStatus,
          paidAt: nextStatus === 'paid' ? new Date() : null
        }
      });

      if (nextStatus === 'paid') {
        const linkedTxs = await prisma.commissionTransaction.findMany({ where: { invoiceId: invoice.id } });
        for (const tx of linkedTxs) {
          await prisma.commissionTransaction.update({
            where: { id: tx.id },
            data: {
              collectedAmount: tx.commissionAmount,
              settlementStatus: 'collected',
              settledAt: new Date()
            }
          });
        }
      }
    }
  } else if (payload.vendorId) {
    const pendingTxs = await prisma.commissionTransaction.findMany({
      where: {
        vendorId: String(payload.vendorId),
        settlementStatus: { in: ['pending', 'partially_collected'] },
        status: { in: ['earned', 'adjusted'] }
      },
      orderBy: { createdAt: 'asc' }
    });

    let remaining = amount;
    for (const tx of pendingTxs) {
      if (remaining <= 0) break;
      const owed = Math.max(0, Number(tx.commissionAmount) - Number(tx.collectedAmount || 0));
      if (owed <= 0) continue;
      const applied = Math.min(remaining, owed);
      const nextCollected = Math.round((Number(tx.collectedAmount || 0) + applied) * 100) / 100;
      const fullyCollected = nextCollected >= Number(tx.commissionAmount) - 0.01;
      await prisma.commissionTransaction.update({
        where: { id: tx.id },
        data: {
          collectedAmount: nextCollected,
          settlementStatus: fullyCollected ? 'collected' : 'partially_collected',
          settledAt: fullyCollected ? new Date() : null
        }
      });
      remaining = Math.round((remaining - applied) * 100) / 100;
    }
  }

  if (adminId) {
    await recordAuditLog({
      actorId: adminId,
      action: 'commission.settlement.recorded',
      targetType: 'CommissionSettlement',
      targetId: settlement.id,
      newState: {
        settlementReference,
        amount,
        settlementMethod: settlement.settlementMethod,
        vendorId: settlement.vendorId,
        invoiceId: settlement.invoiceId
      }
    });
  }

  return settlement;
}

module.exports = {
  FALLBACK_DEFAULT_RATE,
  MAX_COMMISSION_RATE,
  getCommissionSettings,
  updateCommissionSettings,
  resolveCommissionRule,
  calculateAndRecordCommission,
  reverseCommission,
  getPlatformRevenueSummary,
  generateMonthlyInvoices,
  recordCommissionSettlement
};
