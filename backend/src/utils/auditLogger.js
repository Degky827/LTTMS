const { prisma } = require('../config/database');
const logger = require('./logger');

function getRequestAuditContext(req) {
  if (!req) return { ipAddress: null, userAgent: null };
  const forwarded = req.headers?.['x-forwarded-for'];
  const ipAddress =
    (typeof forwarded === 'string' && forwarded.split(',')[0].trim()) ||
    req.ip ||
    req.socket?.remoteAddress ||
    null;
  const userAgent = req.headers?.['user-agent'] || null;
  return { ipAddress, userAgent };
}

/**
 * Record an audit event both to structured Pino logs and the Prisma AuditLog table.
 * Safely degrades to log-only if Prisma is disconnected or mocked in unit tests.
 */
async function recordAuditLog({
  actorId = null,
  action,
  targetType,
  targetId = null,
  previousState = null,
  newState = null,
  ipAddress = null,
  userAgent = null,
  metadata = {},
  req = null
}) {
  const ctx = req ? getRequestAuditContext(req) : { ipAddress, userAgent };
  const resolvedIp = ipAddress || ctx.ipAddress || null;
  const resolvedUa = userAgent || ctx.userAgent || null;

  logger.info(
    {
      action,
      actorId,
      targetType,
      targetId,
      metadata,
      timestamp: new Date().toISOString()
    },
    'AUDIT'
  );

  if (typeof prisma?.auditLog?.create !== 'function') {
    return null;
  }

  try {
    return await prisma.auditLog.create({
      data: {
        actorId: actorId ? String(actorId) : null,
        action: String(action),
        targetType: String(targetType),
        targetId: targetId ? String(targetId) : null,
        previousState: previousState ?? undefined,
        newState: newState ?? undefined,
        ipAddress: resolvedIp,
        userAgent: resolvedUa,
        metadata: metadata || {}
      }
    });
  } catch (err) {
    logger.warn({ err: err.message, action, targetType, targetId }, 'Failed to persist AuditLog row');
    return null;
  }
}

module.exports = {
  recordAuditLog,
  getRequestAuditContext
};
