const { prisma } = require('../config/database');
const logger = require('../utils/logger');
const sendEmail = require('../utils/email');
const authService = require('../services/authService');
const { recordAuditLog } = require('../utils/auditLogger');
const { notifyVendorDecision } = require('../services/notifications/vendorNotifier');
const { notifyUser, broadcastAnnouncement } = require('../utils/socket');
const { decryptField } = require('../utils/cryptoField');

function safeMaskKyc(encryptedVal, legacyPlain = null) {
  let plain = null;
  try {
    plain = encryptedVal ? decryptField(encryptedVal) : legacyPlain;
  } catch {
    plain = legacyPlain || null;
  }
  if (!plain) return null;
  const s = String(plain);
  return s.length <= 4 ? s : `${'*'.repeat(s.length - 4)}${s.slice(-4)}`;
}

function attachMaskedKyc(vendor) {
  if (!vendor) return vendor;
  const {
    tinNumberEncrypted,
    tradeLicenseEncrypted,
    tourismLicenseEncrypted,
    ...rest
  } = vendor;
  return {
    ...rest,
    tinMasked: safeMaskKyc(tinNumberEncrypted, vendor.taxId),
    tradeLicenseMasked: safeMaskKyc(tradeLicenseEncrypted, vendor.tradeLicense),
    tourismLicenseMasked: safeMaskKyc(tourismLicenseEncrypted, vendor.tourismLicense)
  };
}

const audit = (action, adminId, details = {}) => {
  logger.info({ action, adminId, ...details, timestamp: new Date().toISOString() }, 'ADMIN_AUDIT');
};

// ==================== VENDOR MANAGEMENT ====================

