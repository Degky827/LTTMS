const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PUBLIC_UPLOAD_DIR = path.resolve(__dirname, '..', '..', 'uploads', 'public');
// KYC_UPLOAD_DIR must point outside the repository and outside OneDrive in local/production setups.
// Falls back to OS temp directory only when unset (e.g. automated tests).
const KYC_UPLOAD_DIR = process.env.KYC_UPLOAD_DIR
  ? path.resolve(process.env.KYC_UPLOAD_DIR)
  : path.join(os.tmpdir(), 'lttms-private-kyc');

for (const dir of [PUBLIC_UPLOAD_DIR, KYC_UPLOAD_DIR]) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

/**
 * Inspect file magic bytes to determine real file type (never trust client MIME headers).
 * Supports PDF, JPEG, PNG, and WebP.
 * @param {Buffer} buffer
 * @returns {{ mime: string, ext: string } | null}
 */
function detectFileTypeByMagicBytes(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

  // PDF: %PDF- (25 50 44 46 2D)
  if (
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    return { mime: 'application/pdf', ext: '.pdf' };
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', ext: '.jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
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

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: '.webp' };
  }

  return null;
}

/**
 * Virus-scan hook for uploaded file buffers.
 * TODO: Integrate ClamAV (e.g. clamdscan) or an approved local malware scanner before production launch.
 * @param {Buffer} buffer
 * @param {string} originalName
 * @returns {Promise<{ clean: boolean, reason?: string }>}
 */
async function scanBufferForViruses(buffer, originalName = '') {
  // Basic EICAR test string check as a smoke test for the AV hook
  const EICAR_PREFIX = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR';
  if (Buffer.isBuffer(buffer) && buffer.includes(EICAR_PREFIX)) {
    return { clean: false, reason: `Malware signature detected in ${originalName || 'upload'}` };
  }
  return { clean: true };
}

function generateSafeRandomFilename(ext) {
  return `${crypto.randomUUID()}${ext}`;
}

module.exports = {
  PUBLIC_UPLOAD_DIR,
  KYC_UPLOAD_DIR,
  detectFileTypeByMagicBytes,
  scanBufferForViruses,
  generateSafeRandomFilename,
  MAX_UPLOAD_BYTES: 5 * 1024 * 1024
};
