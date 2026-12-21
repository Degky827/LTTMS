const crypto = require('crypto');
const { verifyTelegramWebhookSecret } = require('../services/notifications/telegramAdapter');

function verifySmsWebhookSecret(headerValue) {
  const expected = String(process.env.SMS_WEBHOOK_SECRET || '').trim();
  const provided = String(headerValue || '').trim();
  if (!expected || !provided) return false;

  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Middleware to authenticate inbound SMS / Telegram webhook replies.
 */
function verifyInboundWebhookAuth(req, res, next) {
  const channel = String(req.body?.channel || '').trim().toLowerCase();
  const tgToken = req.headers['x-telegram-bot-api-secret-token'];
  const smsToken = req.headers['x-sms-webhook-secret'];

  const valid =
    channel === 'telegram' || tgToken
      ? verifyTelegramWebhookSecret(tgToken)
      : verifySmsWebhookSecret(smsToken);

  if (!valid) {
    return res.status(401).json({
      success: false,
      message: 'Unauthorized inbound webhook request'
    });
  }

  return next();
}

module.exports = {
  verifySmsWebhookSecret,
  verifyInboundWebhookAuth
};
