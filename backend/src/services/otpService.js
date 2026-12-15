const crypto = require('crypto');
const { prisma } = require('../config/database');

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const DEFAULT_MAX_ATTEMPTS = 5;
const DAILY_OTP_CAP = Number(process.env.OTP_DAILY_CAP || 10);
const testOtpStore = new Map();

function getOtpPepper() {
  if (process.env.NODE_ENV === 'production') {
    const prodPepper = String(process.env.OTP_PEPPER || '').trim();
    if (!prodPepper) {
      throw new Error('OTP_PEPPER is required in production');
    }
    return prodPepper;
  }
  return (
    process.env.OTP_PEPPER ||
    process.env.JWT_SECRET ||
    'lttms-dev-otp-pepper-change-in-production'
  );
}

function hashOtpCode(code, phone, purpose) {
  const pepper = getOtpPepper();
  if (!pepper) {
    throw new Error('OTP_PEPPER or JWT_SECRET is required');
  }
  return crypto
    .createHmac('sha256', pepper)
    .update(`${String(phone)}:${String(purpose)}:${String(code).trim()}`, 'utf8')
    .digest('hex');
}

function constantTimeHexEqual(aHex, bHex) {
  const a = Buffer.from(String(aHex || ''), 'hex');
  const b = Buffer.from(String(bHex || ''), 'hex');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Create a single active OTP (or Telegram link code) for (phone/identifier, purpose).
 * Enforces daily cap and invalidates any prior active OTP for the same (phone, purpose).
 */
async function createOtp({ phone, purpose, ipAddress = null, codeLength = 6, ttlMs = OTP_TTL_MS }) {
  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const dailyCount = await prisma.otpVerification.count({
    where: {
      phone,
      purpose,
      createdAt: { gte: since24h }
    }
  });

  if (dailyCount >= DAILY_OTP_CAP) {
    const err = new Error('Daily verification code limit reached');
    err.statusCode = 429;
    err.code = 'OTP_DAILY_CAP_EXCEEDED';
    throw err;
  }

  // Invalidate any prior active OTP for this phone + purpose (one active OTP at a time)
  await prisma.otpVerification.updateMany({
    where: {
      phone,
      purpose,
      consumedAt: null
    },
    data: {
      consumedAt: new Date()
    }
  });

  const code =
    codeLength === 8
      ? crypto.randomBytes(4).toString('hex').toUpperCase()
      : String(crypto.randomInt(100000, 1000000));

  const codeHash = hashOtpCode(code, phone, purpose);
  const expiresAt = new Date(Date.now() + ttlMs);

  const record = await prisma.otpVerification.create({
    data: {
      phone,
      codeHash,
      purpose,
      attempts: 0,
      maxAttempts: DEFAULT_MAX_ATTEMPTS,
      expiresAt,
      ipAddress
    }
  });

  if (process.env.NODE_ENV === 'test') {
    testOtpStore.set(`${phone}:${purpose}`, { code, issuedAt: Date.now() });
  }

  return { id: record.id, code, expiresAt };
}

function getTestLastOtp(phone, purpose = 'phone_verify') {
  if (process.env.NODE_ENV !== 'test') {
    const err = new Error('Test OTP hook is disabled outside NODE_ENV=test');
    err.statusCode = 404;
    throw err;
  }
  return testOtpStore.get(`${phone}:${purpose}`) || null;
}

/**
 * Verify an OTP / link code using constant-time HMAC comparison.
 * Tracks attempts, locks out on maxAttempts, and invalidates on successful use.
 */
async function verifyOtp({ phone, purpose, code }) {
  const active = await prisma.otpVerification.findFirst({
    where: {
      phone,
      purpose,
      consumedAt: null
    },
    orderBy: { createdAt: 'desc' }
  });

  if (!active) {
    return { valid: false, reason: 'invalid_or_expired' };
  }

  if (active.expiresAt.getTime() <= Date.now()) {
    await prisma.otpVerification.update({
      where: { id: active.id },
      data: { consumedAt: new Date() }
    });
    return { valid: false, reason: 'expired' };
  }

  if (active.attempts >= active.maxAttempts) {
    return { valid: false, reason: 'locked' };
  }

  const candidateHash = hashOtpCode(code, phone, purpose);
  const matches = constantTimeHexEqual(candidateHash, active.codeHash);

  if (!matches) {
    const nextAttempts = active.attempts + 1;
    await prisma.otpVerification.update({
      where: { id: active.id },
      data: {
        attempts: nextAttempts,
        ...(nextAttempts >= active.maxAttempts ? { consumedAt: new Date() } : {})
      }
    });
    return {
      valid: false,
      reason: nextAttempts >= active.maxAttempts ? 'locked' : 'mismatch',
      attemptsRemaining: Math.max(0, active.maxAttempts - nextAttempts)
    };
  }

  // Single-use: invalidate immediately on success
  await prisma.otpVerification.update({
    where: { id: active.id },
    data: { consumedAt: new Date() }
  });

  return { valid: true, recordId: active.id };
}

module.exports = {
  hashOtpCode,
  createOtp,
  verifyOtp,
  getTestLastOtp,
  OTP_TTL_MS,
  DAILY_OTP_CAP
};
