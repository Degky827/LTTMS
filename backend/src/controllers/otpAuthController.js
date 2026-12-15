const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { prisma } = require('../config/database');
const authService = require('../services/authService');
const { createOtp, verifyOtp, hashOtpCode } = require('../services/otpService');
const { sendSms } = require('../services/notifications/smsAdapter');
const { verifyTelegramWebhookSecret, sendTelegram } = require('../services/notifications/telegramAdapter');
const { normalizeEthiopianPhone } = require('../utils/ethiopianPhone');
const { validatePasswordPolicy } = require('../utils/passwordPolicy');
const { recordAuditLog } = require('../utils/auditLogger');

const GENERIC_OTP_SENT_RESPONSE = {
  success: true,
  message: 'If this phone number is eligible, a verification code has been sent.'
};

const GENERIC_OTP_INVALID_MESSAGE = 'Invalid or expired verification code';

function issueCookies(res, accessToken, refreshToken, rememberMe = false, reqContext = {}) {
  const accessMaxAge = 15 * 60 * 1000;
  const refreshMaxAge = rememberMe ? 90 * 24 * 60 * 60 * 1000 : 30 * 24 * 60 * 60 * 1000;
  const secure = process.env.NODE_ENV === 'production' || Boolean(reqContext.isHttps);
  const cookieOptions = {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    path: '/'
  };

  res.cookie('accessToken', accessToken, { ...cookieOptions, maxAge: accessMaxAge });
  res.cookie('refreshToken', refreshToken, { ...cookieOptions, maxAge: refreshMaxAge });
}

/**
 * POST /api/v1/auth/otp/send
 * Sends a 6-digit HMAC-hashed OTP for register, login, or reset_password.
 * Always returns an identical response for registered and unregistered phones (no enumeration).
 */
async function sendPhoneOtp(req, res) {
  try {
    const normalizedPhone = normalizeEthiopianPhone(req.body?.phone);
    const purpose = String(req.body?.purpose || 'login').trim();
    if (!normalizedPhone) {
      return res.status(400).json({ success: false, message: 'Valid Ethiopian phone number (+251 9xx/7xx) is required' });
    }
    if (!['register', 'login', 'reset_password'].includes(purpose)) {
      return res.status(400).json({ success: false, message: 'Invalid OTP purpose' });
    }

    if (purpose === 'login' || purpose === 'reset_password') {
      const user = await prisma.user.findUnique({ where: { phone: normalizedPhone } });
      if (!user || !user.isActive || user.isSuspended) {
        return res.status(200).json(GENERIC_OTP_SENT_RESPONSE);
      }
    }

    const { code } = await createOtp({
      phone: normalizedPhone,
      purpose,
      ipAddress: req.ip || null
    });

    const smsText = `[Lake Tana] Your verification code is ${code}. It expires in 10 minutes. Do not share it.`;
    await sendSms({
      to: normalizedPhone,
      message: smsText,
      devOtpPreview: process.env.NODE_ENV !== 'production' ? code : null
    });

    return res.status(200).json(GENERIC_OTP_SENT_RESPONSE);
  } catch (err) {
    if (err.statusCode === 429) {
      return res.status(429).json({ success: false, message: err.message, code: err.code });
    }
    return res.status(500).json({ success: false, message: 'Failed to process verification code request' });
  }
}

/**
 * POST /api/v1/auth/otp/verify
 */
async function verifyPhoneOtp(req, res) {
  const normalizedPhone = normalizeEthiopianPhone(req.body?.phone);
  const purpose = String(req.body?.purpose || 'register').trim();
  const code = String(req.body?.code || '').trim();

  if (!normalizedPhone || !code) {
    return res.status(400).json({ success: false, message: GENERIC_OTP_INVALID_MESSAGE });
  }

  const result = await verifyOtp({ phone: normalizedPhone, purpose, code });
  if (!result.valid) {
    const status = result.reason === 'locked' ? 429 : 400;
    return res.status(status).json({ success: false, message: GENERIC_OTP_INVALID_MESSAGE });
  }

  await prisma.user
    .updateMany({
      where: { phone: normalizedPhone },
      data: { phoneVerified: true, isVerified: true }
    })
    .catch(() => {});

  return res.status(200).json({ success: true, message: 'Phone number verified', phone: normalizedPhone });
}

