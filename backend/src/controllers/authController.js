const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { authenticator } = require('otplib');
const { prisma } = require('../config/database');
const logger = require('../utils/logger');
const sendEmail = require('../utils/email');
const { blacklistToken } = require('../middlewares/auth');
const authService = require('../services/authService');
const { recordAuditLog } = require('../utils/auditLogger');
const { validatePasswordPolicy } = require('../utils/passwordPolicy');

const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_DURATION = 30 * 60 * 1000; // 30 minutes

function isAccountLocked(user) {
  return Boolean(user?.lockUntil && new Date(user.lockUntil).getTime() > Date.now());
}

async function matchUserPassword(enteredPassword, hashedPassword) {
  if (!enteredPassword || !hashedPassword) return false;
  return bcrypt.compare(enteredPassword, hashedPassword);
}

async function hashUserPassword(password) {
  const salt = await bcrypt.genSalt(12);
  return bcrypt.hash(password, salt);
}

function createHashedTokenPair(ttlMs) {
  const plainToken = crypto.randomBytes(32).toString('hex');
  const hashedToken = crypto.createHash('sha256').update(plainToken).digest('hex');
  const expiresAt = new Date(Date.now() + ttlMs);
  return { plainToken, hashedToken, expiresAt };
}

const sendTokenResponse = async (user, statusCode, res, rememberMe = false, reqContext = {}) => {
  const tokenData = await authService.issueTokenPair(user, rememberMe, reqContext);
  const { accessToken, refreshToken } = tokenData;

  const accessMaxAge = 15 * 60 * 1000; // Always 15 minutes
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

  logger.info({ userId: user.id || user._id, role: user.role }, 'Auth token issued');

  const safeUser = authService.sanitizeUser(user);
  const isBrowserCookieClient = Boolean(reqContext.isBrowserClient);

  if (isBrowserCookieClient) {
    return res.status(statusCode).json({
      success: true,
      user: safeUser,
      data: {
        user: safeUser
      }
    });
  }

  return res.status(statusCode).json({
    success: true,
    token: accessToken,
    refreshToken,
    user: safeUser,
    data: {
      accessToken,
      refreshToken,
      user: safeUser
    }
  });
};

function resolveFrontendOrigin(req) {
  const configuredOrigins = (process.env.FRONTEND_ORIGIN || 'http://localhost:3000')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const reqOrigin = typeof req?.get === 'function' ? req.get('origin')?.trim().replace(/\/+$/, '') : '';
  if (reqOrigin && (configuredOrigins.includes(reqOrigin) || reqOrigin.includes('localhost') || reqOrigin.includes('127.0.0.1'))) {
    return reqOrigin;
  }
  return configuredOrigins[0] || 'http://localhost:3000';
}

function handleAuthError(res, err, fallbackMessage = 'Request could not be completed') {
  const message = String(err?.message || '');
  if (err?.code === 'P2002') {
    return res.status(409).json({
      success: false,
      code: 'DUPLICATE_ACCOUNT',
      message: 'An account with this email or phone number already exists.'
    });
  }

  const isDatabaseConnectivityError =
    err?.name === 'PrismaClientInitializationError' ||
    ['P1001', 'P1002', 'P1008', 'P1017', 'P2024'].includes(err?.code) ||
    message.includes("Can't reach database server") ||
    message.includes('Server has closed the connection');

  logger.error({ err: message, code: err?.code }, 'Auth controller error');

  if (isDatabaseConnectivityError) {
    return res.status(503).json({
      success: false,
      code: 'SERVICE_UNAVAILABLE',
      message: 'Database connection is temporarily unavailable. Please try again in a moment.'
    });
  }

  return res.status(400).json({
    success: false,
    message: message || fallbackMessage
  });
}

const auditLog = (action, userId, details = {}) => {
  logger.info({ action, userId, ...details, timestamp: new Date().toISOString() }, 'AUDIT');
};

// ========== REGISTER ==========

