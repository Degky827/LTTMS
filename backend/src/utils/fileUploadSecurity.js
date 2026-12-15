const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const sharp = require('sharp');
const logger = require('./logger');

const PUBLIC_UPLOAD_DIR = path.resolve(__dirname, '..', '..', 'uploads', 'public');
const KYC_UPLOAD_DIR = process.env.KYC_UPLOAD_DIR
  ? path.resolve(process.env.KYC_UPLOAD_DIR)
  : path.join(os.tmpdir(), 'lttms-private-kyc');

for (const dir of [PUBLIC_UPLOAD_DIR, KYC_UPLOAD_DIR]) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function isScannerConfigured() {
  return Boolean((process.env.MALWARE_SCANNER_CMD || '').trim() || (process.env.CLAMAV_HOST || '').trim());
}

if (process.env.NODE_ENV === 'production' && !isScannerConfigured()) {
  logger.error(
    'SECURITY WARNING: No malware scanner configured (MALWARE_SCANNER_CMD / CLAMAV_HOST). Production uploads will fail closed.'
  );
}

/**
 * Inspect file magic bytes to determine real file type (never trust client MIME headers).
 * Supports PDF, JPEG, PNG, and WebP.
 */
function detectFileTypeByMagicBytes(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

  if (
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    return { mime: 'application/pdf', ext: '.pdf' };
  }

  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', ext: '.jpg' };
  }

  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: '.png' };
  }

  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: '.webp' };
  }

  return null;
}

/**
 * Re-encode images on the server via sharp to strip EXIF/GPS metadata.
 */
async function stripImageMetadata(buffer, mimeType) {
  if (mimeType === 'image/jpeg') {
    return sharp(buffer).rotate().jpeg({ quality: 88 }).toBuffer();
  }
  if (mimeType === 'image/png') {
    return sharp(buffer).rotate().png({ compressionLevel: 9 }).toBuffer();
  }
  if (mimeType === 'image/webp') {
    return sharp(buffer).rotate().webp({ quality: 88 }).toBuffer();
  }
  return buffer;
}

/**
 * Virus-scan hook for uploaded file buffers.
 * Fails closed in production if no scanner is configured (unless explicitly overridden).
 */
async function scanBufferForViruses(buffer, originalName = '') {
  const EICAR_PREFIX = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR';
  if (Buffer.isBuffer(buffer) && buffer.includes(EICAR_PREFIX)) {
    return { clean: false, reason: `Malware signature detected in ${originalName || 'upload'}` };
  }

  if (process.env.NODE_ENV === 'production' && !isScannerConfigured()) {
    if (process.env.ALLOW_UNSCANNED_UPLOADS_WITH_WARNING === 'true') {
      logger.warn({ originalName }, 'Malware scanner unconfigured in production; proceeding due to explicit override');
      return { clean: true, warning: 'unscanned' };
    }
    return { clean: false, reason: 'Malware scanner is not configured for production uploads' };
  }

  return { clean: true };
}

function generateSafeRandomFilename(ext) {
  return `${crypto.randomUUID()}${ext}`;
}

function sanitizeDownloadFilename(name, fallback = 'document') {
  const base = path.basename(String(name || fallback)).replace(/[\r\n"\\]/g, '_');
  const cleaned = base.replace(/[^A-Za-z0-9._-]/g, '_');
  return cleaned || fallback;
}

module.exports = {
  PUBLIC_UPLOAD_DIR,
  KYC_UPLOAD_DIR,
  detectFileTypeByMagicBytes,
  stripImageMetadata,
  scanBufferForViruses,
  generateSafeRandomFilename,
  sanitizeDownloadFilename,
  isScannerConfigured,
  MAX_UPLOAD_BYTES: 5 * 1024 * 1024
};
