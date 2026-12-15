const jwt = require('jsonwebtoken');
const { prisma } = require('../config/database');
const { config } = require('../config/env');

// In-memory token blacklist (short-lived access tokens revoked before expiration)
const tokenBlacklist = new Map();
const BLACKLIST_CLEANUP_INTERVAL = 15 * 60 * 1000; // 15 min

const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, expiry] of tokenBlacklist) {
    if (expiry < now) tokenBlacklist.delete(key);
  }
}, BLACKLIST_CLEANUP_INTERVAL);
if (cleanupTimer.unref) {
  cleanupTimer.unref();
}

const isBlacklisted = (token) => {
  return tokenBlacklist.has(token);
};

const addToBlacklist = (token, expiresIn = 15 * 60 * 1000) => {
  tokenBlacklist.set(token, Date.now() + expiresIn);
};

function normalizeUserRecord(user) {
  if (!user) return null;
  if (user.id && !user._id) user._id = user.id;
  if (user._id && !user.id) user.id = user._id;
  return user;
}

function isTrustedCsrfOrigin(req) {
  const rawOrigin = req.headers.origin || req.headers.referer;
  if (!rawOrigin) {
    // Allow header-flagged dev tools only in non-production when no Origin/Referer is sent;
    // in production, Origin or Referer is strictly required for cookie-auth mutations.
    return !config.isProduction && (
      req.headers['x-cookie-auth'] === 'true' ||
      req.headers['x-requested-with'] === 'XMLHttpRequest'
    );
  }
  if (rawOrigin === 'null') return false;
  let originHost = '';
  try {
    originHost = new URL(rawOrigin).origin;
  } catch {
    return false;
  }
  return (
    config.ALLOWED_ORIGINS.includes(originHost) ||
    (!config.isProduction && (originHost.includes('localhost') || originHost.includes('127.0.0.1')))
  );
}

function cookieCsrfMiddleware(req, res, next) {
  const hasBearer = req.headers.authorization && req.headers.authorization.startsWith('Bearer');
  const usesCookie = !hasBearer && Boolean(req.cookies?.accessToken || req.cookies?.refreshToken);
  if (usesCookie && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    if (!isTrustedCsrfOrigin(req)) {
      return res.status(403).json({
        success: false,
        code: 'CSRF_ORIGIN_MISMATCH',
        message: 'Cross-origin request blocked by CSRF policy'
      });
    }
  }
  return next();
}

function hasPasswordChangedAfter(user, jwtTimestamp) {
  if (typeof user?.changedPasswordAfter === 'function') {
    return user.changedPasswordAfter(jwtTimestamp);
  }
  if (user?.passwordChangedAt && jwtTimestamp) {
    const changedTimestamp = Math.floor(new Date(user.passwordChangedAt).getTime() / 1000);
    return jwtTimestamp < changedTimestamp;
  }
  return false;
}

/**
 * Protect routes: verify JWT access token, check blacklist, active/suspended status, and password changes
 */
const protect = async (req, res, next) => {
  let token;
  let isCookieAuth = false;

  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith('Bearer')
  ) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token && req.cookies?.accessToken) {
    token = req.cookies.accessToken;
    isCookieAuth = true;
  }

  if (!token) {
    return res.status(401).json({ success: false, message: 'Not authorized to access this route' });
  }

  // CSRF protection for cookie-only authenticated state-changing requests
  if (isCookieAuth && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    if (!isTrustedCsrfOrigin(req)) {
      return res.status(403).json({
        success: false,
        code: 'CSRF_ORIGIN_MISMATCH',
        message: 'Cross-origin request blocked by CSRF policy'
      });
    }
  }

  if (isBlacklisted(token)) {
    return res.status(401).json({ success: false, message: 'Token has been revoked. Please log in again.' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Look up user (or use mockUser for disconnected unit tests if provided)
    let user = req.mockUser;
    if (!user) {
      user = await prisma.user.findUnique({ where: { id: decoded.id } });
    }
    user = normalizeUserRecord(user);

    if (!user) {
      return res.status(401).json({ success: false, message: 'User no longer exists' });
    }

    if (user.isActive === false) {
      return res.status(403).json({ success: false, message: 'Account has been deactivated' });
    }

    if (user.isSuspended === true) {
      return res.status(403).json({
        success: false,
        message: `Account is suspended: ${user.suspendedReason || 'Contact support for more details'}`,
        code: 'ACCOUNT_SUSPENDED'
      });
    }

    // Invalidate access token if password was changed after token issuance
    if (hasPasswordChangedAfter(user, decoded.iat)) {
      return res.status(401).json({
        success: false,
        message: 'Password recently changed. Please log in again.'
      });
    }

    req.user = user;
    req.token = token;
    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        message: 'Access token expired. Please refresh your session.',
        code: 'TOKEN_EXPIRED'
      });
    }
    return res.status(401).json({ success: false, message: 'Not authorized to access this route' });
  }
};