/**
 * POST /api/v1/auth/otp/login
 * Passwordless OTP login with refresh-token rotation and zero account enumeration.
 */
async function loginWithOtp(req, res) {
  const normalizedPhone = normalizeEthiopianPhone(req.body?.phone);
  const code = String(req.body?.code || '').trim();
  const rememberMe = Boolean(req.body?.rememberMe);

  if (!normalizedPhone || !code) {
    return res.status(401).json({ success: false, message: GENERIC_OTP_INVALID_MESSAGE });
  }

  const user = await prisma.user.findUnique({ where: { phone: normalizedPhone } });
  if (!user || !user.isActive || user.isSuspended) {
    return res.status(401).json({ success: false, message: GENERIC_OTP_INVALID_MESSAGE });
  }

  if (user.lockUntil && new Date(user.lockUntil).getTime() > Date.now()) {
    return res.status(401).json({ success: false, message: GENERIC_OTP_INVALID_MESSAGE });
  }

  const result = await verifyOtp({ phone: normalizedPhone, purpose: 'login', code });
  if (!result.valid) {
    if (result.reason === 'locked') {
      await prisma.user.update({
        where: { id: user.id },
        data: { lockUntil: new Date(Date.now() + 15 * 60 * 1000) }
      });
    }
    return res.status(401).json({ success: false, message: GENERIC_OTP_INVALID_MESSAGE });
  }

  const updatedUser = await prisma.user.update({
    where: { id: user.id },
    data: {
      phoneVerified: true,
      isVerified: true,
      loginAttempts: 0,
      lockUntil: null,
      lastLogin: new Date()
    }
  });

  const reqContext = {
    ip: req.ip,
    userAgent: req.headers['user-agent'],
    isHttps: req.secure || req.headers['x-forwarded-proto'] === 'https'
  };
  const tokenData = await authService.issueTokenPair(updatedUser, rememberMe, reqContext);
  issueCookies(res, tokenData.accessToken, tokenData.refreshToken, rememberMe, reqContext);

  await recordAuditLog({
    actorId: updatedUser.id,
    action: 'user.login.otp',
    targetType: 'User',
    targetId: updatedUser.id,
    ipAddress: req.ip,
    userAgent: req.headers['user-agent']
  });

  return res.status(200).json({
    success: true,
    token: tokenData.accessToken,
    refreshToken: tokenData.refreshToken,
    user: {
      id: updatedUser.id,
      name: updatedUser.name,
      email: updatedUser.email,
      phone: updatedUser.phone,
      role: updatedUser.role,
      phoneVerified: updatedUser.phoneVerified,
      isVerified: updatedUser.isVerified
    }
  });
}

/**
 * POST /api/v1/auth/otp/reset-password
 * Resets password via phone OTP and revokes all active refresh tokens.
 */
async function resetPasswordWithOtp(req, res) {
  const normalizedPhone = normalizeEthiopianPhone(req.body?.phone);
  const code = String(req.body?.code || '').trim();
  const newPassword = String(req.body?.newPassword || '');

  if (!normalizedPhone || !code) {
    return res.status(400).json({ success: false, message: GENERIC_OTP_INVALID_MESSAGE });
  }

  const pwCheck = validatePasswordPolicy(newPassword);
  if (!pwCheck.valid) {
    return res.status(400).json({ success: false, message: pwCheck.message });
  }

  const user = await prisma.user.findUnique({ where: { phone: normalizedPhone } });
  if (!user || !user.isActive || user.isSuspended) {
    return res.status(400).json({ success: false, message: GENERIC_OTP_INVALID_MESSAGE });
  }

  const result = await verifyOtp({ phone: normalizedPhone, purpose: 'reset_password', code });
  if (!result.valid) {
    return res.status(400).json({ success: false, message: GENERIC_OTP_INVALID_MESSAGE });
  }

  const salt = await bcrypt.genSalt(12);
  const hashedPassword = await bcrypt.hash(newPassword, salt);

  await prisma.user.update({
    where: { id: user.id },
    data: {
      password: hashedPassword,
      passwordChangedAt: new Date(),
      loginAttempts: 0,
      lockUntil: null
    }
  });

  await authService.revokeAllUserTokens(user.id, 'otp_password_reset');

  await recordAuditLog({
    actorId: user.id,
    action: 'user.password_reset.otp',
    targetType: 'User',
    targetId: user.id,
    ipAddress: req.ip,
    userAgent: req.headers['user-agent']
  });

  return res.status(200).json({
    success: true,
    message: 'Password has been reset and all active sessions have been revoked.'
  });
}

