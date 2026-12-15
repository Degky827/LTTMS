/**
 * Ethiopian phone number, TIN, and loose licence validators.
 */

/**
 * Normalize Ethiopian mobile numbers (Ethio Telecom 09xx, Safaricom 07xx) to +251XXXXXXXXX.
 * Returns null if invalid.
 */
function normalizeEthiopianPhone(input) {
  if (input === null || input === undefined) return null;
  const compact = String(input).replace(/[\s\-().]/g, '').trim();
  if (!compact) return null;

  let subscriber = null;
  if (/^\+251[79]\d{8}$/.test(compact)) {
    subscriber = compact.slice(4);
  } else if (/^251[79]\d{8}$/.test(compact)) {
    subscriber = compact.slice(3);
  } else if (/^0[79]\d{8}$/.test(compact)) {
    subscriber = compact.slice(1);
  } else if (/^[79]\d{8}$/.test(compact)) {
    subscriber = compact;
  }

  return subscriber ? `+251${subscriber}` : null;
}

/**
 * Validate 10-digit Ethiopian Taxpayer Identification Number (TIN).
 */
function isValidEthiopianTin(tin) {
  return /^\d{10}$/.test(String(tin || '').trim());
}

/**
 * Loose licence number validation (3-64 printable chars, no control chars).
 */
function isValidLooseLicence(value) {
  const trimmed = String(value || '').trim();
  if (trimmed.length < 3 || trimmed.length > 64) return false;
  return /^[\p{L}\p{N}\s\-/.#]+$/u.test(trimmed);
}

module.exports = {
  normalizeEthiopianPhone,
  isValidEthiopianTin,
  isValidLooseLicence
};
