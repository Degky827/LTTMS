const axios = require('axios');
const logger = require('../../utils/logger');

/**
 * Outbound SMS adapter (inbound SMS CONFIRM/DECLINE replies are deferred to V4).
 * Refuses mock mode in NODE_ENV=production.
 */
async function sendSms({ to, message, devOtpPreview = null }) {
  const recipient = String(to || '').trim();
  if (!recipient) {
    return { sent: false, channel: 'sms', reason: 'No SMS number configured' };
  }

  const isProd = process.env.NODE_ENV === 'production';
  const apiKey = (process.env.SMS_API_KEY || '').trim();
  const providerUrl = (process.env.SMS_PROVIDER_URL || '').trim();

  if (isProd && (!apiKey || !providerUrl)) {
    throw new Error('[SMS Adapter Error] Mock SMS adapter cannot be used in production. Configure SMS_API_KEY and SMS_PROVIDER_URL.');
  }

  if (apiKey && providerUrl) {
    const response = await axios.post(
      providerUrl,
      { to: recipient, message: String(message) },
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        },
        timeout: 10000
      }
    );
    return { sent: true, channel: 'sms', mode: 'live', to: recipient, providerStatus: response.status };
  }

  // Dev/Test mock only: never reachable in NODE_ENV=production
  logger.info(
    {
      channel: 'sms',
      mode: 'mock',
      to: recipient,
      preview: String(message).slice(0, 120),
      ...(devOtpPreview ? { devOtp: devOtpPreview } : {})
    },
    'MOCK SMS notification dispatched (dev/test only)'
  );

  return { sent: true, channel: 'sms', mode: 'mock', to: recipient };
}

module.exports = { sendSms };
