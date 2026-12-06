const { prisma } = require('../config/database');

// @desc    Get messages for logged in user
// @route   GET /api/messages
// @access  Private
exports.getMessages = async (req, res) => {
  try {
    const userId = String(req.user.id || req.user._id);
    const messages = await prisma.message.findMany({
      where: {
        OR: [{ senderId: userId }, { receiverId: userId }]
      },
      include: {
        sender: { select: { id: true, name: true, email: true, role: true } },
        receiver: { select: { id: true, name: true, email: true, role: true } }
      },
      orderBy: { createdAt: 'asc' }
    });

    res.status(200).json({
      success: true,
      count: messages.length,
      data: messages
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Send a message
// @route   POST /api/messages
// @access  Private
exports.sendMessage = async (req, res) => {
  try {
    const senderId = String(req.user.id || req.user._id);
    const receiverId = String(req.body.receiver || req.body.receiverId);
    const { subject, content, booking, bookingId, attachments } = req.body;

    const populatedMessage = await prisma.message.create({
      data: {
        senderId,
        receiverId,
        subject: subject || null,
        content,
        bookingId: booking || bookingId || null,
        attachments: attachments || []
      },
      include: {
        sender: { select: { id: true, name: true, email: true, role: true } },
        receiver: { select: { id: true, name: true, email: true, role: true } }
      }
    });

    const io = req.app.get('io');
    if (io) {
      const targetReceiverId = populatedMessage.receiver?.id || populatedMessage.receiverId;
      io.to(`user:${targetReceiverId}`).emit('message:receive', populatedMessage);
      io.to(`user:${senderId}`).emit('message:sent', populatedMessage);
    }

    res.status(201).json({
      success: true,
      data: populatedMessage
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Mark message as read
// @route   PUT /api/messages/:id/read
// @access  Private (Receiver)
exports.markAsRead = async (req, res) => {
  try {
    const id = String(req.params.id);
    let message = await prisma.message.findUnique({ where: { id } });

    if (!message) {
      return res.status(404).json({ success: false, message: 'Message not found' });
    }

    const currentUserId = String(req.user.id || req.user._id);
    if (message.receiverId.toString() !== currentUserId) {
      return res.status(401).json({ success: false, message: 'Not authorized' });
    }

    message = await prisma.message.update({
      where: { id },
      data: { isRead: true, readAt: new Date() },
      include: {
        sender: { select: { id: true, name: true, email: true, role: true } },
        receiver: { select: { id: true, name: true, email: true, role: true } }
      }
    });

    const io = req.app.get('io');
    if (io) {
      const senderId = message.sender?.id || message.senderId;
      io.to(`user:${senderId}`).emit('message:read', { messageId: message.id });
    }

    res.status(200).json({
      success: true,
      data: message
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};
