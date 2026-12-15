const crypto = require('crypto');

const VERSION_PREFIX = 'v1:';
const DEV_FALLBACK_KEY = 'lttms-dev-only-encryption-key-change-in-production-32bytes';

function getRawSecret(secretOverride = null) {
  const rawSecret =
    secretOverride ||
    process.env.DATA_ENCRYPTION_KEY ||
    (process.env.NODE_ENV === 'production' ? '' : DEV_FALLBACK_KEY);

  if (!rawSecret || String(rawSecret).trim().length < 16) {
    throw new Error('DATA_ENCRYPTION_KEY is required and must be at least 16 characters');
  }
  return String(rawSecret).trim();
}

function getDerivedKey(secretOverride = null, purpose = 'lttms-kyc-aes256gcm') {
  const raw = getRawSecret(secretOverride);
  // Support raw 32-byte hex (64 hex chars) or base64 (44 chars) directly for encryption key
  if (purpose === 'lttms-kyc-aes256gcm') {
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
      return Buffer.from(raw, 'hex');
    }
    if (/^[A-Za-z0-9+/]{43}=?$/.test(raw)) {
      const decoded = Buffer.from(raw, 'base64');
      if (decoded.length === 32) return decoded;
    }
  }
  return Buffer.from(
    crypto.hkdfSync('sha256', Buffer.from(raw, 'utf8'), Buffer.from('lttms-v1-salt', 'utf8'), Buffer.from(purpose, 'utf8'), 32)
  );
}

/**
 * Encrypt sensitive string at rest using AES-256-GCM with random 12-byte IV and v1: prefix.
 */
function encryptField(plaintext, secretOverride = null) {
  if (plaintext === null || plaintext === undefined) return null;
  const value = String(plaintext).trim();
  if (!value) return null;

  const key = getDerivedKey(secretOverride, 'lttms-kyc-aes256gcm');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${VERSION_PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

/**
 * Decrypt an AES-256-GCM field encrypted by encryptField.
 */
function decryptField(ciphertext, secretOverride = null) {
  if (ciphertext === null || ciphertext === undefined) return null;
  const raw = String(ciphertext);
  if (!raw) return null;
  if (!raw.startsWith(VERSION_PREFIX)) {
    return raw;
  }

  const parts = raw.slice(VERSION_PREFIX.length).split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted field format');
  }

  const [ivB64, tagB64, dataB64] = parts;
  const key = getDerivedKey(secretOverride, 'lttms-kyc-aes256gcm');
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const data = Buffer.from(dataB64, 'base64');

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
  return decrypted.toString('utf8');
}

/**
 * Compute deterministic HMAC-SHA256 blind index of a normalized value using a separate HKDF-derived key
 * (or DATA_BLIND_INDEX_KEY if set) for duplicate detection on TIN/licence numbers without exposing plaintext.
 */
function blindIndex(value, secretOverride = null) {
  if (value === null || value === undefined) return null;
  const normalized = String(value).trim().replace(/\s+/g, ' ').toUpperCase();
  if (!normalized) return null;

  const indexKeySource = secretOverride || process.env.DATA_BLIND_INDEX_KEY || null;
  const key = indexKeySource
    ? getDerivedKey(indexKeySource, 'lttms-kyc-blind-index')
    : getDerivedKey(null, 'lttms-kyc-blind-index');

  return crypto.createHmac('sha256', key).update(normalized, 'utf8').digest('hex');
}

/**
 * Extract only the last 4 alphanumeric characters of an owner ID for minimization.
 */
function extractIdLast4(idValue) {
  const cleaned = String(idValue || '').replace(/[^A-Za-z0-9]/g, '');
  if (!cleaned) return null;
  return cleaned.slice(-4);
}

module.exports = {
  encryptField,
  decryptField,
  blindIndex,
  extractIdLast4
};
