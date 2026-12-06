const { prisma } = require('../config/database');
const logger = require('../utils/logger');

/**
 * Get current balance from the latest ledger entry
 */
async function getCurrentBalance(vendorId) {
  const latestEntry = await prisma.vendorLedger.findFirst({
    where: { vendorId: String(vendorId) },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]
  });

  return latestEntry ? latestEntry.balanceAfter : 0;
}

/**
 * Get available balance taking into account pending settlements
 */
async function getAvailableBalance(vendorId) {
  const vid = String(vendorId);
  const currentBalance = await getCurrentBalance(vid);

  const pendingAgg = await prisma.settlement.aggregate({
    where: {
      vendorId: vid,
      status: { in: ['requested', 'approved', 'processing'] }
    },
    _sum: { amount: true }
  });

  const pendingAmount = pendingAgg._sum?.amount || 0;
  const available = Math.max(0, Math.round((currentBalance - pendingAmount) * 100) / 100);

  return {
    currentBalance,
    pendingAmount,
    availableBalance: available
  };
}

/**
 * Record vendor earning for a confirmed/paid booking
 */
async function recordBookingCredit({
  vendorId,
  bookingId,
  paymentId,
  amount,
  reference,
  description = 'Booking earnings credit'
}) {
  if (!vendorId || !amount) {
    throw new Error('vendorId and amount are required to credit vendor ledger');
  }

  const vid = String(vendorId);

  if (paymentId) {
    const existing = await prisma.vendorLedger.findFirst({
      where: {
        vendorId: vid,
        paymentId: String(paymentId),
        entryType: 'booking_credit'
      }
    });
    if (existing) {
      logger.info({ vendorId: vid, paymentId, existingId: existing.id }, 'Ledger credit already recorded');
      return existing;
    }
  }

  const currentBalance = await getCurrentBalance(vid);
  const creditAmount = Math.round(Number(amount) * 100) / 100;
  const balanceAfter = Math.round((currentBalance + creditAmount) * 100) / 100;

  const entry = await prisma.vendorLedger.create({
    data: {
      vendorId: vid,
      entryType: 'booking_credit',
      amount: creditAmount,
      currency: 'ETB',
      balanceAfter,
      reference: reference || `BK-CREDIT-${bookingId}`,
      description,
      bookingId: bookingId ? String(bookingId) : null,
      paymentId: paymentId ? String(paymentId) : null
    }
  });

  logger.info({ vendorId: vid, creditAmount, balanceAfter }, 'Recorded booking credit to vendor ledger');
  return entry;
}

/**
 * Record a refund debit from vendor balance
 */
async function recordRefundDebit({
  vendorId,
  bookingId,
  refundRequestId,
  amount,
  reference,
  description = 'Refund debit'
}) {
  if (!vendorId || !amount) {
    throw new Error('vendorId and amount are required to debit vendor ledger');
  }

  const vid = String(vendorId);
  const currentBalance = await getCurrentBalance(vid);
  const debitAmount = Math.round(Number(amount) * 100) / 100;
  const balanceAfter = Math.round((currentBalance - debitAmount) * 100) / 100;

  const entry = await prisma.vendorLedger.create({
    data: {
      vendorId: vid,
      entryType: 'refund_debit',
      amount: debitAmount,
      currency: 'ETB',
      balanceAfter,
      reference: reference || `REF-DEBIT-${bookingId}`,
      description,
      bookingId: bookingId ? String(bookingId) : null,
      refundRequestId: refundRequestId ? String(refundRequestId) : null
    }
  });

  logger.info({ vendorId: vid, debitAmount, balanceAfter }, 'Recorded refund debit to vendor ledger');
  return entry;
}

/**
 * Record a settlement payout debit
 */
async function recordSettlementDebit({
  vendorId,
  settlementId,
  amount,
  reference,
  description = 'Settlement payout completed'
}) {
  if (!vendorId || !amount) {
    throw new Error('vendorId and amount are required for settlement debit');
  }

  const vid = String(vendorId);
  const currentBalance = await getCurrentBalance(vid);
  const debitAmount = Math.round(Number(amount) * 100) / 100;

  if (currentBalance < debitAmount) {
    throw new Error(`Insufficient ledger balance (${currentBalance} ETB) to debit settlement (${debitAmount} ETB)`);
  }

  const balanceAfter = Math.round((currentBalance - debitAmount) * 100) / 100;

  const entry = await prisma.vendorLedger.create({
    data: {
      vendorId: vid,
      entryType: 'settlement_debit',
      amount: debitAmount,
      currency: 'ETB',
      balanceAfter,
      reference: reference || `SET-DEBIT-${settlementId}`,
      description,
      settlementId: settlementId ? String(settlementId) : null
    }
  });

  logger.info({ vendorId: vid, debitAmount, balanceAfter }, 'Recorded settlement debit to vendor ledger');
  return entry;
}

/**
 * Comprehensive vendor financial overview
 */
async function getFinancialOverview(vendorId) {
  const vid = String(vendorId);
  const { currentBalance, pendingAmount, availableBalance } = await getAvailableBalance(vid);

  const [earningsAgg, settledAgg, recentTransactions] = await Promise.all([
    prisma.commissionTransaction.aggregate({
      where: {
        vendorId: vid,
        status: { in: ['earned', 'settled'] }
      },
      _sum: {
        totalBookingAmount: true,
        commissionAmount: true,
        vendorEarning: true
      }
    }),
    prisma.settlement.aggregate({
      where: {
        vendorId: vid,
        status: 'completed'
      },
      _sum: { amount: true }
    }),
    prisma.vendorLedger.findMany({
      where: { vendorId: vid },
      orderBy: { createdAt: 'desc' },
      take: 10,
      include: {
        booking: { select: { id: true, bookingReference: true, totalAmount: true, date: true } },
        payment: { select: { id: true, txRef: true, paymentMethod: true } }
      }
    })
  ]);

  return {
    currency: 'ETB',
    currentBalance,
    pendingSettlementAmount: pendingAmount,
    availableBalance,
    totalGrossRevenue: earningsAgg._sum?.totalBookingAmount || 0,
    totalPlatformFeesPaid: earningsAgg._sum?.commissionAmount || 0,
    totalNetEarnings: earningsAgg._sum?.vendorEarning || 0,
    totalSettledAmount: settledAgg._sum?.amount || 0,
    recentTransactions
  };
}

module.exports = {
  getCurrentBalance,
  getAvailableBalance,
  recordBookingCredit,
  recordRefundDebit,
  recordSettlementDebit,
  getFinancialOverview
};