exports.register = async (req, res) => {
  try {
    const {
      name,
      email: rawEmail,
      password,
      phone,
      role: requestedRole,
      customerType: requestedCustomerType,
      vendorType: requestedVendorType,
      businessName,
      businessType,
      location,
      businessDesc,
      contactLanguage,
      preferredLanguage,
      consentAccepted,
      consentNoticeVersion,
      tradeLicenseNumber,
      tradeLicenceNumber,
      tourismLicenseNumber,
      smsNumber,
      telegramChatId,
      permits
    } = req.body;

    const email = typeof rawEmail === 'string' ? rawEmail.toLowerCase().trim() : '';

    if (!name || !email || !password) {
      return res.status(400).json({ success: false, message: 'Name, email, and password are required' });
    }

    if (requestedRole && !['tourist', 'vendor'].includes(requestedRole)) {
      return res.status(400).json({
        success: false,
        message: 'Public registration allows only tourist or vendor roles'
      });
    }

    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      return res.status(409).json({ success: false, message: 'An account with this email already exists' });
    }

    if (consentAccepted !== true) {
      return res.status(400).json({
        success: false,
        message: 'Consent to the Terms and Privacy Notice is required'
      });
    }

    const pwCheck = validatePasswordPolicy(password);
    if (!pwCheck.valid) {
      return res.status(400).json({ success: false, message: pwCheck.message });
    }

    const role = requestedRole === 'vendor' ? 'vendor' : 'tourist';
    const customerType = requestedCustomerType === 'business' ? 'business' : 'individual';
    const resolvedTradeLicence = (tradeLicenceNumber || tradeLicenseNumber || '').trim() || null;

    if (role === 'tourist' && customerType === 'business') {
      if (!businessName || !String(businessName).trim() || !resolvedTradeLicence) {
        return res.status(400).json({
          success: false,
          message: 'Business buyers must provide business name and trade licence number'
        });
      }
    }

    const allowedVendorTypes = ['general', 'rental_owner', 'boat_fisher', 'shore_fisher'];
    const vendorType = allowedVendorTypes.includes(requestedVendorType) ? requestedVendorType : 'general';
    const resolvedLanguage =
      preferredLanguage === 'am' || contactLanguage === 'am' ? 'am' : 'en';
    const hashedPassword = await hashUserPassword(password);
    const { plainToken: verificationToken, hashedToken, expiresAt } = createHashedTokenPair(24 * 60 * 60 * 1000);

    const user = await prisma.user.create({
      data: {
        name,
        email,
        password: hashedPassword,
        phone: phone || null,
        languagePreference: resolvedLanguage,
        role,
        customerType,
        businessName: role === 'tourist' && customerType === 'business' ? String(businessName).trim() : null,
        tradeLicenceNumber: role === 'tourist' && customerType === 'business' ? resolvedTradeLicence : null,
        isActive: true,
        isSuspended: false,
        verificationToken: hashedToken,
        verificationTokenExpire: expiresAt
      }
    });

    if (typeof prisma?.consent?.create === 'function') {
      await prisma.consent.create({
        data: {
          userId: user.id,
          purpose: 'terms_and_privacy',
          granted: true,
          noticeVersion: consentNoticeVersion || '2026-12-v1'
        }
      }).catch((consentErr) => {
        logger.warn({ err: consentErr.message, userId: user.id }, 'Consent persistence note');
      });
    }

    if (role === 'vendor') {
      try {
        const resolvedBusinessName = businessName || `${name}'s Tourism Services`;
        const vendor = await prisma.vendor.create({
          data: {
            userId: user.id,
            businessName: resolvedBusinessName,
            businessType: businessType || 'boat_tour',
            vendorType,
            location: location || 'Bahir Dar',
            businessDescription: businessDesc || null,
            description: businessDesc || null,
            phone: phone || null,
            contactLanguage: contactLanguage === 'am' ? 'am' : 'en',
            tradeLicenseNumber: tradeLicenseNumber ? tradeLicenseNumber.trim() : null,
            tourismLicenseNumber: tourismLicenseNumber ? tourismLicenseNumber.trim() : null,
            smsNumber: smsNumber ? smsNumber.trim() : (phone || null),
            telegramChatId: telegramChatId ? telegramChatId.trim() : null,
            verificationStatus: 'draft',
            status: 'pending'
          }
        });
        if (Array.isArray(permits) && permits.length > 0 && typeof prisma.vendorPermit?.createMany === 'function') {
          await prisma.vendorPermit.createMany({
            data: permits.map((p) => ({
              vendorId: vendor.id,
              permitType: p.permitType,
              permitNumber: p.permitNumber ? String(p.permitNumber).trim() : null,
              issuer: p.issuer ? String(p.issuer).trim() : null,
              fileRef: p.fileRef ? String(p.fileRef).trim() : null,
              expiresAt: p.expiresAt ? new Date(p.expiresAt) : null,
              status: 'pending'
            }))
          });
        }
        auditLog('vendor.registered.pending', user.id, { businessName: resolvedBusinessName, vendorType, status: 'pending' });
      } catch (vendorErr) {
        logger.warn({ err: vendorErr.message, userId: user.id }, 'Vendor record initialization note');
      }
    }

    const frontendOrigin = resolveFrontendOrigin(req);
    const verifyUrl = `${frontendOrigin}/verify-email/${verificationToken}`;

    await sendEmail({
      to: user.email,
      subject: 'Verify your Lake Tana account',
      template: 'email-verification',
      context: { name: user.name, url: verifyUrl }
    }).catch(() => {});

    auditLog('user.register', user.id, { role: user.role });

    // FIX: Don't auto-login unverified users - require email verification first
    const safeUser = authService.sanitizeUser(user);
    
    res.status(201).json({
      success: true,
      message: 'Registration successful. Please check your email to verify your account.',
      requiresVerification: true,
      user: safeUser
    });
  } catch (err) {
    handleAuthError(res, err, 'Registration failed');
  }
};

