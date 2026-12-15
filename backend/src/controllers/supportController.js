const crypto = require('crypto');
const { prisma } = require('../config/database');
const { notifyAdmin, notifyUser } = require('../utils/socket');

async function notifyAdminsOfInquiry({ title, message, type = 'portal_message', senderId = null, metadata = {} }) {
  try {
    const admins = prisma.user?.findMany
      ? await prisma.user.findMany({ where: { role: 'admin', isActive: true }, select: { id: true } })
      : [];

    if (admins.length > 0 && prisma.notification?.createMany) {
      await prisma.notification.createMany({
        data: admins.map((a) => ({
          recipientId: a.id,
          recipientRole: 'admin',
          senderId,
          type,
          title,
          message,
          priority: 'high',
          channel: 'in_app',
          deliveryStatus: 'delivered',
          sentAt: new Date(),
          payload: metadata
        }))
      });
    }

    notifyAdmin('admin:new_inquiry', { title, message, type, ...metadata });
    admins.forEach((a) => notifyUser(a.id, 'notification:new', { title, message, type, ...metadata }));
  } catch {
    // Non-blocking notification dispatch
  }
}

// @desc    Public contact / idea submission routed directly to Admin notifications
// @route   POST /api/v1/support/contact
// @access  Public
exports.submitPublicContact = async (req, res, next) => {
  try {
    const { name, email, subject, message } = req.body || {};
    if (!name || !String(name).trim() || !email || !String(email).trim() || !message || !String(message).trim()) {
      return res.status(400).json({
        success: false,
        message: 'Name, email, and message are required'
      });
    }

    const cleanName = String(name).trim().slice(0, 120);
    const cleanEmail = String(email).trim().slice(0, 160);
    const cleanSubject = String(subject || 'General Tourism Inquiry').trim().slice(0, 160);
    const cleanMessage = String(message).trim().slice(0, 2000);

    await notifyAdminsOfInquiry({
      title: `Public Inquiry: ${cleanSubject}`,
      message: `From ${cleanName} (${cleanEmail}): ${cleanMessage}`,
      type: 'public_inquiry',
      metadata: { name: cleanName, email: cleanEmail, subject: cleanSubject }
    });

    return res.status(201).json({
      success: true,
      message: 'Your message has been delivered to the Lake Tana Administration team.'
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Authenticated user (Tourist/Vendor) feedback or idea submission to Admin
// @route   POST /api/v1/support/feedback
// @access  Private (Tourist / Vendor / Admin)
exports.submitUserFeedback = async (req, res, next) => {
  try {
    const { subject, message, category = 'feedback' } = req.body || {};
    if (!message || !String(message).trim()) {
      return res.status(400).json({
        success: false,
        message: 'Feedback message is required'
      });
    }

    const userId = String(req.user.id || req.user._id);
    const cleanSubject = String(subject || 'Platform Feedback').trim().slice(0, 160);
    const cleanMessage = String(message).trim().slice(0, 2000);
    const senderName = req.user.name || req.user.email || 'Platform User';
    const senderRole = req.user.role || 'tourist';

    const year = new Date().getFullYear();
    const randomHex = crypto.randomBytes(3).toString('hex').toUpperCase();
    const ticketNumber = `TIK-${year}-${randomHex}`;

    const ticket = await prisma.supportTicket.create({
      data: {
        ticketNumber,
        userId,
        subject: cleanSubject,
        category: String(category || 'feedback').slice(0, 40),
        priority: 'medium',
        status: 'open',
        description: cleanMessage,
        messages: [
          {
            senderId: userId,
            senderRole,
            senderName,
            message: cleanMessage,
            sentAt: new Date()
          }
        ]
      }
    });

    await notifyAdminsOfInquiry({
      title: `User Feedback (${senderRole}): ${cleanSubject}`,
      message: `From ${senderName} (${req.user.email || senderRole}): ${cleanMessage}`,
      type: 'portal_message',
      senderId: userId,
      metadata: {
        ticketId: ticket.id,
        ticketNumber: ticket.ticketNumber,
        senderRole,
        senderName,
        category: ticket.category
      }
    });

    return res.status(201).json({
      success: true,
      message: 'Your feedback has been sent to the Administration team.',
      data: ticket
    });
  } catch (err) {
    next(err);
  }
};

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

    await notifyAdminsOfInquiry({
      title: `New ${req.user.role || 'user'} inquiry (${ticket.ticketNumber}): ${ticket.subject}`,
      message: content,
      type: 'portal_message',
      senderId: userId,
      metadata: {
        ticketId: ticket.id,
        ticketNumber: ticket.ticketNumber,
        senderRole: req.user.role || 'tourist',
        priority: ticket.priority
      }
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
    const isStaff = ['admin'].includes(req.user.role);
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
    const isStaff = ['admin'].includes(req.user.role);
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

    if (!isStaff) {
      await notifyAdminsOfInquiry({
        title: `New reply on ${existing.ticketNumber} from ${req.user.role || 'user'}`,
        message: message.trim(),
        type: 'portal_message',
        senderId: userId,
        metadata: { ticketId: existing.id, ticketNumber: existing.ticketNumber }
      });
    }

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
    const isStaff = ['admin'].includes(req.user.role);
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
