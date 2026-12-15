const { prisma } = require('../../config/database');
const { OUTBOX_STATUS } = require('../../constants/vendorStatuses');
const { sendSms } = require('./smsAdapter');
const { sendTelegram } = require('./telegramAdapter');
const logger = require('../../utils/logger');

const STUCK_LOCK_MS = 5 * 60 * 1000;

function maskPhone(phone) {
  const s = String(phone || '').trim();
  if (s.length <= 6) return '****';
  return `${s.slice(0, 5)}****${s.slice(-3)}`;
}

/**
 * Calculate SMS segment count: UCS-2 (70/67) when non-GSM-7 Unicode (e.g. Amharic) is present,
 * otherwise GSM-7 (160/153).
 */
function countSmsSegments(text) {
  const s = String(text || '');
  if (!s.length) return 0;
  const isUnicode = /[^\x00-\x7F]/.test(s);
  const singleLimit = isUnicode ? 70 : 160;
  const multiLimit = isUnicode ? 67 : 153;
  if (s.length <= singleLimit) return 1;
  return Math.ceil(s.length / multiLimit);
}

function ensureQueueConfigValid() {
  if (process.env.NODE_ENV === 'production') {
    const redisUrl = String(process.env.REDIS_URL || '').trim();
    if (!redisUrl) {
      throw new Error('[Outbox Error] Production requires REDIS_URL; in-process queue fallback is disabled.');
    }
    if (redisUrl.toLowerCase().includes('upstash.io')) {
      throw new Error('[Outbox Error] Production requires in-country Redis (Upstash is dev-only).');
    }
    if (String(process.env.IN_COUNTRY_HOSTING || '').toLowerCase() !== 'true') {
      throw new Error('[Outbox Error] Production requires IN_COUNTRY_HOSTING=true for Redis/outbox.');
    }
  }
  return true;
}

/**
 * Safely claim pending/retryable outbox rows using SKIP LOCKED on PostgreSQL.
 * Also recovers stuck 'processing' rows older than 5 minutes.
 */
async function claimOutboxBatch(prismaClient = prisma, limit = 20) {
  const now = new Date();
  const stuckCutoff = new Date(now.getTime() - STUCK_LOCK_MS);

  return prismaClient.$transaction(async (tx) => {
    // Recover stuck processing rows
    await tx.notification.updateMany({
      where: {
        deliveryStatus: OUTBOX_STATUS.PROCESSING,
        lockedAt: { lt: stuckCutoff }
      },
      data: {
        deliveryStatus: OUTBOX_STATUS.PENDING,
        lockedAt: null
      }
    });

    let candidateIds = [];
    if (typeof tx.$queryRaw === 'function') {
      const rows = await tx.$queryRaw`
        SELECT id FROM notifications
        WHERE delivery_status IN ('pending', 'failed')
          AND (next_retry_at IS NULL OR next_retry_at <= ${now})
        ORDER BY created_at ASC
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      `;
      if (Array.isArray(rows) && rows.length > 0) {
        candidateIds = rows.map((r) => r.id);
      }
    }

    if (candidateIds.length === 0 && typeof tx.notification.findMany === 'function') {
      const rows = await tx.notification.findMany({
        where: {
          deliveryStatus: { in: [OUTBOX_STATUS.PENDING, OUTBOX_STATUS.FAILED] },
          OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }]
        },
        orderBy: { createdAt: 'asc' },
        take: limit
      });
      candidateIds = rows.map((r) => r.id);
    }

    if (candidateIds.length === 0) return [];

    await tx.notification.updateMany({
      where: {
        id: { in: candidateIds },
        deliveryStatus: { in: [OUTBOX_STATUS.PENDING, OUTBOX_STATUS.FAILED] }
      },
      data: {
        deliveryStatus: OUTBOX_STATUS.PROCESSING,
        lockedAt: now
      }
    });

    return tx.notification.findMany({
      where: { id: { in: candidateIds }, deliveryStatus: OUTBOX_STATUS.PROCESSING }
    });
  });
}

/**
 * Dispatch one claimed outbox Notification row following channel & fallback rules.
 * Never logs raw phone numbers or message bodies. OTPs never use the outbox.
 */