// ========== LOGIN ==========

exports.login = async (req, res) => {
  try {
    const { email: rawEmail, password, rememberMe } = req.body;
    const email = typeof rawEmail === 'string' ? rawEmail.toLowerCase().trim() : '';

    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Please provide an email and password' });
    }

    const user = await prisma.user.findUnique({ where: { email } });

    if (!user) {
      return res.status(401).json({ success: false, message: 'Incorrect details' });
    }

    if (isAccountLocked(user)) {
      return res.status(423).json({
        success: false,
        message: 'Too many attempts, try again later'
      });
    }

    const isMatch = await matchUserPassword(password, user.password);

    if (!isMatch) {
      const nextAttempts = (user.loginAttempts || 0) + 1;
      if (nextAttempts >= MAX_LOGIN_ATTEMPTS) {
        const lockUntil = new Date(Date.now() + LOCK_DURATION);
        await prisma.user.update({
          where: { id: user.id },
          data: {
            loginAttempts: nextAttempts,
            lockUntil
          }
        });
        auditLog('user.locked', user.id, { reason: 'Max login attempts' });
        await recordAuditLog({
          actorId: user.id,
          action: 'user.locked',
          targetType: 'User',
          targetId: user.id,
          newState: { loginAttempts: nextAttempts, lockUntil: lockUntil.toISOString() },
          metadata: { reason: 'Max login attempts' },
          req
        });
        return res.status(423).json({
          success: false,
          message: 'Too many attempts, try again later'
        });
      }
      await prisma.user.update({
        where: { id: user.id },
        data: { loginAttempts: nextAttempts }
      });
      if (nextAttempts >= 3) {
        await recordAuditLog({
          actorId: user.id,
          action: 'user.login.failed_repeated',
          targetType: 'User',
          targetId: user.id,
          metadata: { attempts: nextAttempts },
          req
        });
      }
      return res.status(401).json({
        success: false,
        message: 'Incorrect details'
      });
    }

    if (user.isActive === false) {
      return res.status(403).json({
        success: false,
        message: 'Account has been deactivated. Please contact support.'
      });
    }

    if (user.isSuspended === true) {
      return res.status(403).json({
        success: false,
        message: `Account is suspended: ${user.suspendedReason || 'Please contact support.'}`
      });
    }

    // FIX: Require email verification before login
    if (!user.isVerified) {
      return res.status(403).json({
        success: false,
        message: 'Please verify your email address before logging in. Check your inbox for the verification link.',
        code: 'EMAIL_NOT_VERIFIED',
        requiresVerification: true,
        email: user.email
      });
    }

    const updatedUser = await prisma.user.update({
      where: { id: user.id },
      data: {
        loginAttempts: 0,
        lockUntil: null,
        lastLogin: new Date()
      }
    });

    auditLog('user.login', updatedUser.id, { role: updatedUser.role });

    if (updatedUser.twoFactorEnabled) {
      const code = authenticator.generate(updatedUser.twoFactorSecret);
      await sendEmail({
        to: updatedUser.email,
        subject: 'Your 2FA verification code',
        template: '2fa-code',
        context: { name: updatedUser.name, code }
      }).catch(() => {});

      const twoFactorToken = jwt.sign(
        { id: updatedUser.id, type: '2fa', role: updatedUser.role },
        process.env.JWT_SECRET,
        { expiresIn: '10m' }
      );
      return res.status(200).json({
        success: true,
        requiresTwoFactor: true,
        twoFactorToken,
        message: '2FA code sent to your email.'
      });
    }

    const reqContext = {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
      isHttps: Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https'),
      isBrowserClient: Boolean(req.headers?.origin || req.headers?.['x-cookie-auth'] === 'true')
    };
    await sendTokenResponse(updatedUser, 200, res, rememberMe, reqContext);
  } catch (err) {
    handleAuthError(res, err, 'Registration failed');
  }
};

