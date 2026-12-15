const { prisma } = require('../config/database');

// @desc    Platform-wide comprehensive executive overview
// @route   GET /api/v1/admin/dashboard/overview
// @access  Private (Admin)
exports.getOverview = async (req, res, next) => {
  try {
    const [
      touristCount,
      vendorStats,
      totalServices,
      bookingStats,
      paymentAgg,
      commissionAgg,
      settlementStats,
      refundCount,
      ticketStats,
      reviewStats,
      recentActivity
    ] = await Promise.all([
      prisma.user.count({ where: { role: 'tourist' } }),
      prisma.vendor.groupBy({ by: ['verificationStatus'], _count: { _all: true } }),
      prisma.service.count(),
      prisma.booking.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.payment.aggregate({
        where: { status: { in: ['successful', 'success'] } },
        _sum: { amount: true },
        _count: { _all: true }
      }),
      prisma.commissionTransaction.aggregate({
        where: { status: { in: ['earned', 'settled'] } },
        _sum: { commissionAmount: true, vendorEarning: true }
      }),
      prisma.settlement.groupBy({
        by: ['status'],
        _sum: { amount: true },
        _count: { _all: true }
      }),
      prisma.refundRequest.count({ where: { status: { in: ['submitted', 'requested', 'under_review'] } } }),
      prisma.supportTicket.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.review.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.auditLog.findMany({
        include: { actor: { select: { id: true, name: true, email: true, role: true } } },
        orderBy: { timestamp: 'desc' },
        take: 10
      })
    ]);

    let totalVendors = 0, approvedVendors = 0, pendingVendors = 0, suspendedVendors = 0;
    vendorStats.forEach(v => {
      const c = v._count?._all || 0;
      totalVendors += c;
      if (v.verificationStatus === 'approved') approvedVendors = c;
      if (['pending', 'submitted', 'under_review'].includes(v.verificationStatus)) pendingVendors += c;
      if (v.verificationStatus === 'suspended') suspendedVendors = c;
    });

    let totalBookings = 0, pendingBookings = 0, confirmedBookings = 0, completedBookings = 0, cancelledBookings = 0;
    bookingStats.forEach(b => {
      const c = b._count?._all || 0;
      totalBookings += c;
      if (b.status === 'pending') pendingBookings = c;
      if (b.status === 'confirmed') confirmedBookings = c;
      if (b.status === 'completed') completedBookings = c;
      if (b.status === 'cancelled') cancelledBookings = c;
    });

    let openTickets = 0;
    ticketStats.forEach(t => {
      if (['open', 'assigned', 'in_progress', 'reopened'].includes(t.status)) {
        openTickets += t._count?._all || 0;
      }
    });

    let pendingReviews = 0;
    let totalReviews = 0;
    reviewStats.forEach(r => {
      const c = r._count?._all || 0;
      totalReviews += c;
      if (['pending', 'flagged'].includes(r.status)) {
        pendingReviews += c;
      }
    });

    let pendingSettlementsCount = 0;
    let pendingSettlementsAmount = 0;
    settlementStats.forEach(s => {
      if (['pending', 'requested'].includes(s.status)) {
        pendingSettlementsCount += s._count?._all || 0;
        pendingSettlementsAmount += Number(s._sum?.amount || 0);
      }
    });

    const [destRes, catRes, ecoRes, privacyRes, suspUsersRes, activeSvcRes] = await Promise.allSettled([
      prisma.destination?.count ? prisma.destination.count() : Promise.resolve(0),
      prisma.category?.count ? prisma.category.count() : Promise.resolve(0),
      prisma.ecoBadgeApplication?.count
        ? prisma.ecoBadgeApplication.count({ where: { status: { in: ['submitted', 'pending', 'under_review'] } } })
        : Promise.resolve(0),
      prisma.deletionRequest?.count
        ? prisma.deletionRequest.count({ where: { status: 'pending' } })
        : Promise.resolve(0),
      prisma.user?.count
        ? prisma.user.count({ where: { isSuspended: true } })
        : Promise.resolve(0),
      prisma.service?.count
        ? prisma.service.count({ where: { status: { in: ['published', 'approved'] } } })
        : Promise.resolve(totalServices)
    ]);

    const destinationsCount = destRes.status === 'fulfilled' ? Number(destRes.value || 0) : 0;
    const categoriesCount = catRes.status === 'fulfilled' ? Number(catRes.value || 0) : 0;
    const pendingEcoBadges = ecoRes.status === 'fulfilled' ? Number(ecoRes.value || 0) : 0;
    const pendingPrivacyRequests = privacyRes.status === 'fulfilled' ? Number(privacyRes.value || 0) : 0;
    const suspendedUsersCount = suspUsersRes.status === 'fulfilled' ? Number(suspUsersRes.value || 0) : 0;
    const activeServices = activeSvcRes.status === 'fulfilled' ? Number(activeSvcRes.value || 0) : totalServices;

    const grossVolume = paymentAgg._sum?.amount || 0;
    const verifiedPaymentsCount = paymentAgg._count?._all || 0;
    const platformCommission = commissionAgg._sum?.commissionAmount || 0;
    const vendorEarning = commissionAgg._sum?.vendorEarning || 0;

    res.status(200).json({
      success: true,
      data: {
        currency: 'ETB',
        tourists: { total: touristCount },
        vendors: {
          total: totalVendors,
          approved: approvedVendors,
          pending: pendingVendors,
          suspended: suspendedVendors
        },
        services: { total: totalServices, active: activeServices },
        destinations: { total: destinationsCount },
        categories: { total: categoriesCount },
        bookings: {
          total: totalBookings,
          pending: pendingBookings,
          confirmed: confirmedBookings,
          completed: completedBookings,
          cancelled: cancelledBookings
        },
        financials: {
          grossVolume,
          verifiedPaymentsCount,
          platformCommission,
          vendorEarning,
          settlementsCount: settlementStats.reduce((s, item) => s + (item._count?._all || 0), 0),
          pendingSettlementsCount,
          pendingSettlementsAmount
        },
        actionItems: {
          pendingVendors,
          pendingRefunds: refundCount,
          openTickets,
          pendingReviews,
          totalReviews,
          pendingEcoBadges,
          pendingPrivacyRequests,
          suspendedUsers: suspendedUsersCount
        },
        recentActivity
      }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Dashboard Bookings analysis
// @route   GET /api/v1/admin/dashboard/bookings
// @access  Private (Admin)
exports.getBookingsAnalysis = async (req, res, next) => {
  try {
    const [statusGroups, recentBookings] = await Promise.all([
      prisma.booking.groupBy({
        by: ['status'],
        _count: { _all: true },
        _sum: { totalAmount: true }
      }),
      prisma.booking.findMany({
        include: {
          user: { select: { id: true, name: true, email: true } },
          service: { select: { id: true, title: true } },
          vendor: { select: { id: true, businessName: true } }
        },
        orderBy: { createdAt: 'desc' },
        take: 10
      })
    ]);

    const statusBreakdown = statusGroups.map(g => ({
      _id: g.status,
      count: g._count?._all || 0,
      totalRevenue: g._sum?.totalAmount || 0
    }));

    res.status(200).json({
      success: true,
      data: {
        statusBreakdown,
        recentBookings
      }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Dashboard Revenue analysis
// @route   GET /api/v1/admin/dashboard/revenue
// @access  Private (Admin)
exports.getRevenueAnalysis = async (req, res, next) => {
  try {
    const [payments, commissions, settlementGroups] = await Promise.all([
      prisma.payment.aggregate({
        where: { status: { in: ['successful', 'success'] } },
        _sum: { amount: true },
        _count: { _all: true }
      }),
      prisma.commissionTransaction.aggregate({
        where: { status: { in: ['earned', 'settled'] } },
        _sum: { commissionAmount: true, vendorEarning: true }
      }),
      prisma.settlement.groupBy({
        by: ['status'],
        _sum: { amount: true }
      })
    ]);

    const settlementsBreakdown = settlementGroups.map(s => ({
      _id: s.status,
      total: s._sum?.amount || 0
    }));

    res.status(200).json({
      success: true,
      data: {
        currency: 'ETB',
        grossRevenue: payments._sum?.amount || 0,
        transactionsCount: payments._count?._all || 0,
        platformCommission: commissions._sum?.commissionAmount || 0,
        vendorEarnings: commissions._sum?.vendorEarning || 0,
        settlementsBreakdown
      }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Dashboard Vendors analysis
// @route   GET /api/v1/admin/dashboard/vendors
// @access  Private (Admin)
exports.getVendorsAnalysis = async (req, res, next) => {
  try {
    const [statusGroups, typeGroups] = await Promise.all([
      prisma.vendor.groupBy({ by: ['verificationStatus'], _count: { _all: true } }),
      prisma.vendor.groupBy({ by: ['businessType'], _count: { _all: true } })
    ]);

    res.status(200).json({
      success: true,
      data: {
        statusBreakdown: statusGroups.map(g => ({ _id: g.verificationStatus, count: g._count?._all || 0 })),
        businessTypes: typeGroups.map(g => ({ _id: g.businessType, count: g._count?._all || 0 }))
      }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Dashboard Tourists analysis
// @route   GET /api/v1/admin/dashboard/tourists
// @access  Private (Admin)
exports.getTouristsAnalysis = async (req, res, next) => {
  try {
    const [totalTourists, verifiedTourists] = await Promise.all([
      prisma.user.count({ where: { role: 'tourist' } }),
      prisma.user.count({ where: { role: 'tourist', isVerified: true } })
    ]);

    res.status(200).json({
      success: true,
      data: {
        totalTourists,
        verifiedTourists,
        unverifiedTourists: totalTourists - verifiedTourists
      }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Dashboard Services analysis
// @route   GET /api/v1/admin/dashboard/services
// @access  Private (Admin)
exports.getServicesAnalysis = async (req, res, next) => {
  try {
    const groups = await prisma.service.groupBy({ by: ['category'], _count: { _all: true } });

    res.status(200).json({
      success: true,
      data: {
        servicesByCategory: groups.map(g => ({ _id: g.category, count: g._count?._all || 0 }))
      }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Dashboard Reviews analysis
// @route   GET /api/v1/admin/dashboard/reviews
// @access  Private (Admin)
exports.getReviewsAnalysis = async (req, res, next) => {
  try {
    const [statusGroups, ratingGroups] = await Promise.all([
      prisma.review.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.review.groupBy({
        by: ['rating'],
        where: { status: 'approved' },
        _count: { _all: true }
      })
    ]);

    res.status(200).json({
      success: true,
      data: {
        statusBreakdown: statusGroups.map(g => ({ _id: g.status, count: g._count?._all || 0 })),
        ratingBreakdown: ratingGroups.map(g => ({ _id: g.rating, count: g._count?._all || 0 }))
      }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Dashboard Refunds analysis
// @route   GET /api/v1/admin/dashboard/refunds
// @access  Private (Admin)
exports.getRefundsAnalysis = async (req, res, next) => {
  try {
    const groups = await prisma.refundRequest.groupBy({
      by: ['status'],
      _count: { _all: true },
      _sum: { amount: true }
    });

    res.status(200).json({
      success: true,
      data: {
        refundStats: groups.map(g => ({
          _id: g.status,
          count: g._count?._all || 0,
          totalAmount: g._sum?.amount || 0
        }))
      }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Dashboard Support Tickets analysis
// @route   GET /api/v1/admin/dashboard/support
// @access  Private (Admin)
exports.getSupportAnalysis = async (req, res, next) => {
  try {
    const [byStatus, byCategory, byPriority] = await Promise.all([
      prisma.supportTicket.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.supportTicket.groupBy({ by: ['category'], _count: { _all: true } }),
      prisma.supportTicket.groupBy({ by: ['priority'], _count: { _all: true } })
    ]);

    res.status(200).json({
      success: true,
      data: {
        byStatus: byStatus.map(g => ({ _id: g.status, count: g._count?._all || 0 })),
        byCategory: byCategory.map(g => ({ _id: g.category, count: g._count?._all || 0 })),
        byPriority: byPriority.map(g => ({ _id: g.priority, count: g._count?._all || 0 }))
      }
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Dashboard Recent Activity from Audit Logs
// @route   GET /api/v1/admin/dashboard/recent-activity
// @access  Private (Admin)
exports.getRecentActivity = async (req, res, next) => {
  try {
    const logs = await prisma.auditLog.findMany({
      include: { actor: { select: { id: true, name: true, email: true, role: true } } },
      orderBy: { timestamp: 'desc' },
      take: 20
    });

    res.status(200).json({
      success: true,
      data: logs
    });
  } catch (err) {
    next(err);
  }
};