/**
 * Grant access to specific roles
 */
const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required'
      });
    }

    // Super admin inherits authorization unless a route specifically restricts to other non-admin scopes
    const isAuthorized = roles.includes(req.user.role) || (req.user.role === 'super_admin' && roles.includes('admin'));

    if (!isAuthorized) {
      return res.status(403).json({
        success: false,
        message: `User role ${req.user.role} is not authorized to access this route`
      });
    }
    next();
  };
};

/**
 * Require verified email address for sensitive operations
 */
const requireVerifiedEmail = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Authentication required' });
  }
  if (!req.user.isVerified) {
    return res.status(403).json({
      success: false,
      message: 'Email verification required. Please verify your email before proceeding.',
      code: 'EMAIL_NOT_VERIFIED'
    });
  }
  next();
};

/**
 * Restrict vendor functionality until administrator approval
 */
const requireApprovedVendor = async (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Authentication required' });
  }

  // Admins and super_admins bypass vendor-specific approval checks
  if (req.user.role === 'admin' || req.user.role === 'super_admin') {
    return next();
  }

  if (req.user.role !== 'vendor') {
    return res.status(403).json({
      success: false,
      message: 'Access denied: Vendor role required'
    });
  }

  // If mock vendor is attached in testing environment
  if (req.vendor && req.vendor.status === 'approved') {
    return next();
  }

  try {
    const userId = req.user.id || req.user._id;
    const vendor = await prisma.vendor.findUnique({ where: { userId } });
    if (!vendor || vendor.status !== 'approved') {
      return res.status(403).json({
        success: false,
        message: 'Access restricted: Vendor account must be approved by an administrator to access vendor features',
        code: 'VENDOR_NOT_APPROVED',
        vendorStatus: vendor ? vendor.status : 'not_registered'
      });
    }

    if (vendor.id && !vendor._id) vendor._id = vendor.id;
    req.vendor = vendor;
    next();
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
};

/**
 * Resource ownership verification middleware generator
 * @param {Function} getOwnerIdFn - Async function (req) => Promise<string>
 */
const requireOwnership = (getOwnerIdFn) => async (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Authentication required' });
  }

  // Administrative roles bypass ownership restrictions
  if (req.user.role === 'admin' || req.user.role === 'super_admin') {
    return next();
  }

  try {
    const ownerId = await getOwnerIdFn(req);
    if (!ownerId) {
      return res.status(404).json({ success: false, message: 'Resource not found' });
    }

    const currentUserId = (req.user.id || req.user._id).toString();
    if (ownerId.toString() !== currentUserId) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: You do not have permission to access or modify this resource'
      });
    }

    next();
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
};

/**
 * Helper to blacklist an access token on logout / password change
 */
const blacklistToken = (token) => {
  if (token && process.env.JWT_BLACKLIST_ENABLED !== 'false') {
    try {
      const decoded = jwt.decode(token);
      const expiresIn = decoded?.exp ? (decoded.exp * 1000 - Date.now()) : 15 * 60 * 1000;
      if (expiresIn > 0) addToBlacklist(token, expiresIn);
    } catch {
      addToBlacklist(token);
    }
  }
};

const getBlacklistSize = () => tokenBlacklist.size;
const clearBlacklist = () => tokenBlacklist.clear();

/**
 * Optional authentication: if token is present and valid, attaches req.user; otherwise proceeds as anonymous
 */
const optionalAuth = async (req, res, next) => {
  let token;
  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith('Bearer')
  ) {
    token = req.headers.authorization.split(' ')[1];
  } else if (req.cookies?.accessToken) {
    token = req.cookies.accessToken;
  }

  if (!token || isBlacklisted(token)) {
    req.user = null;
    return next();
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = normalizeUserRecord(req.mockUser || await prisma.user.findUnique({ where: { id: decoded.id } }));
    if (user && user.isActive !== false && !user.isSuspended) {
      req.user = user;
    } else {
      req.user = null;
    }
  } catch {
    req.user = null;
  }

  next();
};

module.exports = {
  protect,
  authenticate: protect,
  authorize,
  authorizeRoles: authorize,
  optionalAuth,
  requireVerifiedEmail,
  requireApprovedVendor,
  requireOwnership,
  blacklistToken,
  getBlacklistSize,
  clearBlacklist,
  isTrustedCsrfOrigin,
  cookieCsrfMiddleware
};