// ========== VERIFY 2FA ==========

exports.verifyTwoFactor = async (req, res) => {
  try {
    const { twoFactorToken, code } = req.body;
    if (!twoFactorToken || !code) {
      return res.status(400).json({ success: false, message: 'Token and code are required' });
    }

    let decoded;
    try {
      decoded = jwt.verify(twoFactorToken, process.env.JWT_SECRET);
    } catch {
      return res.status(401).json({ success: false, message: 'Invalid or expired 2FA token' });
    }

    const user = await prisma.user.findUnique({ where: { id: String(decoded.id) } });
    if (!user) {
      return res.status(401).json({ success: false, message: 'User not found' });
    }

    const isValid = authenticator.check(code, user.twoFactorSecret);
    if (!isValid) {
      return res.status(401).json({ success: false, message: 'Invalid 2FA code' });
    }

    auditLog('user.2fa.verify', user.id);

    const reqContext = {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
      isHttps: Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https'),
      isBrowserClient: Boolean(req.headers?.origin || req.headers?.['x-cookie-auth'] === 'true')
    };
    await sendTokenResponse(user, 200, res, false, reqContext);
  } catch (err) {
    handleAuthError(res, err, 'Registration failed');
  }
};

// ========== ENABLE 2FA ==========

exports.enableTwoFactor = async (req, res) => {
  try {
    const userId = String(req.user.id || req.user._id);
    const secret = authenticator.generateSecret();

    await prisma.user.update({
      where: { id: userId },
      data: { twoFactorSecret: secret }
    });

    const otpauth = authenticator.keyuri(req.user.email, 'Lake Tana Eco-Tourism', secret);
    auditLog('user.2fa.enable', userId);

    res.status(200).json({
      success: true,
      secret,
      otpauth,
      message: '2FA enabled. Scan the QR code or use the secret key in your authenticator app.'
    });
  } catch (err) {
    handleAuthError(res, err, 'Registration failed');
  }
};

// ========== DISABLE 2FA ==========

exports.disableTwoFactor = async (req, res) => {
  try {
    const userId = String(req.user.id || req.user._id);
    await prisma.user.update({
      where: { id: userId },
      data: {
        twoFactorEnabled: false,
        twoFactorSecret: null
      }
    });

    auditLog('user.2fa.disable', userId);
    res.status(200).json({ success: true, message: '2FA disabled.' });
  } catch (err) {
    handleAuthError(res, err, 'Registration failed');
  }
};

