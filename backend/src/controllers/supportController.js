const crypto = require('crypto');
const { prisma } = require('../config/database');
const { notifySupport } = require('../utils/socket');

// @desc    Create a new support ticket
// @route   POST /api/v1/support/tickets
// @access  Private (Tourist / Vendor)
exports.createTicket = async (req, res, next) => {
  try {
    const { subject, description, message, category, priority, relatedBooking, relatedPayment, relatedVendor } = req.body;
    const content = description || message;
    const userId = String(req.user.id || req.user._id);

    const year = new Date().getFullYear();
    const randomHex = crypto.randomBytes(3).toString('hex').toUpperCase();
    const ticketNumber = `TIK-${year}-${randomHex}`;

    const ticket = await prisma.supportTicket.create({
      data: {
        ticketNumber,
        userId,
        userRole: req.user.role || 'tourist',
        subject,
        description: content,
        category: category || 'general',
        priority: priority || 'medium',
        status: 'open',
        relatedBookingId: relatedBooking ? String(relatedBooking) : null,
        relatedPaymentId: relatedPayment ? String(relatedPayment) : null,
        relatedVendorId: relatedVendor ? String(relatedVendor) : null,
        messages: [{
          sender: userId,
          senderRole: req.user.role || 'tourist',
          message: content,
          visibility: 'public',
          createdAt: new Date()
        }]
      }
    });

    notifySupport('support:new_ticket', {
      ticketId: ticket.id,
      ticketNumber: ticket.ticketNumber,
      subject: ticket.subject,
      priority: ticket.priority
    });

    res.status(201).json({
      success: true,
      message: 'Support ticket created successfully',
      data: ticket
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Get current user's tickets
// @route   GET /api/v1/support/tickets/my-tickets
// @access  Private
exports.getMyTickets = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const skip = (page - 1) * limit;

    const where = { userId: String(req.user.id || req.user._id) };
    if (req.query.status) where.status = req.query.status;

    const [tickets, total] = await Promise.all([
      prisma.supportTicket.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip,
        take: limit
      }),
      prisma.supportTicket.count({ where })
    ]);

    res.status(200).json({
      success: true,
      count: tickets.length,
      total,
      page,
      pages: Math.ceil(total / limit),
      data: tickets
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Get ticket by ID (filtering out internal notes for non-staff)
// @route   GET /api/v1/support/tickets/:ticketId
// @access  Private
exports.getTicketById = async (req, res, next) => {
  try {
    const ticketId = String(req.params.ticketId || req.params.id);

    const ticket = await prisma.supportTicket.findFirst({
      where: {
        OR: [
          { id: ticketId },
          { ticketNumber: ticketId }
        ]
      },
      include: {
        user: { select: { id: true, name: true, email: true } },
        assignedTo: { select: { id: true, name: true, email: true } },
        relatedBooking: { select: { id: true, bookingReference: true, totalAmount: true } }
      }
    });

    if (!ticket) {
      return res.status(404).json({ success: false, message: 'Support ticket not found' });
    }

    const userId = String(req.user.id || req.user._id);
    const isStaff = ['admin', 'super_admin', 'support'].includes(req.user.role);
    const isOwner = ticket.userId.toString() === userId;
    const isRelatedVendor = ticket.relatedVendorId && req.user.vendorId && ticket.relatedVendorId.toString() === req.user.vendorId.toString();

    if (!isOwner && !isRelatedVendor && !isStaff) {
      return res.status(403).json({ success: false, message: 'Not authorized to view this ticket' });
    }

    const result = { ...ticket };
    if (!isStaff && Array.isArray(result.messages)) {
      result.messages = result.messages.filter(m => m.visibility !== 'internal');
    }

    res.status(200).json({
      success: true,
      data: result
    });
  } catch (err) {
    next(err);
  }
};

// @desc    User adds message to ticket
// @route   POST /api/v1/support/tickets/:ticketId/messages
// @access  Private
exports.addMessage = async (req, res, next) => {
  try {
    const ticketId = String(req.params.ticketId || req.params.id);
    const existing = await prisma.supportTicket.findUnique({ where: { id: ticketId } });

    if (!existing) {
      return res.status(404).json({ success: false, message: 'Support ticket not found' });
    }

    const userId = String(req.user.id || req.user._id);
    const isStaff = ['admin', 'super_admin', 'support'].includes(req.user.role);
    const isOwner = existing.userId.toString() === userId;
    if (!isOwner && !isStaff) {
      return res.status(403).json({ success: false, message: 'Not authorized to reply to this ticket' });
    }

    const { message, attachments } = req.body;
    const messages = Array.isArray(existing.messages) ? [...existing.messages] : [];
    messages.push({
      sender: userId,
      senderRole: req.user.role || 'user',
      message: message.trim(),
      attachments: attachments || [],
      visibility: 'public',
      createdAt: new Date()
    });

    const nextStatus = (existing.status === 'waiting_for_user' || existing.status === 'waiting_on_user')
      ? 'in_progress'
      : existing.status;

    const ticket = await prisma.supportTicket.update({
      where: { id: existing.id },
      data: {
        messages,
        status: nextStatus
      }
    });

    res.status(200).json({
      success: true,
      message: 'Message added to ticket',
      data: ticket
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Reopen a resolved ticket
// @route   PATCH /api/v1/support/tickets/:ticketId/reopen
// @access  Private
exports.reopenTicket = async (req, res, next) => {
  try {
    const ticketId = String(req.params.ticketId || req.params.id);
    const existing = await prisma.supportTicket.findUnique({ where: { id: ticketId } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Support ticket not found' });
    }

    const userId = String(req.user.id || req.user._id);
    const isOwner = existing.userId.toString() === userId;
    const isStaff = ['admin', 'super_admin', 'support'].includes(req.user.role);
    if (!isOwner && !isStaff) {
      return res.status(403).json({ success: false, message: 'Not authorized to reopen this ticket' });
    }

    if (!['resolved', 'closed'].includes(existing.status)) {
      return res.status(400).json({ success: false, message: `Ticket in status '${existing.status}' cannot be reopened` });
    }

    const messages = Array.isArray(existing.messages) ? [...existing.messages] : [];
    messages.push({
      sender: userId,
      senderRole: req.user.role || 'user',
      message: req.body.reason || 'Ticket reopened by user',
      visibility: 'public',
      createdAt: new Date()
    });

    const ticket = await prisma.supportTicket.update({
      where: { id: existing.id },
      data: {
        status: 'reopened',
        resolvedAt: null,
        closedAt: null,
        messages
      }
    });

    res.status(200).json({
      success: true,
      message: 'Ticket reopened successfully',
      data: ticket
    });
  } catch (err) {
    next(err);
  }
};