async function dispatchOutboxRow(row, { prismaClient = prisma, smsFn = sendSms, telegramFn = sendTelegram } = {}) {
  if (row.type === 'otp') {
    await prismaClient.notification.update({
      where: { id: row.id },
      data: { deliveryStatus: OUTBOX_STATUS.DEAD, lockedAt: null, lastError: 'OTP forbidden in outbox' }
    });
    return { status: OUTBOX_STATUS.DEAD };
  }

  const user = await prismaClient.user.findUnique({
    where: { id: row.recipientId },
    include: { vendorProfile: true }
  });

  const vendor = user?.vendorProfile || null;
  const preferred = row.channel || vendor?.preferredChannel || 'sms';
  const lang = vendor?.contactLanguage || user?.languagePreference || 'en';
  const payload = row.payload || {};
  const text = (lang === 'am' ? payload.am : payload.en) || row.message;
  const smsNumber = vendor?.smsNumber || vendor?.phone || user?.phone;
  const chatId = vendor?.telegramChatId;

  const segments = countSmsSegments(text);

  try {
    let dispatched = false;

    if (preferred === 'telegram' && chatId) {
      try {
        const tgRes = await telegramFn({ chatId, message: text });
        dispatched = Boolean(tgRes?.sent);
      } catch {
        dispatched = false;
      }
    }

    // Fallback to SMS (or primary SMS)
    if (!dispatched && (preferred === 'sms' || preferred === 'telegram') && smsNumber) {
      const smsRes = await smsFn({ to: smsNumber, message: text });
      dispatched = Boolean(smsRes?.sent);
    }

    // In-app notice is always present via the Notification row itself
    if (preferred === 'in_app' || preferred === 'web') {
      dispatched = true;
    }

    if (!dispatched) {
      throw new Error('No reachable notification channel');
    }

    await prismaClient.notification.update({
      where: { id: row.id },
      data: {
        deliveryStatus: OUTBOX_STATUS.SENT,
        sentAt: new Date(),
        lockedAt: null,
        lastError: null
      }
    });

    logger.info(
      {
        notificationId: row.id,
        channel: preferred,
        toMasked: smsNumber ? maskPhone(smsNumber) : null,
        segments
      },
      'Outbox notification dispatched'
    );

    return { status: OUTBOX_STATUS.SENT, segments };
  } catch (err) {
    const nextAttempts = Number(row.attempts || 0) + 1;
    const maxAttempts = Number(row.maxAttempts || 5);
    const isDead = nextAttempts >= maxAttempts;
    const backoffMs = Math.pow(2, nextAttempts) * 30 * 1000;

    await prismaClient.notification.update({
      where: { id: row.id },
      data: {
        attempts: nextAttempts,
        deliveryStatus: isDead ? OUTBOX_STATUS.DEAD : OUTBOX_STATUS.FAILED,
        nextRetryAt: isDead ? null : new Date(Date.now() + backoffMs),
        lockedAt: null,
        lastError: String(err?.message || 'Dispatch error').slice(0, 200)
      }
    });

    logger.warn(
      { notificationId: row.id, attempts: nextAttempts, status: isDead ? 'dead' : 'failed' },
      'Outbox notification dispatch failed'
    );

    return { status: isDead ? OUTBOX_STATUS.DEAD : OUTBOX_STATUS.FAILED };
  }
}

async function processOutboxCycle({ prismaClient = prisma, limit = 20, smsFn = sendSms, telegramFn = sendTelegram } = {}) {
  ensureQueueConfigValid();
  const claimed = await claimOutboxBatch(prismaClient, limit);
  const results = [];
  for (const row of claimed) {
    results.push(await dispatchOutboxRow(row, { prismaClient, smsFn, telegramFn }));
  }
  return { claimed: claimed.length, results };
}

async function sweepAndTriggerOutbox({ prismaClient = prisma, triggerFn = null, limit = 50 } = {}) {
  const now = new Date();
  const pendingRows = await prismaClient.notification.findMany({
    where: {
      deliveryStatus: { in: [OUTBOX_STATUS.PENDING, OUTBOX_STATUS.FAILED] },
      OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }]
    },
    orderBy: { createdAt: 'asc' },
    take: limit,
    select: { id: true }
  });

  if (pendingRows.length > 0 && typeof triggerFn === 'function') {
    await triggerFn(pendingRows.map((r) => r.id));
  }
  return { sweptCount: pendingRows.length };
}

module.exports = {
  maskPhone,
  countSmsSegments,
  ensureQueueConfigValid,
  claimOutboxBatch,
  dispatchOutboxRow,
  processOutboxCycle,
  sweepAndTriggerOutbox
};