// ========== VERIFY EMAIL ==========

exports.verifyEmail = async (req, res) => {
  try {
    const hashedToken = crypto.createHash('sha256').update(req.params.token).digest('hex');

    const user = await prisma.user.findFirst({
      where: {
        verificationToken: hashedToken,
        verificationTokenExpire: { gt: new Date() }
      }
    });

    if (!user) {
      return res.status(400).json({ success: false, message: 'Invalid or expired verification token' });
    }

    await prisma.user.update({
      where: { id: user.id },
      data: {
        isVerified: true,
        verificationToken: null,
        verificationTokenExpire: null
      }
    });

    let unlinkedGuestBookingsCount = 0;
    if (typeof prisma?.booking?.count === 'function' && user.email) {
      unlinkedGuestBookingsCount = await prisma.booking
        .count({
          where: {
            userId: null,
            guestEmail: { equals: user.email, mode: 'insensitive' }
          }
        })
        .catch(() => 0);
    }

    auditLog('user.verify', user.id);
    res.status(200).json({
      success: true,
      message: 'Email verified successfully. You can now log in.',
      unlinkedGuestBookingsCount
    });
  } catch (err) {
    handleAuthError(res, err, 'Registration failed');
  }
};

// ========== RESEND VERIFICATION EMAIL ==========

exports.resendVerification = async (req, res) => {
  try {
    const rawEmail = req.body?.email || req.user?.email;
    const email = typeof rawEmail === 'string' ? rawEmail.toLowerCase().trim() : '';

    if (!email) {
      return res.status(400).json({ success: false, message: 'Please provide an email address' });
    }

    const user = await prisma.user.findUnique({ where: { email } });

    if (!user) {
      return res.status(200).json({
        success: true,
        message: 'If an account with that email exists, a verification link has been sent.'
      });
    }

    if (user.isVerified) {
      return res.status(400).json({
        success: false,
        message: 'This account has already been verified'
      });
    }

    const { plainToken: verificationToken, hashedToken, expiresAt } = createHashedTokenPair(24 * 60 * 60 * 1000);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        verificationToken: hashedToken,
        verificationTokenExpire: expiresAt
      }
    });

    const frontendOrigin = resolveFrontendOrigin(req);
    const verifyUrl = `${frontendOrigin}/verify-email/${verificationToken}`;

    await sendEmail({
      to: user.email,
      subject: 'Verify your Lake Tana account',
      template: 'email-verification',
      context: { name: user.name, url: verifyUrl }
    }).catch(() => {});

    auditLog('user.resendVerification', user.id);

    res.status(200).json({
      success: true,
      message: 'If an account with that email exists, a verification link has been sent.'
    });
  } catch (err) {
    handleAuthError(res, err, 'Registration failed');
  }
};

// ========== FORGOT PASSWORD ==========

exports.forgotPassword = async (req, res) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.toLowerCase().trim() : '';
    if (!email) {
      return res.status(400).json({ success: false, message: 'Please provide an email address' });
    }

    const user = await prisma.user.findUnique({ where: { email } });

    if (!user) {
      return res.status(200).json({
        success: true,
        message: 'If an account with that email exists, a reset link has been sent.'
      });
    }

    const { plainToken: resetToken, hashedToken, expiresAt } = createHashedTokenPair(60 * 60 * 1000);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        resetPasswordToken: hashedToken,
        resetPasswordExpire: expiresAt
      }
    });

    const frontendOrigin = resolveFrontendOrigin(req);
    const resetUrl = `${frontendOrigin}/reset-password/${resetToken}`;

    await sendEmail({
      to: user.email,
      subject: 'Password reset request for Lake Tana',
      template: 'password-reset',
      context: { name: user.name, url: resetUrl }
    }).catch(() => {});

    auditLog('user.forgotPassword', user.id);

    res.status(200).json({
      success: true,
      message: 'If an account with that email exists, a reset link has been sent.'
    });
  } catch (err) {
    handleAuthError(res, err, 'Registration failed');
  }
};

// ========== RESET PASSWORD ==========

