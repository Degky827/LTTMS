const crypto = require('crypto');
const { prisma } = require('../config/database');

/**
 * Generate or retrieve official receipt details for a payment
 */
async function getPaymentReceipt(identifier, currentUser) {
  let payment = await prisma.payment.findFirst({
    where: {
      OR: [
        { id: String(identifier) },
        { receiptNumber: String(identifier) },
        { txRef: String(identifier) }
      ]
    },
    include: {
      user: { select: { id: true, name: true, email: true, phone: true } },
      booking: {
        include: {
          service: { select: { id: true, title: true, category: true, location: true } },
          vendor: { select: { id: true, businessName: true, businessEmail: true, phone: true } }
        }
      }
    }
  });

  if (!payment) {
    const error = new Error('Receipt or payment record not found');
    error.statusCode = 404;
    throw error;
  }

  if (currentUser) {
    const isOwner = payment.userId === (currentUser.id || currentUser._id);
    const isVendor = payment.booking?.vendor?.id && payment.booking.vendor.id === currentUser.vendorId;
    const isStaff = ['admin', 'super_admin', 'support'].includes(currentUser.role);

    if (!isOwner && !isVendor && !isStaff) {
      const error = new Error('Not authorized to access this receipt');
      error.statusCode = 403;
      throw error;
    }
  }

  if (!payment.receiptNumber) {
    const year = new Date().getFullYear();
    const randomHex = crypto.randomBytes(3).toString('hex').toUpperCase();
    const receiptNumber = `RCP-${year}-${randomHex}`;
    payment = await prisma.payment.update({
      where: { id: payment.id },
      data: { receiptNumber },
      include: {
        user: { select: { id: true, name: true, email: true, phone: true } },
        booking: {
          include: {
            service: { select: { id: true, title: true, category: true, location: true } },
            vendor: { select: { id: true, businessName: true, businessEmail: true, phone: true } }
          }
        }
      }
    });
  }

  const booking = payment.booking || {};
  const service = booking.service || {};
  const vendor = booking.vendor || {};
  const tourist = payment.user || {};

  return {
    success: true,
    receiptNumber: payment.receiptNumber,
    txRef: payment.txRef,
    bookingReference: booking.bookingReference || 'N/A',
    issuedAt: payment.paidAt || payment.updatedAt || new Date(),
    paymentStatus: payment.status,
    paymentMethod: payment.paymentMethod || 'chapa',
    currency: payment.currency || 'ETB',
    breakdown: {
      subtotal: payment.amount,
      serviceFee: payment.serviceFee || 0,
      totalAmount: (payment.amount || 0) + (payment.serviceFee || 0)
    },
    tourist: {
      name: tourist.name || 'Tourist',
      email: tourist.email || 'N/A',
      phone: tourist.phone || 'N/A'
    },
    service: {
      title: service.title || 'Lake Tana Tourism Service',
      category: service.category || 'Tourism',
      date: booking.date || null,
      guests: booking.guests || 1
    },
    vendor: {
      businessName: vendor.businessName || 'Lake Tana Verified Vendor',
      contact: vendor.businessEmail || vendor.phone || 'N/A'
    },
    issuer: {
      platform: 'Lake Tana Tourism Management System (LTTMS)',
      verificationUrl: `https://laketana.gov.et/verify-receipt/${payment.receiptNumber}`
    }
  };
}

module.exports = {
  getPaymentReceipt
};
