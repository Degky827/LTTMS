const { prisma } = require('../config/database');
const settlementService = require('../services/settlementService');
const commissionService = require('../services/commissionService');
const { processRefundExecution: executeRefund } = require('../services/paymentRefundService');
const { recordAuditLog } = require('../utils/auditLogger');
const { convertToCSV, sendCSVResponse } = require('../utils/csvExportUtil');

/**
 * Get comprehensive platform-wide financial overview
 */
async function getPlatformFinancialOverview(req, res, next) {
  try {
    const [paymentsAgg, commissionsAgg, settlementsGroups, refundsAgg] = await Promise.all([
      prisma.payment.aggregate({
        where: { status: { in: ['successful', 'success'] } },
        _sum: { amount: true },
        _count: { _all: true }
      }),
      prisma.commissionTransaction.aggregate({
        where: { status: { in: ['earned', 'settled'] } },
        _sum: { commissionAmount: true, vendorEarning: true },
        _count: { _all: true }
      }),
      prisma.settlement.groupBy({
        by: ['status'],
        _sum: { amount: true },
        _count: { _all: true }
      }),
      prisma.refundRequest.aggregate({
        where: { status: 'completed' },
        _sum: { amount: true },
        _count: { _all: true }
      })
    ]);

    const grossVolume = paymentsAgg._sum?.amount || 0;
    const totalPaymentsCount = paymentsAgg._count?._all || 0;
    const platformCommission = commissionsAgg._sum?.commissionAmount || 0;
    const vendorEarnings = commissionsAgg._sum?.vendorEarning || 0;
    const totalRefunded = refundsAgg._sum?.amount || 0;

    let totalSettled = 0;
    let pendingSettlements = 0;
    settlementsGroups.forEach(group => {
      const amt = group._sum?.amount || 0;
      if (group.status === 'completed') totalSettled += amt;
      if (['requested', 'approved', 'processing'].includes(group.status)) pendingSettlements += amt;
    });

    res.status(200).json({
      success: true,
      data: {
        currency: 'ETB',
        grossVolume,
        totalPaymentsCount,
        platformCommission,
        vendorEarnings,
        totalRefunded,
        totalSettled,
        pendingSettlements,
        netPlatformProfit: Math.round((platformCommission - totalRefunded * 0.08) * 100) / 100
      }
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Get all payments (paginated, filterable)
 */
async function getAllPayments(req, res, next) {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const where = {};
    if (req.query.status) where.status = req.query.status;
    if (req.query.search) {
      where.OR = [
        { txRef: { contains: req.query.search, mode: 'insensitive' } },
        { receiptNumber: { contains: req.query.search, mode: 'insensitive' } }
      ];
    }

    const [payments, total] = await Promise.all([
      prisma.payment.findMany({
        where,
        include: {
          user: { select: { id: true, name: true, email: true } },
          vendor: { select: { id: true, businessName: true } },
          booking: { select: { id: true, bookingReference: true, totalAmount: true, date: true } }
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      }),
      prisma.payment.count({ where })
    ]);

    res.status(200).json({
      success: true,
      data: payments,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Get all commissions
 */
async function getAllCommissions(req, res, next) {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const where = {};
    if (req.query.status) where.status = String(req.query.status);
    if (req.query.settlementStatus) where.settlementStatus = String(req.query.settlementStatus);
    if (req.query.vendorId) where.vendorId = String(req.query.vendorId);
    if (req.query.bookingId) where.bookingId = String(req.query.bookingId);
    if (req.query.startDate || req.query.endDate) {
      where.createdAt = {};
      if (req.query.startDate) where.createdAt.gte = new Date(String(req.query.startDate));
      if (req.query.endDate) {
        const end = new Date(String(req.query.endDate));
        end.setHours(23, 59, 59, 999);
        where.createdAt.lte = end;
      }
    }
    if (req.query.search) {
      const q = String(req.query.search).trim();
      if (q) {
        where.OR = [
          { booking: { bookingReference: { contains: q, mode: 'insensitive' } } },
          { bookingId: { contains: q, mode: 'insensitive' } },
          { vendor: { businessName: { contains: q, mode: 'insensitive' } } }
        ];
      }
    }

    const [commissions, total] = await Promise.all([
      prisma.commissionTransaction.findMany({
        where,
        include: {
          vendor: { select: { id: true, businessName: true, businessEmail: true } },
          booking: { select: { id: true, bookingReference: true, totalAmount: true, status: true, date: true } },
          payment: { select: { id: true, txRef: true, paymentMethod: true } },
          invoice: { select: { id: true, invoiceNumber: true, status: true, billingMonth: true } }
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      }),
      prisma.commissionTransaction.count({ where })
    ]);

    res.status(200).json({
      success: true,
      data: commissions,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Get commission rules
 */
async function getCommissionRules(req, res, next) {
  try {
    const rules = await prisma.commissionRule.findMany({
      include: {
        serviceCategory: { select: { id: true, name: true } },
        vendor: { select: { id: true, businessName: true } }
      },
      orderBy: { createdAt: 'desc' }
    });

    res.status(200).json({
      success: true,
      data: rules
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Create a new commission rule
 */
async function createCommissionRule(req, res, next) {
  try {
    const { name, description, serviceCategory, serviceCategoryId, vendor, vendorId, rate, effectiveStartDate, effectiveEndDate, isActive } = req.body;
    const rule = await prisma.commissionRule.create({
      data: {
        name,
        description: description || null,
        serviceCategoryId: serviceCategoryId || serviceCategory || null,
        vendorId: vendorId || vendor || null,
        rate: rate !== undefined ? Number(rate) : 0.05,
        effectiveStartDate: effectiveStartDate ? new Date(effectiveStartDate) : new Date(),
        effectiveEndDate: effectiveEndDate ? new Date(effectiveEndDate) : null,
        isActive: isActive !== undefined ? Boolean(isActive) : true,
        createdById: String(req.user.id || req.user._id)
      }
    });

    await recordAuditLog({
      actorId: String(req.user.id || req.user._id),
      action: 'commission.rule.create',
      targetType: 'CommissionRule',
      targetId: rule.id,
      newState: { name: rule.name, rate: rule.rate, vendorId: rule.vendorId, serviceCategoryId: rule.serviceCategoryId },
      req
    });

    res.status(201).json({
      success: true,
      data: rule
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Update an existing commission rule
 */
async function updateCommissionRule(req, res, next) {
  try {
    const id = String(req.params.ruleId);
    const existing = await prisma.commissionRule.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Commission rule not found' });
    }

    const { name, description, serviceCategory, serviceCategoryId, vendor, vendorId, rate, effectiveStartDate, effectiveEndDate, isActive } = req.body;
    const updateData = {};
    if (name !== undefined) updateData.name = name;
    if (description !== undefined) updateData.description = description;
    if (serviceCategoryId !== undefined || serviceCategory !== undefined) {
      updateData.serviceCategoryId = serviceCategoryId || serviceCategory || null;
    }
    if (vendorId !== undefined || vendor !== undefined) {
      updateData.vendorId = vendorId || vendor || null;
    }
    if (rate !== undefined) updateData.rate = Number(rate);
    if (effectiveStartDate !== undefined) updateData.effectiveStartDate = effectiveStartDate ? new Date(effectiveStartDate) : null;
    if (effectiveEndDate !== undefined) updateData.effectiveEndDate = effectiveEndDate ? new Date(effectiveEndDate) : null;
    if (isActive !== undefined) updateData.isActive = Boolean(isActive);

    const rule = await prisma.commissionRule.update({
      where: { id },
      data: updateData
    });

    await recordAuditLog({
      actorId: String(req.user.id || req.user._id),
      action: 'commission.rule.update',
      targetType: 'CommissionRule',
      targetId: rule.id,
      previousState: { name: existing.name, rate: existing.rate, isActive: existing.isActive },
      newState: updateData,
      req
    });

    res.status(200).json({
      success: true,
      data: rule
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Get all settlement payout requests
 */
async function getAllSettlements(req, res, next) {
  try {
    const where = {};
    if (req.query.status) where.status = req.query.status;
    if (req.query.vendorId) where.vendorId = String(req.query.vendorId);

    const settlements = await prisma.settlement.findMany({
      where,
      include: {
        vendor: { select: { id: true, businessName: true, businessEmail: true, phone: true } },
        requestedBy: { select: { id: true, name: true, email: true } },
        approvedBy: { select: { id: true, name: true, email: true } },
        processedBy: { select: { id: true, name: true, email: true } }
      },
      orderBy: { createdAt: 'desc' }
    });

    res.status(200).json({
      success: true,
      data: settlements
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Admin reviews a settlement payout request (approve or reject)
 */
async function reviewSettlement(req, res, next) {
  try {
    const { action, rejectionReason, notes } = req.body;
    const settlement = await settlementService.reviewSettlement({
      settlementId: req.params.settlementId,
      adminUser: req.user,
      action,
      rejectionReason,
      notes
    });

    res.status(200).json({
      success: true,
      message: `Settlement request ${action}d successfully`,
      data: settlement
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Admin completes settlement payout, disbursing funds and debiting ledger
 */
async function completeSettlement(req, res, next) {
  try {
    const { providerReference, notes } = req.body;
    const settlement = await settlementService.completeSettlement({
      settlementId: req.params.settlementId,
      adminUser: req.user,
      providerReference,
      notes
    });

    res.status(200).json({
      success: true,
      message: 'Settlement payout completed and vendor ledger debited successfully',
      data: settlement
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Process and execute an approved financial refund
 */
async function processRefund(req, res, next) {
  try {
    const result = await executeRefund(req.params.refundId, req.user);

    res.status(200).json({
      success: true,
      message: 'Refund executed successfully: booking updated, capacity released, commission reversed, and vendor ledger debited',
      data: result
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Get & Update global commission settings (default 5%, 0-10% range, onboarding 0%, settlement mode)
 */
async function getCommissionSettings(req, res, next) {
  try {
    const settings = await commissionService.getCommissionSettings();
    res.status(200).json({ success: true, data: settings });
  } catch (error) {
    next(error);
  }
}

async function updateCommissionSettings(req, res, next) {
  try {
    const updated = await commissionService.updateCommissionSettings(req.body, req.user);
    res.status(200).json({
      success: true,
      message: 'Commission settings updated successfully',
      data: updated
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Platform Revenue Summary (earned vs collected vs pending/outstanding + daily/monthly/yearly)
 */
async function getRevenueSummary(req, res, next) {
  try {
    const period = ['daily', 'monthly', 'yearly'].includes(req.query.period) ? req.query.period : 'monthly';
    const summary = await commissionService.getPlatformRevenueSummary({ period });
    res.status(200).json({ success: true, data: summary });
  } catch (error) {
    next(error);
  }
}

/**
 * Vendor Commission Summary + Monthly Invoices
 */
async function getCommissionInvoices(req, res, next) {
  try {
    const where = {};
    if (req.query.status) where.status = String(req.query.status);
    if (req.query.vendorId) where.vendorId = String(req.query.vendorId);
    if (req.query.billingMonth) where.billingMonth = String(req.query.billingMonth);

    const [invoices, vendorAgg] = await Promise.all([
      prisma.commissionInvoice.findMany({
        where,
        include: {
          vendor: { select: { id: true, businessName: true, businessEmail: true, phone: true } }
        },
        orderBy: [{ billingMonth: 'desc' }, { createdAt: 'desc' }]
      }),
      prisma.commissionTransaction.groupBy({
        by: ['vendorId'],
        where: { status: { in: ['earned', 'adjusted'] } },
        _sum: { totalBookingAmount: true, commissionAmount: true, collectedAmount: true },
        _count: { _all: true }
      })
    ]);

    const vendorIds = vendorAgg.map((v) => v.vendorId);
    const vendors = vendorIds.length
      ? await prisma.vendor.findMany({
          where: { id: { in: vendorIds } },
          select: { id: true, businessName: true, businessEmail: true, onboardingZeroCommissionUntil: true }
        })
      : [];
    const vendorMap = new Map(vendors.map((v) => [v.id, v]));

    const vendorBalances = vendorAgg.map((g) => {
      const v = vendorMap.get(g.vendorId);
      const earned = Number(g._sum?.commissionAmount || 0);
      const collected = Number(g._sum?.collectedAmount || 0);
      return {
        vendorId: g.vendorId,
        businessName: v?.businessName || 'Vendor',
        businessEmail: v?.businessEmail || '',
        bookingsCount: g._count?._all || 0,
        totalBookingAmount: Math.round(Number(g._sum?.totalBookingAmount || 0) * 100) / 100,
        totalCommissionEarned: Math.round(earned * 100) / 100,
        totalCommissionCollected: Math.round(collected * 100) / 100,
        commissionOwed: Math.round(Math.max(0, earned - collected) * 100) / 100
      };
    });

    res.status(200).json({
      success: true,
      data: {
        invoices,
        vendorBalances
      }
    });
  } catch (error) {
    next(error);
  }
}

async function generateMonthlyInvoices(req, res, next) {
  try {
    const invoices = await commissionService.generateMonthlyInvoices({
      billingMonth: req.body?.billingMonth,
      adminUser: req.user
    });
    res.status(201).json({
      success: true,
      message: `Generated/updated ${invoices.length} monthly commission invoice(s)`,
      data: invoices
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Platform Commission Settlements Received (aggregator_split / monthly_vendor_payment)
 */
async function getCommissionSettlements(req, res, next) {
  try {
    const where = {};
    if (req.query.settlementMethod) where.settlementMethod = String(req.query.settlementMethod);
    if (req.query.vendorId) where.vendorId = String(req.query.vendorId);
    if (req.query.status) where.status = String(req.query.status);

    const settlements = await prisma.commissionSettlement.findMany({
      where,
      include: {
        vendor: { select: { id: true, businessName: true, businessEmail: true } },
        invoice: { select: { id: true, invoiceNumber: true, billingMonth: true } }
      },
      orderBy: { settlementDate: 'desc' }
    });

    res.status(200).json({ success: true, data: settlements });
  } catch (error) {
    next(error);
  }
}

async function createCommissionSettlement(req, res, next) {
  try {
    const settlement = await commissionService.recordCommissionSettlement(req.body, req.user);
    res.status(201).json({
      success: true,
      message: 'Commission settlement recorded successfully',
      data: settlement
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Filterable Commission Financial Report CSV Export (Excel-compatible UTF-8)
 */
async function exportCommissionReport(req, res, next) {
  try {
    const where = {};
    if (req.query.vendorId) where.vendorId = String(req.query.vendorId);
    if (req.query.bookingId) where.bookingId = String(req.query.bookingId);
    if (req.query.settlementStatus) where.settlementStatus = String(req.query.settlementStatus);
    if (req.query.status) where.status = String(req.query.status);
    if (req.query.startDate || req.query.endDate) {
      where.createdAt = {};
      if (req.query.startDate) where.createdAt.gte = new Date(String(req.query.startDate));
      if (req.query.endDate) {
        const end = new Date(String(req.query.endDate));
        end.setHours(23, 59, 59, 999);
        where.createdAt.lte = end;
      }
    }

    const rows = await prisma.commissionTransaction.findMany({
      where,
      include: {
        vendor: { select: { businessName: true } },
        booking: { select: { bookingReference: true, status: true } }
      },
      orderBy: { createdAt: 'desc' }
    });

    const records = rows.map((r) => ({
      bookingReference: r.booking?.bookingReference || r.bookingId,
      vendor: r.vendor?.businessName || r.vendorId,
      bookingAmount: r.totalBookingAmount,
      commissionRatePct: `${Math.round(Number(r.commissionRate || 0) * 10000) / 100}%`,
      commissionAmount: r.commissionAmount,
      collectedAmount: r.collectedAmount || 0,
      outstandingAmount: Math.max(0, Math.round((Number(r.commissionAmount || 0) - Number(r.collectedAmount || 0)) * 100) / 100),
      adjustedAmount: r.adjustedAmount || 0,
      vendorEarning: r.vendorEarning,
      status: r.status,
      settlementStatus: r.settlementStatus || 'pending',
      createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : ''
    }));

    const fields = [
      { label: 'Booking Ref', value: 'bookingReference' },
      { label: 'Vendor', value: 'vendor' },
      { label: 'Booking Amount (ETB)', value: 'bookingAmount' },
      { label: 'Commission Rate', value: 'commissionRatePct' },
      { label: 'Commission Earned (ETB)', value: 'commissionAmount' },
      { label: 'Collected (ETB)', value: 'collectedAmount' },
      { label: 'Outstanding (ETB)', value: 'outstandingAmount' },
      { label: 'Refund Adjusted (ETB)', value: 'adjustedAmount' },
      { label: 'Vendor Earnings (ETB)', value: 'vendorEarning' },
      { label: 'Status', value: 'status' },
      { label: 'Settlement Status', value: 'settlementStatus' },
      { label: 'Date', value: 'createdAt' }
    ];

    const csv = convertToCSV(records, fields);
    return sendCSVResponse(res, `lttms-commission-report-${Date.now()}`, csv);
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getPlatformFinancialOverview,
  getAllPayments,
  getAllCommissions,
  getCommissionRules,
  createCommissionRule,
  updateCommissionRule,
  getCommissionSettings,
  updateCommissionSettings,
  getRevenueSummary,
  getCommissionInvoices,
  generateMonthlyInvoices,
  getCommissionSettlements,
  createCommissionSettlement,
  exportCommissionReport,
  getAllSettlements,
  reviewSettlement,
  completeSettlement,
  processRefund
};