exports.resetPassword = async (req, res) => {
  try {
    const hashedToken = crypto.createHash('sha256').update(req.params.token).digest('hex');

    const user = await prisma.user.findFirst({
      where: {
        resetPasswordToken: hashedToken,
        resetPasswordExpire: { gt: new Date() }
      }
    });

    if (!user) {
      return res.status(400).json({ success: false, message: 'Invalid or expired reset token' });
    }

    const { password } = req.body;
    const pwCheck = validatePasswordPolicy(password);
    if (!pwCheck.valid) {
      return res.status(400).json({ success: false, message: pwCheck.message });
    }

    const hashedPassword = await hashUserPassword(password);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        password: hashedPassword,
        resetPasswordToken: null,
        resetPasswordExpire: null,
        loginAttempts: 0,
        lockUntil: null,
        passwordChangedAt: new Date()
      }
    });

    await authService.revokeAllUserTokens(user.id, 'password_reset');

    await sendEmail({
      to: user.email,
      subject: 'Your Password Has Been Reset - Lake Tana',
      template: 'password-reset-success',
      context: { name: user.name }
    }).catch(() => {});

    auditLog('user.resetPassword', user.id);
    await recordAuditLog({
      actorId: user.id,
      action: 'user.resetPassword',
      targetType: 'User',
      targetId: user.id,
      req
    });
    res.status(200).json({ success: true, message: 'Password reset successful. You can now log in.' });
  } catch (err) {
    handleAuthError(res, err, 'Registration failed');
  }
};

// ========== CHANGE PASSWORD ==========

exports.changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ success: false, message: 'Current and new password are required' });
    }
    const pwCheck = validatePasswordPolicy(newPassword);
    if (!pwCheck.valid) {
      return res.status(400).json({ success: false, message: pwCheck.message });
    }
    if (currentPassword === newPassword) {
      return res.status(400).json({ success: false, message: 'New password cannot be the same as current password' });
    }

    const userId = String(req.user.id || req.user._id);
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const isMatch = await matchUserPassword(currentPassword, user.password);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Current password is incorrect' });
    }

    const hashedPassword = await hashUserPassword(newPassword);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        password: hashedPassword,
        passwordChangedAt: new Date()
      }
    });

    await authService.revokeAllUserTokens(user.id, 'password_change');

    if (req.token) {
      blacklistToken(req.token);
    }

    res.clearCookie('accessToken');
    res.clearCookie('refreshToken');

    await sendEmail({
      to: user.email,
      subject: 'Security Alert: Password Changed - Lake Tana',
      template: 'password-changed',
      context: { name: user.name }
    }).catch(() => {});

    auditLog('user.changePassword', user.id);
    await recordAuditLog({
      actorId: user.id,
      action: 'user.changePassword',
      targetType: 'User',
      targetId: user.id,
      req
    });

    res.status(200).json({
      success: true,
      message: 'Password changed successfully. Please log in again.'
    });
  } catch (err) {
    handleAuthError(res, err, 'Registration failed');
  }
};

// ========== REFRESH TOKEN ==========