/**
 * POST /api/v1/auth/telegram/link-code
 * Generates a single-use 10-minute linking code for the authenticated vendor.
 */
async function createTelegramLinkCode(req, res) {
  const userId = String(req.user.id || req.user._id);
  const vendor = await prisma.vendor.findUnique({ where: { userId } });
  if (!vendor) {
    return res.status(404).json({ success: false, message: 'Vendor profile not found' });
  }

  const { code, expiresAt } = await createOtp({
    phone: `tg:${userId}`,
    purpose: 'telegram_link',
    codeLength: 8,
    ipAddress: req.ip || null
  });

  return res.status(200).json({
    success: true,
    data: {
      code,
      expiresAt,
      expiresInSeconds: 600,
      command: `/start ${code}`,
      botUsername: process.env.TELEGRAM_BOT_USERNAME || 'LakeTanaTourismBot'
    }
  });
}

/**
 * POST /api/v1/auth/telegram/webhook
 * Verifies X-Telegram-Bot-Api-Secret-Token, consumes single-use link code, and binds chat_id.
 */
async function handleTelegramWebhook(req, res) {
  const secretHeader = req.headers['x-telegram-bot-api-secret-token'];
  if (!verifyTelegramWebhookSecret(secretHeader)) {
    return res.status(401).json({ success: false, message: 'Invalid Telegram webhook secret' });
  }

  const chatId = String(req.body?.message?.chat?.id || '').trim();
  const rawText = String(req.body?.message?.text || '').trim();
  const match = /^(?:\/start\s+)?([A-Za-z0-9]{6,16})$/.exec(rawText);

  if (!chatId || !match) {
    return res.status(400).json({ success: false, message: 'Invalid Telegram link command' });
  }

  const candidateCode = match[1].toUpperCase();
  const activeTokens = await prisma.otpVerification.findMany({
    where: {
      purpose: 'telegram_link',
      consumedAt: null,
      expiresAt: { gt: new Date() }
    },
    orderBy: { createdAt: 'desc' },
    take: 50
  });

  let matchedToken = null;
  for (const tokenRec of activeTokens) {
    const expectedHash = hashOtpCode(candidateCode, tokenRec.phone, 'telegram_link');
    const a = Buffer.from(expectedHash, 'hex');
    const b = Buffer.from(tokenRec.codeHash, 'hex');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      matchedToken = tokenRec;
      break;
    }
  }

  if (!matchedToken) {
    return res.status(400).json({ success: false, message: 'Invalid or expired Telegram link code' });
  }

  const userId = matchedToken.phone.replace(/^tg:/, '');

  // Reject if chat_id is already linked to another vendor
  const existingOtherVendor = await prisma.vendor.findFirst({
    where: {
      telegramChatId: chatId,
      userId: { not: userId }
    }
  });
  if (existingOtherVendor) {
    return res.status(409).json({
      success: false,
      message: 'This Telegram account is already linked to another vendor'
    });
  }

  await prisma.otpVerification.update({
    where: { id: matchedToken.id },
    data: { consumedAt: new Date() }
  });

  const vendor = await prisma.vendor.update({
    where: { userId },
    data: { telegramChatId: chatId }
  });

  await recordAuditLog({
    actorId: userId,
    action: 'vendor.telegram.linked',
    targetType: 'Vendor',
    targetId: vendor.id,
    newState: { telegramLinked: true }
  });

  await sendTelegram({
    chatId,
    message: 'Lake Tana Tourism: Your Telegram account is now linked for KYC & booking updates.'
  }).catch(() => {});

  return res.status(200).json({ success: true, message: 'Telegram account linked successfully' });
}

module.exports = {
  sendPhoneOtp,
  verifyPhoneOtp,
  loginWithOtp,
  resetPasswordWithOtp,
  createTelegramLinkCode,
  handleTelegramWebhook
};
