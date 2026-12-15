const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = rateLimit;

const { normalizeEthiopianPhone } = require('../utils/ethiopianPhone');

const isProd = process.env.NODE_ENV === 'production';

/**
 * Authentication rate limiter
 * Protects login, registration, and 2FA verification from brute-force attempts
 */
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: isProd ? 20 : 10000, // Strict in production, relaxed in local dev/test
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many authentication attempts. Please try again after 15 minutes.',
    code: 'RATE_LIMIT_EXCEEDED'
  }
});

/**
 * Password recovery & reset rate limiter
 * Restricts password recovery initiation and resets
 */
const passwordResetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: isProd ? 5 : 10000, // Strict in production, relaxed in local dev/test
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many password recovery attempts. Please try again after 15 minutes.',
    code: 'RATE_LIMIT_EXCEEDED'
  }
});

/**
 * Email verification rate limiter
 * Prevents spamming verification links and resend triggers
 */
const verificationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: isProd ? 10 : 10000, // Strict in production, relaxed in local dev/test
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many email verification attempts. Please try again after 15 minutes.',
    code: 'RATE_LIMIT_EXCEEDED'
  }
});

/**
 * Refresh token rate limiter
 * Protects the token exchange endpoint from aggressive polling
 */
const refreshLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: isProd ? 60 : 10000, // Strict in production, relaxed in local dev/test
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many session refresh requests. Please try again later.',
    code: 'RATE_LIMIT_EXCEEDED'
  }
});

/**
 * Public API general rate limiter
 */
const publicLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: isProd ? 120 : 10000, // High throughput in local dev/test, restricted in production
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many requests. Please slow down.',
    code: 'RATE_LIMIT_EXCEEDED'
  }
});

const guestBookingLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: isProd ? 15 : 10000,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many guest booking requests. Please try again in a few minutes.',
    code: 'RATE_LIMIT_EXCEEDED'
  }
});

const otpIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isProd ? 30 : 10000,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many OTP requests from this IP. Please try again later.',
    code: 'RATE_LIMIT_EXCEEDED'
  }
});

const otpPhoneLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isProd ? 5 : 10000,
  keyGenerator: (req) => normalizeEthiopianPhone(req.body?.phone) || ipKeyGenerator(req.ip || '127.0.0.1'),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many OTP requests for this phone number. Please try again later.',
    code: 'RATE_LIMIT_EXCEEDED'
  }
});

const kycUploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isProd ? 20 : 10000,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many KYC document uploads. Please try again later.',
    code: 'RATE_LIMIT_EXCEEDED'
  }
});

const adminDocViewLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: isProd ? 60 : 10000,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many document view requests. Please slow down.',
    code: 'RATE_LIMIT_EXCEEDED'
  }
});

module.exports = {
  authLimiter,
  passwordResetLimiter,
  verificationLimiter,
  refreshLimiter,
  publicLimiter,
  guestBookingLimiter,
  otpIpLimiter,
  otpPhoneLimiter,
  kycUploadLimiter,
  adminDocViewLimiter
};