exports.refresh = async (req, res) => {
  try {
    const refreshToken = req.cookies?.refreshToken || req.body?.refreshToken;

    if (!refreshToken) {
      return res.status(401).json({ success: false, message: 'No refresh token provided' });
    }

    const reqContext = {
      ip: req.ip,
      userAgent: req.headers['user-agent']
    };

    const rotationResult = await authService.rotateRefreshToken(refreshToken, reqContext);

    if (rotationResult.status === 'reuse_detected') {
      res.clearCookie('accessToken');
      res.clearCookie('refreshToken');
      return res.status(401).json({
        success: false,
        message: rotationResult.message,
        code: 'TOKEN_REUSE_DETECTED'
      });
    }

    if (rotationResult.status === 'user_inactive') {
      res.clearCookie('accessToken');
      res.clearCookie('refreshToken');
      return res.status(403).json({
        success: false,
        message: rotationResult.message
      });
    }

    if (rotationResult.status !== 'success') {
      return res.status(401).json({
        success: false,
        message: rotationResult.message || 'Invalid or expired refresh token'
      });
    }

    const { tokens, user } = rotationResult;
    const safeUser = authService.sanitizeUser(user);

    const secure = process.env.NODE_ENV === 'production' || Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https');
    const cookieOptions = {
      httpOnly: true,
      secure,
      sameSite: secure ? 'none' : 'lax',
      path: '/'
    };

    res.cookie('accessToken', tokens.accessToken, { ...cookieOptions, maxAge: 15 * 60 * 1000 });
    res.cookie('refreshToken', tokens.refreshToken, { ...cookieOptions, maxAge: 30 * 24 * 60 * 60 * 1000 });

    logger.info({ userId: user.id || user._id, family: tokens.family }, 'Refresh token rotated successfully');

    const isBrowserCookieClient = Boolean(req.headers?.origin || req.headers?.['x-cookie-auth'] === 'true');
    if (isBrowserCookieClient) {
      return res.status(200).json({
        success: true,
        user: safeUser,
        data: { user: safeUser }
      });
    }

    res.status(200).json({
      success: true,
      token: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: safeUser,
      data: {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        user: safeUser
      }
    });
  } catch {
    return res.status(401).json({ success: false, message: 'Invalid or expired refresh token' });
  }
};

// ========== LOGOUT ==========

exports.logout = async (req, res) => {
  const refreshToken = req.cookies?.refreshToken || req.body?.refreshToken;

  if (refreshToken) {
    await authService.revokeRefreshToken(refreshToken, 'user_logout');
  }

  if (req.token) {
    blacklistToken(req.token);
  }

  res.clearCookie('accessToken');
  res.clearCookie('refreshToken');

  auditLog('user.logout', req.user?.id || req.user?._id);

  res.status(200).json({ success: true, message: 'Logged out successfully' });
};

// ========== LOGOUT ALL SESSIONS ==========

exports.logoutAll = async (req, res) => {
  const userId = req.user?.id || req.user?._id;
  if (userId) {
    await authService.revokeAllUserTokens(userId, 'logout_all');
    await prisma.user.update({
      where: { id: String(userId) },
      data: { passwordChangedAt: new Date() }
    }).catch(() => {});
  }

  if (req.token) {
    blacklistToken(req.token);
  }

  res.clearCookie('accessToken');
  res.clearCookie('refreshToken');

  auditLog('user.logoutAll', userId);
  res.status(200).json({ success: true, message: 'Logged out from all sessions successfully' });
};

// ========== GET ME ==========

exports.getMe = async (req, res) => {
  const userId = String(req.user.id || req.user._id);
  const user = await prisma.user.findUnique({ where: { id: userId } });
  const safeUser = authService.sanitizeUser(user || req.user);

  res.status(200).json({
    success: true,
    data: safeUser,
    user: safeUser
  });
};

// ========== UPDATE PROFILE ==========

