const logger = require('../../utils/logger');

/**
 * Mock SMS & Telegram notification adapter for vendor KYC and booking alerts.
 *
 * TODO: Wire production Ethiopian SMS gateway (e.g. Ethio Telecom / AfroMessage)
 * using process.env.SMS_API_KEY and Telegram Bot API using process.env.TELEGRAM_BOT_TOKEN.
 */
async function sendSms({ to, message }) {
  if (!to || !String(to).trim()) {
    return { sent: false, channel: 'sms', reason: 'No SMS number configured' };
  }

  // TODO: Replace mock adapter with live SMS provider HTTP call when configured
  logger.info(
    {
      channel: 'sms',
      mode: 'mock',
      to: String(to).trim(),
      preview: String(message).slice(0, 120)
    },
    'MOCK SMS notification dispatched'
  );

  return { sent: true, channel: 'sms', mode: 'mock', to: String(to).trim() };
}

async function sendTelegram({ chatId, message }) {
  if (!chatId || !String(chatId).trim()) {
    return { sent: false, channel: 'telegram', reason: 'No Telegram chat ID configured' };
  }

  // TODO: Replace mock adapter with Telegram Bot API sendMessage when TELEGRAM_BOT_TOKEN is set
  logger.info(
    {
      channel: 'telegram',
      mode: 'mock',
      chatId: String(chatId).trim(),
      preview: String(message).slice(0, 120)
    },
    'MOCK Telegram notification dispatched'
  );

  return { sent: true, channel: 'telegram', mode: 'mock', chatId: String(chatId).trim() };
}

async function notifyVendorDecision({ vendor, decision, reason }) {
  if (!vendor) return [];
  const label = vendor.businessName || 'your business';
  const msg = `[Lake Tana Tourism] KYC ${String(decision).toUpperCase()} for ${label}. Reason: ${reason}`;

  const results = [];
  const smsTarget = vendor.smsNumber || vendor.phone;
  if (smsTarget) {
    results.push(await sendSms({ to: smsTarget, message: msg }));
  }
  if (vendor.telegramChatId) {
    results.push(await sendTelegram({ chatId: vendor.telegramChatId, message: msg }));
  }
  return results;
}

module.exports = {
  sendSms,
  sendTelegram,
  notifyVendorDecision
};
