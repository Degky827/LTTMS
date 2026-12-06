const { prisma } = require('../config/database');
const vendorLedgerService = require('./vendorLedgerService');
const logger = require('../utils/logger');

const MIN_SETTLEMENT_AMOUNT = 50; // Minimum 50 ETB threshold
const inFlightSettlements = new Map();

/**
 * Vendor initiates a settlement payout request
 */
async function requestSettlement({ vendorId, userId, amount, payoutMethod, payoutDetails, notes }) {
  const vendorKey = vendorId ? String(vendorId) : 'global';
  if (inFlightSettlements.has(vendorKey)) {
    await inFlightSettlements.get(vendorKey).catch(() => {});
  }

  const execution = (async () => {
    const reqAmount = Math.round(Number(amount) * 100) / 100;

    if (Number.isNaN(reqAmount) || reqAmount < MIN_SETTLEMENT_AMOUNT) {
      const error = new Error(`Minimum settlement payout request is ${MIN_SETTLEMENT_AMOUNT} ETB`);
      error.statusCode = 400;
      throw error;
    }

    const { availableBalance } = await vendorLedgerService.getAvailableBalance(vendorId);

    if (reqAmount > availableBalance) {
      const error = new Error(
        `Insufficient available balance (${availableBalance} ETB) for requested settlement payout of ${reqAmount} ETB`
      );
      error.statusCode = 400;
      throw error;
    }

    const settlement = await prisma.settlement.create({
      data: {
        vendorId: String(vendorId),
        amount: reqAmount,
        currency: 'ETB',
        status: 'requested',
        payoutMethod: payoutMethod || 'bank_transfer',
        payoutDetails: payoutDetails || {},
        requestedById: String(userId),
        notes: notes || null
      }
    });

    logger.info({ vendorId, settlementId: settlement.id, amount: reqAmount }, 'Settlement payout requested');
    return settlement;
  })();

  inFlightSettlements.set(vendorKey, execution);
  try {
    return await execution;
  } finally {
    inFlightSettlements.delete(vendorKey);
  }
}

/**
 * Admin review (approve or reject) a settlement payout request
 */
async function reviewSettlement({ settlementId, adminUser, action, rejectionReason, notes }) {
  const settlement = await prisma.settlement.findUnique({
    where: { id: String(settlementId) },
    include: { vendor: true }
  });
  if (!settlement) {
    const error = new Error('Settlement request not found');
    error.statusCode = 404;
    throw error;
  }

  if (settlement.status !== 'requested') {
    const error = new Error(`Settlement cannot be reviewed because it is in status '${settlement.status}'`);
    error.statusCode = 400;
    throw error;
  }

  const adminId = adminUser ? String(adminUser.id || adminUser._id) : null;
  const updateData = {};

  if (action === 'approve') {
    updateData.status = 'approved';
    updateData.approvedById = adminId;
    updateData.approvedAt = new Date();
  } else if (action === 'reject') {
    updateData.status = 'rejected';
    updateData.rejectedById = adminId;
    updateData.rejectedAt = new Date();
    updateData.rejectionReason = rejectionReason || 'Settlement request declined by administrator';
  } else {
    const error = new Error("Action must be either 'approve' or 'reject'");
    error.statusCode = 400;
    throw error;
  }

  if (notes) {
    updateData.notes = (settlement.notes ? `${settlement.notes} | ` : '') + notes;
  }

  const updated = await prisma.settlement.update({
    where: { id: settlement.id },
    data: updateData,
    include: { vendor: true }
  });

  logger.info({ settlementId, action, status: updated.status }, 'Settlement reviewed');
  return updated;
}

/**
 * Admin marks settlement payout completed, debits the vendor financial ledger
 */
async function completeSettlement({ settlementId, adminUser, providerReference, notes }) {
  const settlement = await prisma.settlement.findUnique({
    where: { id: String(settlementId) },
    include: { vendor: true }
  });
  if (!settlement) {
    const error = new Error('Settlement request not found');
    error.statusCode = 404;
    throw error;
  }

  if (!['requested', 'approved', 'processing'].includes(settlement.status)) {
    const error = new Error(`Settlement cannot be completed from status '${settlement.status}'`);
    error.statusCode = 400;
    throw error;
  }

  const ledgerEntry = await vendorLedgerService.recordSettlementDebit({
    vendorId: settlement.vendorId,
    settlementId: settlement.id,
    amount: settlement.amount,
    reference: providerReference || settlement.settlementReference,
    description: `Payout via ${settlement.payoutMethod}: ${settlement.settlementReference || settlement.id}`
  });

  const now = new Date();
  const updated = await prisma.settlement.update({
    where: { id: settlement.id },
    data: {
      status: 'completed',
      completedAt: now,
      processedById: adminUser ? String(adminUser.id || adminUser._id) : null,
      processedAt: now,
      providerReference: providerReference || settlement.settlementReference,
      ledgerEntryId: ledgerEntry.id,
      ...(notes ? { notes: (settlement.notes ? `${settlement.notes} | ` : '') + notes } : {})
    },
    include: { vendor: true }
  });

  logger.info({ settlementId, amount: updated.amount }, 'Settlement completed and ledger debited');
  return updated;
}

module.exports = {
  MIN_SETTLEMENT_AMOUNT,
  requestSettlement,
  reviewSettlement,
  completeSettlement
};