exports.updateProfile = async (req, res) => {
  try {
    const userId = String(req.user.id || req.user._id);
    const existing = await prisma.user.findUnique({ where: { id: userId } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const { name, phone, bio, languagePreference, avatar } = req.body;
    const updateData = {};
    if (name !== undefined) updateData.name = name;
    if (phone !== undefined) updateData.phone = phone;
    if (bio !== undefined) updateData.bio = bio;
    if (languagePreference !== undefined) updateData.languagePreference = languagePreference;
    if (avatar !== undefined) updateData.avatar = avatar;

    const user = await prisma.user.update({
      where: { id: userId },
      data: updateData
    });

    const safeUser = authService.sanitizeUser(user);
    auditLog('user.profile.update', user.id);

    res.status(200).json({
      success: true,
      message: 'Profile updated successfully',
      data: safeUser,
      user: safeUser
    });
  } catch (err) {
    handleAuthError(res, err, 'Registration failed');
  }
};

// ========== GET ACCOUNT STATUS ==========

exports.getAccountStatus = async (req, res) => {
  const userId = String(req.user.id || req.user._id);
  const user = await prisma.user.findUnique({ where: { id: userId } });
  const target = user || req.user;

  res.status(200).json({
    success: true,
    data: {
      id: target.id || target._id,
      email: target.email,
      role: target.role,
      isActive: target.isActive !== false,
      isSuspended: Boolean(target.isSuspended),
      suspendedReason: target.suspendedReason || null,
      isVerified: Boolean(target.isVerified),
      twoFactorEnabled: Boolean(target.twoFactorEnabled),
      isLocked: isAccountLocked(target),
      loginAttempts: target.loginAttempts || 0,
      createdAt: target.createdAt
    }
  });
};

// ========== GET ACTIVE SESSIONS ==========

exports.getActiveSessions = async (req, res) => {
  try {
    const userId = req.user.id || req.user._id;
    const sessions = await authService.getUserActiveSessions(userId);

    res.status(200).json({
      success: true,
      count: sessions.length,
      data: sessions
    });
  } catch (err) {
    handleAuthError(res, err, 'Registration failed');
  }
};

// ========== REVOKE SPECIFIC SESSION ==========

exports.revokeSession = async (req, res) => {
  try {
    const userId = req.user.id || req.user._id;
    const sessionId = req.params.id;

    const revoked = await authService.revokeSessionById(userId, sessionId);
    if (!revoked) {
      return res.status(404).json({
        success: false,
        message: 'Session not found or already revoked'
      });
    }

    auditLog('user.session.revoke', userId, { sessionId });

    res.status(200).json({
      success: true,
      message: 'Session revoked successfully'
    });
  } catch (err) {
    handleAuthError(res, err, 'Registration failed');
  }
};

// ========== GUEST BOOKING LINKING (POST-EMAIL-VERIFICATION) ==========

exports.getPendingGuestBookings = async (req, res) => {
  try {
    if (!req.user?.isVerified) {
      return res.status(403).json({
        success: false,
        message: 'Email verification is required before linking guest bookings'
      });
    }

    const email = typeof req.user.email === 'string' ? req.user.email.trim().toLowerCase() : '';
    if (!email || typeof prisma?.booking?.findMany !== 'function') {
      return res.status(200).json({ success: true, count: 0, bookings: [] });
    }

    const bookings = await prisma.booking.findMany({
      where: {
        userId: null,
        guestEmail: { equals: email, mode: 'insensitive' }
      },
      select: {
        id: true,
        bookingNumber: true,
        bookingDate: true,
        totalAmount: true,
        status: true,
        service: { select: { id: true, title: true } }
      },
      orderBy: { createdAt: 'desc' },
      take: 25
    });

    res.status(200).json({
      success: true,
      count: bookings.length,
      bookings
    });
  } catch (err) {
    handleAuthError(res, err, 'Failed to check guest bookings');
  }
};

exports.linkGuestBookings = async (req, res) => {
  try {
    if (!req.user?.isVerified) {
      return res.status(403).json({
        success: false,
        message: 'Email verification is required before linking guest bookings'
      });
    }

    if (req.body?.confirm !== true) {
      return res.status(400).json({
        success: false,
        message: 'Explicit confirmation is required to link earlier guest bookings'
      });
    }

    const userId = String(req.user.id || req.user._id);
    const email = typeof req.user.email === 'string' ? req.user.email.trim().toLowerCase() : '';
    if (!email || typeof prisma?.booking?.updateMany !== 'function') {
      return res.status(200).json({ success: true, linkedCount: 0 });
    }

    const result = await prisma.booking.updateMany({
      where: {
        userId: null,
        guestEmail: { equals: email, mode: 'insensitive' }
      },
      data: { userId }
    });

    await recordAuditLog({
      actorId: userId,
      action: 'user.guestBookings.linked',
      targetType: 'User',
      targetId: userId,
      metadata: { linkedCount: result.count || 0, email },
      req
    });

    res.status(200).json({
      success: true,
      linkedCount: result.count || 0,
      message: `Linked ${result.count || 0} earlier guest booking(s) to your account.`
    });
  } catch (err) {
    handleAuthError(res, err, 'Failed to link guest bookings');
  }
};
