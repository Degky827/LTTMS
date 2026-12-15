const { prisma } = require('../config/database');
const vendorLedgerService = require('../services/vendorLedgerService');
const settlementService = require('../services/settlementService');
const { createNotification } = require('../services/notificationService');

/**
 * Helper to resolve the authenticated vendor profile
 */
async function resolveVendor(userId) {
  const vendor = await prisma.vendor.findUnique({ where: { userId: String(userId) } });
  if (!vendor) {
    const error = new Error('Vendor profile not found for this user account');
    error.statusCode = 404;
    throw error;
  }
  return vendor;
}

/**
 * Get vendor financial dashboard overview
 */
async function getOverview(req, res, next) {
  try {
    const vendor = await resolveVendor(req.user.id || req.user._id);
    const overview = await vendorLedgerService.getFinancialOverview(vendor.id);

    res.status(200).json({
      success: true,
      data: {
        vendor: {
          id: vendor.id,
          businessName: vendor.businessName,
          payoutDetails: null
        },
        ...overview
      }
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Get vendor financial ledger transactions (paginated)
 */
async function getTransactions(req, res, next) {
  try {
    const vendor = await resolveVendor(req.user.id || req.user._id);

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const where = { vendorId: vendor.id };
    if (req.query.entryType) {
      where.entryType = req.query.entryType;
    }

    const [entries, total] = await Promise.all([
      prisma.vendorLedger.findMany({
        where,
        include: {
          booking: { select: { id: true, bookingReference: true, totalAmount: true, date: true } },
          payment: { select: { id: true, txRef: true, paymentMethod: true, status: true } },
          settlementRef: { select: { id: true, settlementReference: true, status: true, payoutMethod: true } }
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      }),
      prisma.vendorLedger.count({ where })
    ]);

    res.status(200).json({
      success: true,
      data: entries,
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
 * Get vendor commission records
 */
async function getCommissions(req, res, next) {
  try {
    const vendor = await resolveVendor(req.user.id || req.user._id);

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const where = { vendorId: vendor.id };
    if (req.query.status) {
      where.status = req.query.status;
    }

    const [commissions, total] = await Promise.all([
      prisma.commissionTransaction.findMany({
        where,
        include: {
          booking: { select: { id: true, bookingReference: true, totalAmount: true, date: true } },
          payment: { select: { id: true, txRef: true, paymentMethod: true } }
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      }),
      prisma.commissionTransaction.count({ where })
    ]);

    const normalized = commissions.map((c) => ({
      ...c,
      vendorNetAmount: Number(c.vendorEarning || 0)
    }));

    res.status(200).json({
      success: true,
      data: normalized,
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
 * Get vendor settlement payout requests
 */
async function getSettlements(req, res, next) {
  try {
    const vendor = await resolveVendor(req.user.id || req.user._id);

    const where = { vendorId: vendor.id };
    if (req.query.status) {
      where.status = req.query.status;
    }

    const settlements = await prisma.settlement.findMany({
      where,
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
 * Vendor requests a settlement payout
 */
async function requestSettlement(req, res, next) {
  try {
    const vendor = await resolveVendor(req.user.id || req.user._id);
    const { amount, payoutMethod, payoutDetails, notes } = req.body;

    const settlement = await settlementService.requestSettlement({
      vendorId: vendor.id,
      userId: req.user.id || req.user._id,
      amount,
      payoutMethod: payoutMethod || 'bank_transfer',
      payoutDetails: payoutDetails || {},
      notes
    });

    const io = req.app.get('io');
    if (io) {
      io.to('admin').emit('settlement:requested', settlement);
    }

    prisma.user.findMany({ where: { role: 'admin', status: 'active' }, select: { id: true } })
      .then((admins) =>
        Promise.all(
          admins.map((admin) =>
            createNotification({
              recipientId: admin.id,
              type: 'portal_message',
              title: 'Vendor Payout Request',
              message: `${vendor.businessName || 'A vendor'} requested a payout of ${Number(amount || 0).toLocaleString()} ETB.`,
              relatedEntityType: 'Settlement',
              relatedEntityId: settlement.id,
              metadata: { vendorId: vendor.id, settlementId: settlement.id, amount: Number(amount || 0) },
              io
            })
          )
        )
      )
      .catch(() => {});

    res.status(201).json({
      success: true,
      message: 'Settlement payout request submitted successfully',
      data: settlement
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getOverview,
  getTransactions,
  getCommissions,
  getSettlements,
  requestSettlement
};
