const { prisma } = require('../config/database');
const settlementService = require('../services/settlementService');
const { processRefundExecution: executeRefund } = require('../services/paymentRefundService');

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
    if (req.query.status) where.status = req.query.status;
    if (req.query.vendorId) where.vendorId = String(req.query.vendorId);

    const [commissions, total] = await Promise.all([
      prisma.commissionTransaction.findMany({
        where,
        include: {
          vendor: { select: { id: true, businessName: true, businessEmail: true } },
          booking: { select: { id: true, bookingReference: true, totalAmount: true } },
          payment: { select: { id: true, txRef: true, paymentMethod: true } }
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
        rate: rate !== undefined ? Number(rate) : 0.08,
        effectiveStartDate: effectiveStartDate ? new Date(effectiveStartDate) : new Date(),
        effectiveEndDate: effectiveEndDate ? new Date(effectiveEndDate) : null,
        isActive: isActive !== undefined ? Boolean(isActive) : true,
        createdById: String(req.user.id || req.user._id)
      }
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

module.exports = {
  getPlatformFinancialOverview,
  getAllPayments,
  getAllCommissions,
  getCommissionRules,
  createCommissionRule,
  updateCommissionRule,
  getAllSettlements,
  reviewSettlement,
  completeSettlement,
  processRefund
};
