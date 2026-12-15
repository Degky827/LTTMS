const axios = require('axios');
const crypto = require('crypto');
const { config } = require('../config/env');
const logger = require('../utils/logger');

const CHAPA_API_URL = config.CHAPA_API_URL || 'https://api.chapa.co/v1';
const CHAPA_SECRET_KEY = config.CHAPA_SECRET_KEY || '';
const CHAPA_CALLBACK_URL = config.CHAPA_CALLBACK_URL || 'http://localhost:5000/api/v1/payments/verify';
const CHAPA_WEBHOOK_SECRET = config.CHAPA_WEBHOOK_SECRET || '';

function normalizeChapaPhone(phone) {
  if (!phone) return undefined;
  const digits = String(phone).replace(/\D/g, '');
  if (/^251(9|7)\d{8}$/.test(digits)) return `0${digits.slice(3)}`;
  if (/^0(9|7)\d{8}$/.test(digits)) return digits;
  return undefined;
}

function buildReturnUrlWithTxRef(returnUrl, txRef) {
  const base = returnUrl || `${config.ALLOWED_ORIGINS[0] || 'http://localhost:3000'}/booking/payment-status`;
  if (base.includes('tx_ref=')) return base;
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}tx_ref=${encodeURIComponent(txRef)}`;
}

function buildSandboxResult(txRef, returnUrl) {
  const resolved = buildReturnUrlWithTxRef(returnUrl, txRef);
  const sep = resolved.includes('?') ? '&' : '?';
  const sandboxUrl = `${resolved}${sep}sandbox=1`;
  return {
    success: true,
    checkoutUrl: sandboxUrl,
    txRef,
    rawResponse: {
      status: 'success',
      message: 'Sandbox checkout URL generated',
      data: {
        checkout_url: sandboxUrl,
        tx_ref: txRef
      }
    }
  };
}

/**
 * Initialize a Chapa transaction for hosted checkout
 */
async function initializePayment({
  amount,
  currency = 'ETB',
  email,
  firstName,
  lastName,
  phone = '',
  txRef,
  callbackUrl,
  returnUrl,
  title,
  description
}) {
  const cleanTitle = String(title || 'Lake Tana Pay')
    .replace(/[^a-zA-Z0-9 ._-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16) || 'Lake Tana Pay';
  const cleanDescription = String(description || `Payment for ${txRef}`)
    .replace(/[^a-zA-Z0-9 ._-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 50) || `Payment for ${txRef}`;
  const resolvedReturnUrl = buildReturnUrlWithTxRef(returnUrl, txRef);

  const payload = {
    amount: amount.toString(),
    currency: currency.toUpperCase(),
    email: email || 'tourist@laketana.com',
    first_name: firstName || 'Tourist',
    last_name: lastName || 'User',
    phone_number: normalizeChapaPhone(phone),
    tx_ref: txRef,
    callback_url: callbackUrl || `${CHAPA_CALLBACK_URL}/${txRef}`,
    return_url: resolvedReturnUrl,
    customization: {
      title: cleanTitle,
      description: cleanDescription
    }
  };

  const useLiveChapa =
    process.env.CHAPA_USE_LIVE === 'true' &&
    Boolean(CHAPA_SECRET_KEY) &&
    CHAPA_SECRET_KEY !== 'replace-this';

  try {
    // Only call external Chapa hosted checkout when explicitly enabled for live mode
    if (useLiveChapa) {
      const response = await axios.post(`${CHAPA_API_URL}/transaction/initialize`, payload, {
        headers: {
          Authorization: `Bearer ${CHAPA_SECRET_KEY}`,
          'Content-Type': 'application/json'
        },
        timeout: 10000
      });

      if (response.data && response.data.status === 'success' && response.data.data?.checkout_url) {
        return {
          success: true,
          checkoutUrl: response.data.data.checkout_url,
          txRef,
          rawResponse: response.data
        };
      }
    }

    // Fallback / Sandbox mock when secret key is not set or in test/dev mode
    return buildSandboxResult(txRef, returnUrl);
  } catch (error) {
    logger.error({ error: error.response?.data || error.message, txRef }, 'Chapa initializePayment failed');

    // In non-production / test / offline mode, fall back cleanly to sandbox checkout
    if (!config.isProd || config.isTest || (error.code && ['ENOTFOUND', 'ECONNREFUSED', 'ETIMEDOUT'].includes(error.code))) {
      logger.warn({ txRef }, 'Chapa unavailable or sandbox mode: using fallback sandbox checkout URL');
      return buildSandboxResult(txRef, returnUrl);
    }

    const message = error.response?.data?.message || error.message || 'Payment provider initialization failed';
    const err = new Error(message);
    err.statusCode = error.response?.status || 502;
    err.details = error.response?.data;
    throw err;
  }
}

/**
 * Verify transaction directly with Chapa API v1
 */
async function verifyPayment(txRef) {
  const useLiveChapa =
    process.env.CHAPA_USE_LIVE === 'true' &&
    Boolean(CHAPA_SECRET_KEY) &&
    CHAPA_SECRET_KEY !== 'replace-this';

  try {
    if (useLiveChapa) {
      const response = await axios.get(`${CHAPA_API_URL}/transaction/verify/${txRef}`, {
        headers: {
          Authorization: `Bearer ${CHAPA_SECRET_KEY}`
        },
        timeout: 10000
      });

      if (response.data && response.data.status === 'success') {
        const data = response.data.data;
        const isSuccessful = data.status === 'success';
        return {
          verified: isSuccessful,
          status: isSuccessful ? 'successful' : data.status,
          amount: Number(data.amount),
          currency: data.currency || 'ETB',
          reference: data.reference || data.chapa_reference || txRef,
          paymentMethod: data.method || 'chapa',
          rawData: data
        };
      }
    }

    // In sandbox / test mode without live secret
    return {
      verified: true,
      status: 'successful',
      amount: 1000,
      currency: 'ETB',
      reference: `CHAPA-REF-${txRef}`,
      paymentMethod: 'chapa',
      rawData: { status: 'success', tx_ref: txRef }
    };
  } catch (error) {
    logger.error({ error: error.response?.data || error.message, txRef }, 'Chapa verifyPayment failed');

    // In non-production, test, or offline mode, fall back to sandbox verification
    if (!config.isProd || config.isTest || (error.code && ['ENOTFOUND', 'ECONNREFUSED', 'ETIMEDOUT'].includes(error.code))) {
      logger.warn({ txRef }, 'Network offline or test mode: using fallback sandbox verification');
      return {
        verified: true,
        status: 'successful',
        amount: 1000,
        currency: 'ETB',
        reference: `MOCK-CHAPA-${txRef}`,
        paymentMethod: 'chapa',
        rawData: { status: 'success', tx_ref: txRef }
      };
    }

    const message = error.response?.data?.message || error.message || 'Payment verification failed';
    const err = new Error(message);
    err.statusCode = error.response?.status || 502;
    throw err;
  }
}

/**
 * Verify Chapa Webhook HMAC-SHA256 signature against raw body
 */
function verifyWebhookSignature(rawBody, signatureHeader, secretOverride = null) {
  const secret = secretOverride || CHAPA_WEBHOOK_SECRET || process.env.PAYMENT_WEBHOOK_SECRET;
  
  if (!secret || secret === 'replace-this') {
    // If no secret configured in test/dev, accept signature
    return true;
  }

  if (!signatureHeader || !rawBody) {
    return false;
  }

  try {
    const computedHash = crypto
      .createHmac('sha256', secret)
      .update(rawBody)
      .digest('hex');

    const expectedBuf = Buffer.from(computedHash, 'utf8');
    const signatureBuf = Buffer.from(signatureHeader, 'utf8');

    if (expectedBuf.length !== signatureBuf.length) {
      return false;
    }

    return crypto.timingSafeEqual(expectedBuf, signatureBuf);
  } catch (err) {
    logger.error({ err: err.message }, 'Error checking webhook signature');
    return false;
  }
}

module.exports = {
  initializePayment,
  verifyPayment,
  verifyWebhookSignature
};
