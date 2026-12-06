const { prisma } = require('../config/database');
const { getIO } = require('../utils/socket');
const logger = require('../utils/logger');

/**
 * Centralized service to create and dispatch notifications
 */
async function createNotification({
  recipient,
  recipientRole = null,
  sender = null,
  type,
  title,
  message,
  relatedResource = null,
  actionUrl = null,
  priority = 'medium',
  channel = 'in_app',
  io = null
}) {
  if (!recipient || !type || !title || !message) {
    throw new Error('recipient, type, title, and message are required to create a notification');
  }

  const notification = await prisma.notification.create({
    data: {
      recipientId: String(recipient),
      recipientRole,
      senderId: sender ? String(sender) : null,
      type,
      title,
      message,
      relatedResource: relatedResource || { resourceType: null, resourceId: null },
      actionUrl,
      priority,
      channel
    }
  });

  const activeIo = io || getIO();
  if (activeIo) {
    activeIo.to(`user:${recipient}`).emit('notification:new', {
      id: notification.id,
      type: notification.type,
      title: notification.title,
      message: notification.message,
      priority: notification.priority,
      actionUrl: notification.actionUrl,
      createdAt: notification.createdAt
    });
  }

  logger.info({ recipient, type, notificationId: notification.id }, 'Notification created and dispatched');
  return notification;
}

/**
 * Retrieve user's notifications (paginated)
 */
async function getUserNotifications(userId, options = {}) {
  const uid = String(userId);
  const page = Math.max(1, parseInt(options.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(options.limit, 10) || 20));
  const skip = (page - 1) * limit;

  const where = { recipientId: uid };
  if (options.isRead !== undefined && options.isRead !== null && options.isRead !== '') {
    where.isRead = options.isRead === 'true' || options.isRead === true;
  }
  if (options.type) {
    where.type = options.type;
  }

  const [notifications, total, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit
    }),
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { recipientId: uid, isRead: false } })
  ]);

  return {
    notifications,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      unreadCount
    }
  };
}

/**
 * Get count of unread notifications for a user
 */
async function getUnreadCount(userId) {
  return prisma.notification.count({ where: { recipientId: String(userId), isRead: false } });
}

/**
 * Mark a single notification as read
 */
async function markNotificationAsRead(notificationId, userId) {
  const notification = await prisma.notification.findFirst({
    where: {
      id: String(notificationId),
      recipientId: String(userId)
    }
  });

  if (!notification) {
    const error = new Error('Notification not found');
    error.statusCode = 404;
    throw error;
  }

  if (!notification.isRead) {
    return prisma.notification.update({
      where: { id: notification.id },
      data: { isRead: true, readAt: new Date() }
    });
  }

  return notification;
}

/**
 * Mark all notifications as read for a user
 */
async function markAllNotificationsAsRead(userId) {
  const result = await prisma.notification.updateMany({
    where: { recipientId: String(userId), isRead: false },
    data: { isRead: true, readAt: new Date() }
  });

  return { modifiedCount: result.count };
}

/**
 * Delete a user notification
 */
async function deleteNotification(notificationId, userId) {
  const result = await prisma.notification.deleteMany({
    where: {
      id: String(notificationId),
      recipientId: String(userId)
    }
  });

  if (result.count === 0) {
    const error = new Error('Notification not found');
    error.statusCode = 404;
    throw error;
  }

  return { success: true };
}

module.exports = {
  createNotification,
  getUserNotifications,
  getUnreadCount,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  deleteNotification
};