exports.getVendors = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const where = {};
    if (req.query.status) {
      const st = String(req.query.status);
      where.OR = [{ status: st }, { verificationStatus: st }];
    }
    if (req.query.search) {
      const q = String(req.query.search).trim();
      if (q) {
        where.AND = [
          {
            OR: [
              { businessName: { contains: q, mode: 'insensitive' } },
              { businessType: { contains: q, mode: 'insensitive' } },
              { location: { contains: q, mode: 'insensitive' } },
              { user: { name: { contains: q, mode: 'insensitive' } } },
              { user: { email: { contains: q, mode: 'insensitive' } } }
            ]
          }
        ];
      }
    }
    const [vendors, total] = await Promise.all([
      prisma.vendor.findMany({
        where,
        include: {
          user: { select: { id: true, name: true, email: true, phone: true, createdAt: true } },
          documents: { orderBy: { createdAt: 'desc' } },
          permits: { orderBy: { createdAt: 'desc' } },
          verificationHistory: {
            include: { actor: { select: { id: true, name: true, role: true } } },
            orderBy: { createdAt: 'desc' }
          }
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      }),
      prisma.vendor.count({ where })
    ]);

    res.json({ success: true, data: vendors.map(attachMaskedKyc), total, page, pages: Math.ceil(total / limit) });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.getVendorDetail = async (req, res) => {
  try {
    const vendor = await prisma.vendor.findUnique({
      where: { id: String(req.params.id) },
      include: {
        user: { select: { id: true, name: true, email: true, phone: true, createdAt: true } },
        documents: { orderBy: { createdAt: 'desc' } },
        permits: { orderBy: { createdAt: 'desc' } },
        verificationHistory: {
          include: { actor: { select: { id: true, name: true, role: true } } },
          orderBy: { createdAt: 'desc' }
        }
      }
    });
    if (!vendor) return res.status(404).json({ success: false, message: 'Vendor not found' });

    const services = await prisma.service.findMany({ where: { vendorId: vendor.id } });
    const serviceIds = services.map(s => s.id);
    const bookings = serviceIds.length > 0
      ? await prisma.booking.findMany({
          where: { serviceId: { in: serviceIds } },
          include: { service: { select: { id: true, title: true } } }
        })
      : [];

    const totalRevenue = bookings.filter(b => b.paymentStatus === 'paid').reduce((s, b) => s + b.totalAmount, 0);
    const avgRating = services.reduce((s, sv) => s + (sv.rating || 0), 0) / (services.length || 1);

    res.json({ success: true, data: { vendor: attachMaskedKyc(vendor), services, bookings, totalRevenue, avgRating, totalBookings: bookings.length } });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.updateVendorStatus = async (req, res) => {
  try {
    const { status, reason } = req.body;
    if (!['approved', 'rejected', 'pending', 'suspended', 'blacklisted'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status' });
    }

    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (['approved', 'rejected', 'suspended'].includes(status) && !trimmedReason) {
      return res.status(400).json({
        success: false,
        message: `A reason is required when marking a vendor as ${status}`
      });
    }

    const existing = await prisma.vendor.findUnique({ where: { id: String(req.params.id) } });
    if (!existing) return res.status(404).json({ success: false, message: 'Vendor not found' });

    const adminId = String(req.user.id || req.user._id);
    const updateData = {
      status,
      reviewedById: adminId,
      reviewedAt: new Date()
    };
    if (trimmedReason) {
      updateData.adminNotes = trimmedReason;
    }
    if (status === 'rejected') {
      updateData.rejectionReason = trimmedReason;
      updateData.verificationStatus = 'rejected';
    }
    if (status === 'suspended') {
      updateData.suspendedReason = trimmedReason;
      updateData.suspendedAt = new Date();
    }
    if (status === 'approved') {
      updateData.approvedAt = new Date();
      updateData.verificationStatus = 'approved';
      updateData.rejectionReason = null;
    }

    const vendor = await prisma.vendor.update({
      where: { id: existing.id },
      data: updateData,
      include: {
        user: { select: { id: true, name: true, email: true } },
        documents: { orderBy: { createdAt: 'desc' } },
        verificationHistory: {
          include: { actor: { select: { id: true, name: true, role: true } } },
          orderBy: { createdAt: 'desc' }
        }
      }
    });

    if (status === 'approved') {
      await prisma.user.update({ where: { id: vendor.userId }, data: { role: 'vendor' } });
    } else if (['rejected', 'suspended', 'blacklisted'].includes(status)) {
      await prisma.user.update({ where: { id: vendor.userId }, data: { role: 'tourist' } });
    }

    if (typeof prisma.vendorVerificationHistory?.create === 'function') {
      await prisma.vendorVerificationHistory.create({
        data: {
          vendorId: vendor.id,
          action: status,
          previousStatus: existing.status,
          newStatus: status,
          actorId: adminId,
          reason: trimmedReason || null,
          notes: trimmedReason || `Vendor status updated to ${status}`
        }
      });
    }

    if (vendor.user?.email) {
      const template = status === 'approved' ? 'vendor-approved' : 'vendor-rejected';
      sendEmail({
        to: vendor.user.email,
        subject: status === 'approved' ? 'Vendor Account Approved' : 'Vendor Application Update',
        template,
        context: {
          name: vendor.user.name,
          businessName: vendor.businessName,
          reason: trimmedReason,
          url: `${process.env.FRONTEND_ORIGIN || 'http://localhost:3000'}/vendor/dashboard`
        }
      }).catch(() => {});
    }

    if (['approved', 'rejected', 'suspended'].includes(status)) {
      notifyVendorDecision({ vendor, decision: status, reason: trimmedReason }).catch(() => {});
    }

    audit('vendor.status.update', adminId, { vendorId: vendor.id, status, reason: trimmedReason });
    await recordAuditLog({
      actorId: adminId,
      action: `vendor.kyc.${status}`,
      targetType: 'Vendor',
      targetId: vendor.id,
      previousState: { status: existing.status, verificationStatus: existing.verificationStatus },
      newState: { status: vendor.status, verificationStatus: vendor.verificationStatus },
      metadata: { reason: trimmedReason },
      req
    });

    res.json({ success: true, data: vendor });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.verifyEcoBadge = async (req, res) => {
  try {
    const { ecoCertification } = req.body;
    const id = String(req.params.id);
    const existing = await prisma.vendor.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ success: false, message: 'Vendor not found' });

    const vendor = await prisma.vendor.update({
      where: { id },
      data: { ecoCertification: Boolean(ecoCertification) }
    });
    audit('vendor.ecobadge.update', req.user.id || req.user._id, { vendorId: vendor.id, ecoCertification });
    res.json({ success: true, data: vendor });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// ==================== USER MANAGEMENT ====================

exports.getUsers = async (req, res) => {
  try {
    const { role, status, search, q, page = 1, limit = 20, sort = '-createdAt' } = req.query;
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const where = {};

    if (role && ['tourist', 'vendor', 'admin'].includes(role)) {
      where.role = role;
    }

    if (status === 'active') {
      where.isActive = true;
      where.isSuspended = false;
    } else if (status === 'inactive') {
      where.isActive = false;
    } else if (status === 'suspended') {
      where.isSuspended = true;
    } else if (status === 'locked') {
      where.lockUntil = { gt: new Date() };
    }

    const searchQuery = search || q;
    if (searchQuery) {
      where.OR = [
        { name: { contains: searchQuery, mode: 'insensitive' } },
        { email: { contains: searchQuery, mode: 'insensitive' } }
      ];
    }

    const desc = typeof sort === 'string' && sort.startsWith('-');
    const sortField = typeof sort === 'string' ? sort.replace(/^-/, '') : 'createdAt';
    const orderBy = { [sortField === 'createdAt' || sortField === 'name' || sortField === 'email' || sortField === 'role' ? sortField : 'createdAt']: desc ? 'desc' : 'asc' };

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy,
        skip: (pageNum - 1) * limitNum,
        take: limitNum
      }),
      prisma.user.count({ where })
    ]);

    const sanitized = users.map(u => authService.sanitizeUser(u));

    res.json({
      success: true,
      data: sanitized,
      total,
      page: pageNum,
      pages: Math.ceil(total / limitNum)
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.getUserDetail = async (req, res) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: String(req.params.id) } });
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const sanitized = authService.sanitizeUser(user);
    let vendorProfile = null;
    if (user.role === 'vendor') {
      vendorProfile = await prisma.vendor.findUnique({ where: { userId: user.id } });
    }

    res.json({
      success: true,
      data: {
        ...sanitized,
        vendorProfile
      }
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.updateUserStatus = async (req, res) => {
  try {
    const { isActive, isSuspended, suspendedReason, lock } = req.body;
    const id = String(req.params.id);

    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    if (user.role === 'admin' && req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: Only administrators can modify administrator accounts'
      });
    }

    let statusChanged = false;
    let statusText = '';
    const updateData = {};

    if (isActive !== undefined) {
      updateData.isActive = Boolean(isActive);
      statusChanged = true;
      statusText = updateData.isActive ? 'Activated' : 'Deactivated';
    }

    if (isSuspended !== undefined) {
      updateData.isSuspended = Boolean(isSuspended);
      updateData.suspendedReason = isSuspended ? (suspendedReason || 'Account suspended by administrator') : null;
      updateData.suspendedAt = isSuspended ? new Date() : null;
      statusChanged = true;
      statusText = updateData.isSuspended ? 'Suspended' : 'Reactivated';
    }

    if (lock === false) {
      updateData.lockUntil = null;
      updateData.loginAttempts = 0;
      statusChanged = true;
      statusText = 'Unlocked';
    } else if (lock === true) {
      updateData.lockUntil = new Date(Date.now() + 24 * 60 * 60 * 1000);
      statusChanged = true;
      statusText = 'Locked';
    }

    if (!statusChanged) {
      return res.status(400).json({
        success: false,
        message: 'Please provide status update field (isActive, isSuspended, or lock)'
      });
    }

    const updatedUser = await prisma.user.update({
      where: { id },
      data: updateData
    });

    if (updatedUser.isActive === false || updatedUser.isSuspended === true || (updatedUser.lockUntil && updatedUser.lockUntil > new Date())) {
      await authService.revokeAllUserTokens(updatedUser.id, 'admin_status_update');
    }

    await sendEmail({
      to: updatedUser.email,
      subject: `Account Status Update: ${statusText} - Lake Tana`,
      template: 'account-status-update',
      context: {
        name: updatedUser.name,
        status: statusText,
        statusText,
        isSuspended: updatedUser.isSuspended,
        reason: updatedUser.suspendedReason
      }
    }).catch(() => {});

    audit('user.status.update', req.user.id || req.user._id, {
      targetUserId: updatedUser.id,
      isActive: updatedUser.isActive,
      isSuspended: updatedUser.isSuspended,
      lockUntil: updatedUser.lockUntil
    });

    res.json({
      success: true,
      message: `User account status updated: ${statusText}`,
      data: authService.sanitizeUser(updatedUser)
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.assignRole = async (req, res) => {
  try {
    const { role } = req.body;
    const allowedRoles = ['tourist', 'vendor', 'admin'];
    if (!allowedRoles.includes(role)) {
      return res.status(400).json({ success: false, message: 'Invalid role specified' });
    }

    const id = String(req.params.id);
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    if (req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: Only administrators can assign roles'
      });
    }

    const updatedUser = await prisma.user.update({
      where: { id },
      data: { role }
    });

    await authService.revokeAllUserTokens(updatedUser.id, 'role_assigned');

    const adminId = String(req.user.id || req.user._id);
    audit('user.role.assign', adminId, { targetUserId: updatedUser.id, role });
    await recordAuditLog({
      actorId: adminId,
      action: 'user.role.assign',
      targetType: 'User',
      targetId: updatedUser.id,
      previousState: { role: user.role },
      newState: { role },
      req
    });

    res.json({
      success: true,
      message: `Role assigned successfully: ${role}`,
      data: authService.sanitizeUser(updatedUser)
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// ==================== BOOKING OVERSIGHT ====================

exports.getAllBookings = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const where = {};
    if (req.query.status) {
      const st = String(req.query.status);
      where.OR = [{ status: st }, { verificationStatus: st }];
    }
    if (req.query.search) {
      const q = String(req.query.search).trim();
      if (q) {
        where.AND = [
          {
            OR: [
              { businessName: { contains: q, mode: 'insensitive' } },
              { businessType: { contains: q, mode: 'insensitive' } },
              { location: { contains: q, mode: 'insensitive' } },
              { user: { name: { contains: q, mode: 'insensitive' } } },
              { user: { email: { contains: q, mode: 'insensitive' } } }
            ]
          }
        ];
      }
    }

    const [bookings, total] = await Promise.all([
      prisma.booking.findMany({
        where,
        include: {
          user: { select: { id: true, name: true, email: true } },
          service: {
            select: {
              id: true,
              title: true,
              vendorId: true,
              vendor: { select: { id: true, businessName: true } }
            }
          }
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit
      }),
      prisma.booking.count({ where })
    ]);

    res.json({ success: true, data: bookings, total, page, pages: Math.ceil(total / limit) });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.overrideBooking = async (req, res) => {
  try {
    const { status, adminNote } = req.body;
    if (!['confirmed', 'cancelled', 'completed'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status' });
    }
    const id = String(req.params.id);
    const existing = await prisma.booking.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ success: false, message: 'Booking not found' });

    const booking = await prisma.booking.update({
      where: { id },
      data: { status, ...(adminNote !== undefined ? { adminNote } : {}) }
    });
    audit('booking.override', req.user.id || req.user._id, { bookingId: booking.id, status, adminNote });
    res.json({ success: true, data: booking });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.getBookingReports = async (req, res) => {
  try {
    const { period = 'daily' } = req.query;
    const now = new Date();
    let start;
    if (period === 'daily') start = new Date(now.getTime() - 30 * 86400000);
    else if (period === 'weekly') start = new Date(now.getTime() - 90 * 86400000);
    else start = new Date(now.getTime() - 365 * 86400000);

    const bookings = await prisma.booking.findMany({ where: { createdAt: { gte: start } } });
    const totalRevenue = bookings.filter(b => b.paymentStatus === 'paid').reduce((s, b) => s + b.totalAmount, 0);
    res.json({ success: true, data: { total: bookings.length, revenue: totalRevenue, period, bookings } });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// ==================== PAYMENT & COMMISSION ====================

exports.getTransactions = async (req, res) => {
  try {
    const bookings = await prisma.booking.findMany({
      where: { paymentStatus: { not: 'unpaid' } },
      include: {
        user: { select: { id: true, name: true, email: true } },
        service: { select: { id: true, title: true, price: true } }
      },
      orderBy: { createdAt: 'desc' }
    });

    const transactions = bookings.map(b => ({
      id: b.id,
      transactionId: b.transactionId,
      user: b.user?.name || 'Unknown',
      service: b.service?.title || 'Unknown',
      amount: b.totalAmount,
      commission: b.totalAmount * 0.05,
      status: b.paymentStatus,
      date: b.createdAt
    }));
    res.json({ success: true, data: transactions });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.getCommissionReport = async (req, res) => {
  try {
    const agg = await prisma.booking.aggregate({
      where: { paymentStatus: 'paid' },
      _sum: { totalAmount: true },
      _count: { _all: true }
    });
    const totalRevenue = agg._sum?.totalAmount || 0;
    const count = agg._count?._all || 0;
    res.json({
      success: true,
      data: {
        totalRevenue,
        totalCommission: totalRevenue * 0.05,
        commissionRate: '5%',
        totalPaidBookings: count
      }
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.approveRefund = async (req, res) => {
  try {
    const id = String(req.params.id);
    const existing = await prisma.booking.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ success: false, message: 'Booking not found' });

    const booking = await prisma.booking.update({
      where: { id },
      data: { paymentStatus: 'refunded', status: 'cancelled' }
    });
    audit('booking.refund.approve', req.user.id || req.user._id, { bookingId: booking.id });
    res.json({ success: true, data: booking });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// ==================== ECO COMPLIANCE ====================

exports.getEcoCompliance = async (req, res) => {
  try {
    const vendors = await prisma.vendor.findMany({
      include: { user: { select: { id: true, name: true, email: true } } }
    });
    const data = vendors.map(v => ({
      id: v.id,
      businessName: v.businessName,
      ecoCertification: v.ecoCertification,
      status: v.status
    }));
    res.json({ success: true, data });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// ==================== ANALYTICS ====================

exports.getAnalytics = async (req, res) => {
  try {
    const [totalUsers, totalVendors, totalServices, totalBookings, revAgg, allBookings, vendors] = await Promise.all([
      prisma.user.count(),
      prisma.vendor.count(),
      prisma.service.count(),
      prisma.booking.count(),
      prisma.booking.aggregate({ where: { paymentStatus: 'paid' }, _sum: { totalAmount: true } }),
      prisma.booking.findMany({
        select: { createdAt: true, totalAmount: true, service: { select: { category: true } } },
        orderBy: { createdAt: 'asc' }
      }),
      prisma.vendor.findMany({
        select: { id: true, businessName: true, bookings: { select: { totalAmount: true } } }
      })
    ]);

    const totalRevenue = revAgg._sum?.totalAmount || 0;

    const trendMap = new Map();
    const catMap = new Map();
    for (const b of allBookings) {
      const day = new Date(b.createdAt).toISOString().split('T')[0];
      const existingTrend = trendMap.get(day) || { _id: day, count: 0, revenue: 0 };
      existingTrend.count += 1;
      existingTrend.revenue += b.totalAmount || 0;
      trendMap.set(day, existingTrend);

      const cat = b.service?.category;
      if (cat) {
        catMap.set(cat, (catMap.get(cat) || 0) + 1);
      }
    }

    const bookingTrend = Array.from(trendMap.values()).slice(0, 30);
    const bookingsByCategory = Array.from(catMap.entries()).map(([_id, count]) => ({ _id, count }));
    const topVendors = vendors
      .map(v => ({
        _id: v.id,
        businessName: v.businessName,
        totalBookings: v.bookings.length,
        revenue: v.bookings.reduce((s, b) => s + (b.totalAmount || 0), 0)
      }))
      .sort((a, b) => b.totalBookings - a.totalBookings)
      .slice(0, 10);

    res.json({
      success: true,
      data: { totalUsers, totalVendors, totalServices, totalBookings, totalRevenue, bookingTrend, topVendors, bookingsByCategory }
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// ==================== REVIEW MODERATION ====================

exports.getAllReviews = async (req, res) => {
  try {
    const where = {};
    if (req.query.status) {
      where.status = String(req.query.status);
    }
    if (req.query.flagged === 'true') {
      where.flagged = true;
    } else if (req.query.flagged === 'false') {
      where.flagged = false;
    }
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));

    const reviews = await prisma.review.findMany({
      where,
      include: {
        user: { select: { id: true, name: true, email: true } },
        service: {
          select: {
            id: true,
            title: true,
            vendor: { select: { id: true, businessName: true } }
          }
        }
      },
      orderBy: { createdAt: 'desc' },
      take: limit
    });
    res.json({ success: true, data: reviews });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.moderateReview = async (req, res) => {
  try {
    const { action, reason } = req.body;
    const allowedActions = ['approve', 'reject', 'hide', 'restore', 'flag', 'remove'];
    if (!allowedActions.includes(action)) {
      return res.status(400).json({ success: false, message: 'Invalid moderation action' });
    }

    const id = String(req.params.id);
    const adminId = String(req.user.id || req.user._id);

    if (action === 'remove') {
      await prisma.review.delete({ where: { id } });
      audit('review.remove', adminId, { reviewId: id });
      return res.json({ success: true, message: 'Review removed' });
    }

    const updateData = {};
    if (action === 'approve' || action === 'restore') {
      updateData.status = 'approved';
      updateData.flagged = false;
    } else if (action === 'reject') {
      updateData.status = 'rejected';
    } else if (action === 'hide') {
      updateData.status = 'hidden';
    } else if (action === 'flag') {
      updateData.status = 'flagged';
      updateData.flagged = true;
    }

    const updated = await prisma.review.update({
      where: { id },
      data: updateData
    });

    audit(`review.${action}`, adminId, { reviewId: id, reason: reason || undefined });
    res.json({ success: true, message: `Review ${action}d`, data: updated });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// ==================== NOTIFICATIONS ====================

exports.sendAnnouncement = async (req, res) => {
  try {
    const { title, message, target, targetRole } = req.body;
    if (!title || !message) return res.status(400).json({ success: false, message: 'Title and message required' });

    const audience = target || targetRole || 'all';
    const roleFilter =
      audience === 'vendors' || audience === 'vendor'
        ? { role: 'vendor' }
        : audience === 'tourists' || audience === 'tourist'
        ? { role: 'tourist' }
        : { role: { in: ['tourist', 'vendor'] } };

    const recipients = await prisma.user.findMany({
      where: { ...roleFilter, isActive: true },
      select: { id: true, role: true }
    });

    const senderId = String(req.user.id || req.user._id);
    if (recipients.length > 0 && prisma.notification?.createMany) {
      await prisma.notification.createMany({
        data: recipients.map((u) => ({
          recipientId: u.id,
          recipientRole: u.role,
          senderId,
          type: 'admin_announcement',
          title: String(title).trim(),
          message: String(message).trim(),
          priority: 'high',
          channel: 'in_app',
          deliveryStatus: 'delivered',
          sentAt: new Date()
        }))
      });
    }

    recipients.forEach((u) =>
      notifyUser(u.id, 'notification:new', {
        type: 'admin_announcement',
        title: String(title).trim(),
        message: String(message).trim()
      })
    );
    broadcastAnnouncement({
      title: String(title).trim(),
      message: String(message).trim(),
      target: audience
    });

    audit('announcement.send', senderId, { title, target: audience, recipientCount: recipients.length });
    res.json({ success: true, message: 'Announcement sent', data: { recipientCount: recipients.length } });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.getAuditLogs = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        include: { actor: { select: { id: true, name: true, email: true, role: true } } },
        orderBy: { timestamp: 'desc' },
        skip: (page - 1) * limit,
        take: limit
      }),
      prisma.auditLog.count()
    ]);
    res.json({ success: true, data: logs, total, page });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.exportReport = async (req, res) => {
  try {
    const { type = 'csv' } = req.query;
    const bookings = await prisma.booking.findMany({
      include: {
        user: { select: { id: true, name: true } },
        service: { select: { id: true, title: true } }
      }
    });
    let csv = 'ID,User,Service,Amount,Status,Date\n';
    bookings.forEach(b => { csv += `${b.id},${b.user?.name || ''},${b.service?.title || ''},${b.totalAmount},${b.status},${b.createdAt}\n`; });
    res.setHeader('Content-Type', type === 'csv' ? 'text/csv' : 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename=report.${type}`);
    res.send(csv);
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// ==================== PLATFORM STATS ====================

exports.getStats = async (req, res) => {
  try {
    const [totalUsers, totalVendors, totalServices, totalBookings, pendingVendors, revenueAgg] = await Promise.all([
      prisma.user.count(),
      prisma.vendor.count(),
      prisma.service.count(),
      prisma.booking.count(),
      prisma.vendor.count({ where: { status: 'pending' } }),
      prisma.booking.aggregate({ where: { paymentStatus: 'paid' }, _sum: { totalAmount: true } })
    ]);

    res.json({
      success: true,
      data: {
        users: totalUsers,
        vendors: totalVendors,
        services: totalServices,
        bookings: totalBookings,
        pendingVendors,
        totalRevenue: revenueAgg._sum?.totalAmount || 0
      }
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};
