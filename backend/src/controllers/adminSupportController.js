const { prisma } = require('../config/database');
const sendEmail = require('../utils/email');
const { notifyUser } = require('../utils/socket');
const logger = require('../utils/logger');

// @desc    Admin: Get all support tickets with filters
// @route   GET /api/v1/admin/support/tickets
// @access  Private (Support / Admin)
exports.getAdminTickets = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const where = {};
    if (req.query.status) where.status = req.query.status;
    if (req.query.priority) where.priority = req.query.priority;
    if (req.query.category) where.category = req.query.category;
    if (req.query.assignedTo) where.assignedToId = String(req.query.assignedTo);
    if (req.query.search) {
      where.OR = [
        { ticketNumber: { contains: req.query.search, mode: 'insensitive' } },
        { subject: { contains: req.query.search, mode: 'insensitive' } }
      ];
    }

    const [tickets, total] = await Promise.all([
      prisma.supportTicket.findMany({
        where,
        include: {
          user: { select: { id: true, name: true, email: true, role: true } },
          assignedTo: { select: { id: true, name: true, email: true } }
        },
        orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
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

// @desc    Admin: Get ticket detail with internal notes
// @route   GET /api/v1/admin/support/tickets/:ticketId
// @access  Private (Support / Admin)
exports.getAdminTicketDetail = async (req, res, next) => {
  try {
    const ticketId = String(req.params.ticketId || req.params.id);
    const ticket = await prisma.supportTicket.findUnique({
      where: { id: ticketId },
      include: {
        user: { select: { id: true, name: true, email: true, role: true, phone: true } },
        assignedTo: { select: { id: true, name: true, email: true } },
        relatedBooking: true,
        relatedPayment: true
      }
    });

    if (!ticket) {
      return res.status(404).json({ success: false, message: 'Support ticket not found' });
    }

    res.status(200).json({ success: true, data: ticket });
  } catch (err) {
    next(err);
  }
};

// @desc    Admin: Assign ticket to staff member
// @route   PATCH /api/v1/admin/support/tickets/:ticketId/assign
// @access  Private (Support / Admin)
exports.assignTicket = async (req, res, next) => {
  try {
    const id = String(req.params.ticketId || req.params.id);
    const { assignedTo } = req.body;
    const existing = await prisma.supportTicket.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Support ticket not found' });
    }

    const messages = Array.isArray(existing.messages) ? [...existing.messages] : [];
    messages.push({
      sender: String(req.user.id || req.user._id),
      senderRole: req.user.role,
      message: 'Ticket assigned to staff member',
      visibility: 'internal',
      createdAt: new Date()
    });

    const ticket = await prisma.supportTicket.update({
      where: { id },
      data: {
        assignedToId: String(assignedTo),
        status: existing.status === 'open' ? 'assigned' : existing.status,
        messages
      }
    });

    res.status(200).json({
      success: true,
      message: 'Ticket assigned successfully',
      data: ticket
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Admin: Update ticket status
// @route   PATCH /api/v1/admin/support/tickets/:ticketId/status
// @access  Private (Support / Admin)
exports.updateStatus = async (req, res, next) => {
  try {
    const id = String(req.params.ticketId || req.params.id);
    const { status, resolutionNote } = req.body;
    const existing = await prisma.supportTicket.findUnique({
      where: { id },
      include: { user: true }
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Support ticket not found' });
    }

    const updateData = { status };
    if (resolutionNote) updateData.resolutionNote = resolutionNote;

    if (['resolved', 'closed'].includes(status)) {
      updateData.resolvedById = String(req.user.id || req.user._id);
      updateData.resolvedAt = new Date();
      if (status === 'closed') {
        updateData.closedAt = new Date();
      }
    }

    const ticket = await prisma.supportTicket.update({
      where: { id },
      data: updateData,
      include: { user: true }
    });

    if (ticket.user) {
      notifyUser(ticket.user.id, 'support:status_update', {
        ticketId: ticket.id,
        ticketNumber: ticket.ticketNumber,
        status: ticket.status
      });
    }

    res.status(200).json({
      success: true,
      message: `Ticket status updated to '${status}'`,
      data: ticket
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Admin: Update ticket priority
// @route   PATCH /api/v1/admin/support/tickets/:ticketId/priority
// @access  Private (Support / Admin)
exports.updatePriority = async (req, res, next) => {
  try {
    const id = String(req.params.ticketId || req.params.id);
    const { priority } = req.body;
    const existing = await prisma.supportTicket.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Support ticket not found' });
    }

    const ticket = await prisma.supportTicket.update({
      where: { id },
      data: { priority }
    });

    res.status(200).json({
      success: true,
      message: `Ticket priority updated to '${priority}'`,
      data: ticket
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Admin: Reply to user on support ticket
// @route   POST /api/v1/admin/support/tickets/:ticketId/reply
// @access  Private (Support / Admin)
exports.adminReply = async (req, res, next) => {
  try {
    const id = String(req.params.ticketId || req.params.id);
    const { message, attachments } = req.body;
    const existing = await prisma.supportTicket.findUnique({
      where: { id },
      include: { user: true }
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Support ticket not found' });
    }

    const messages = Array.isArray(existing.messages) ? [...existing.messages] : [];
    messages.push({
      sender: String(req.user.id || req.user._id),
      senderRole: req.user.role || 'support',
      message: message.trim(),
      attachments: attachments || [],
      visibility: 'public',
      createdAt: new Date()
    });

    const ticket = await prisma.supportTicket.update({
      where: { id },
      data: {
        messages,
        status: 'waiting_for_user'
      },
      include: { user: true }
    });

    if (ticket.user) {
      notifyUser(ticket.user.id, 'support:new_message', {
        ticketId: ticket.id,
        ticketNumber: ticket.ticketNumber,
        message: message.trim()
      });

      if (ticket.user.email) {
        sendEmail({
          to: ticket.user.email,
          subject: `Support Ticket Reply [${ticket.ticketNumber}]`,
          template: 'support-reply',
          context: {
            name: ticket.user.name,
            ticketNumber: ticket.ticketNumber,
            subject: ticket.subject,
            senderName: req.user.name || 'Support Team',
            message: message.trim()
          }
        }).catch(e => logger.warn({ err: e.message }, 'Failed to dispatch ticket reply email'));
      }
    }

    res.status(200).json({
      success: true,
      message: 'Support reply delivered successfully',
      data: ticket
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Admin: Add internal private note to ticket
// @route   POST /api/v1/admin/support/tickets/:ticketId/internal-notes
// @access  Private (Support / Admin)
exports.adminInternalNote = async (req, res, next) => {
  try {
    const id = String(req.params.ticketId || req.params.id);
    const { message, attachments } = req.body;
    const existing = await prisma.supportTicket.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Support ticket not found' });
    }

    const messages = Array.isArray(existing.messages) ? [...existing.messages] : [];
    messages.push({
      sender: String(req.user.id || req.user._id),
      senderRole: req.user.role || 'support',
      message: message.trim(),
      attachments: attachments || [],
      visibility: 'internal',
      createdAt: new Date()
    });

    const ticket = await prisma.supportTicket.update({
      where: { id },
      data: { messages }
    });

    res.status(200).json({
      success: true,
      message: 'Internal note recorded',
      data: ticket
    });
  } catch (err) {
    next(err);
  }
};
