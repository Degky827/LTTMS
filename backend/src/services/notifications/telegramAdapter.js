const axios = require('axios');
const crypto = require('crypto');
const logger = require('../../utils/logger');

function verifyTelegramWebhookSecret(headerValue) {
  const expected = String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  const provided = String(headerValue || '').trim();
  if (!expected || !provided) return false;

  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function sendTelegram({ chatId, message }) {
  const target = String(chatId || '').trim();
  if (!target) {
    return { sent: false, channel: 'telegram', reason: 'No Telegram chat ID configured' };
  }

  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (process.env.NODE_ENV === 'production' && !botToken) {
    throw new Error('[Telegram Adapter Error] TELEGRAM_BOT_TOKEN is required in production.');
  }

  if (botToken) {
    const url = `https://api.telegram.org/bot${botToken}/sendMessage`;
    const response = await axios.post(
      url,
      { chat_id: target, text: String(message) },
      { timeout: 10000 }
    );
    return { sent: true, channel: 'telegram', mode: 'live', chatId: target, providerStatus: response.status };
  }

  logger.info(
    {
      channel: 'telegram',
      mode: 'mock',
      chatId: target,
      preview: String(message).slice(0, 120)
    },
    'MOCK Telegram notification dispatched (dev/test only)'
  );

  return { sent: true, channel: 'telegram', mode: 'mock', chatId: target };
}

module.exports = {
  sendTelegram,
  verifyTelegramWebhookSecret
};
