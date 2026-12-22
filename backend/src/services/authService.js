const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { prisma, isDBConnected } = require('../config/database');
const logger = require('../utils/logger');

// Fallback in-memory session store when DB is disconnected (e.g. in standalone unit tests)
const memorySessionStore = new Map();

/**
 * Hash a refresh token using SHA-256
 * @param {string} token
 * @returns {string} hex digest
 */
const hashToken = (token) => {
  return crypto.createHash('sha256').update(token).digest('hex');
};

/**
 * Return only public, safe user properties (strips sensitive hashes, secrets, and attempt counts)
 * @param {object} user
 * @returns {object} safe user profile
 */
const sanitizeUser = (user) => {
  if (!user) return null;
  const raw = user.toObject ? user.toObject() : { ...user };
  const id = raw.id || (raw._id ? raw._id.toString() : null);
  return {
    id,
    _id: id,
    name: raw.name,
    email: raw.email,
    phone: raw.phone || null,
    role: raw.role,
    avatar: raw.avatar || null,
    bio: raw.bio || null,
    languagePreference: raw.languagePreference || 'en',
    customerType: raw.customerType || 'individual',
    businessName: raw.businessName || null,
    tradeLicenceNumber: raw.tradeLicenceNumber || null,
    isVerified: Boolean(raw.isVerified),
    isActive: raw.isActive !== undefined ? Boolean(raw.isActive) : true,
    isSuspended: Boolean(raw.isSuspended),
    suspendedReason: raw.suspendedReason || null,
    twoFactorEnabled: Boolean(raw.twoFactorEnabled),
    lastLogin: raw.lastLogin || null,
    createdAt: raw.createdAt || null
  };
};

/**
 * Issue an access token and a hashed refresh token pair
 */
const issueTokenPair = async (user, rememberMe = false, reqContext = {}) => {
  const userId = String(user.id || user._id);
  // Access token is always short-lived (15m); rememberMe only extends refresh token lifetime
  const accessExpiry = process.env.JWT_EXPIRES_IN || '15m';
  const refreshExpiry = rememberMe ? '90d' : process.env.JWT_REFRESH_EXPIRES_IN || '30d';

  const issuer = process.env.JWT_ISSUER || 'lttms-api';
  const audience = process.env.JWT_AUDIENCE || 'lttms-client';

  const jti = crypto.randomUUID();
  const family = reqContext.family || crypto.randomUUID();

  const accessToken = jwt.sign(
    { id: userId, role: user.role },
    process.env.JWT_SECRET,
    {
      expiresIn: accessExpiry,
      issuer,
      audience
    }
  );

  const refreshTokenSecret = process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET;
  const refreshToken = jwt.sign(
    { id: userId, jti, family, type: 'refresh' },
    refreshTokenSecret,
    {
      expiresIn: refreshExpiry,
      issuer,
      audience
    }
  );

  const refreshMaxAgeMs = rememberMe ? 90 * 24 * 60 * 60 * 1000 : 30 * 24 * 60 * 60 * 1000;
  const expiresAt = new Date(Date.now() + refreshMaxAgeMs);
  const tokenHash = hashToken(refreshToken);

  const sessionData = {
    userId,
    tokenHash,
    family,
    jti,
    isRevoked: false,
    revokedAt: null,
    revokedReason: null,
    replacedByTokenHash: null,
    ip: reqContext.ip || null,
    userAgent: reqContext.userAgent || null,
    expiresAt
  };

  if (isDBConnected()) {
    await prisma.refreshToken.create({ data: sessionData });
  } else {
    memorySessionStore.set(tokenHash, { ...sessionData, id: crypto.randomUUID(), _id: crypto.randomUUID() });
  }

  return {
    accessToken,
    refreshToken,
    tokenHash,
    family,
    expiresAt
  };
};

/**
 * Rotate a refresh token with reuse detection
 */
const rotateRefreshToken = async (rawRefreshToken, reqContext = {}) => {
  if (!rawRefreshToken || typeof rawRefreshToken !== 'string') {
    return { status: 'invalid', message: 'No refresh token provided' };
  }

  const refreshTokenSecret = process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET;
  let decoded;
  try {
    decoded = jwt.verify(refreshTokenSecret ? rawRefreshToken : '', refreshTokenSecret, {
      issuer: process.env.JWT_ISSUER || 'lttms-api',
      audience: process.env.JWT_AUDIENCE || 'lttms-client'
    });
  } catch {
    try {
      decoded = jwt.verify(rawRefreshToken, refreshTokenSecret);
    } catch {
      return { status: 'invalid', message: 'Invalid or expired refresh token' };
    }
  }

  if (decoded.type !== 'refresh') {
    return { status: 'invalid', message: 'Invalid token type' };
  }

  const tokenHash = hashToken(rawRefreshToken);

  let storedToken;
  if (isDBConnected()) {
    storedToken = await prisma.refreshToken.findUnique({ where: { tokenHash } });
  } else {
    storedToken = memorySessionStore.get(tokenHash);
  }

  if (!storedToken) {
    return { status: 'invalid', message: 'Refresh token record not found or revoked' };
  }

  const storedUserId = storedToken.userId || storedToken.user;

  if (storedToken.isRevoked) {
    logger.warn(
      { userId: storedUserId, family: storedToken.family, tokenHash },
      'SECURITY ALERT: Refresh token reuse detected! Invalidating session family.'
    );

    if (isDBConnected()) {
      await prisma.refreshToken.updateMany({
        where: { family: storedToken.family },
        data: { isRevoked: true, revokedAt: new Date(), revokedReason: 'reuse_detected' }
      });
    } else {
      for (const [key, val] of memorySessionStore.entries()) {
        if (val.family === storedToken.family) {
          memorySessionStore.set(key, { ...val, isRevoked: true, revokedAt: new Date(), revokedReason: 'reuse_detected' });
        }
      }
    }

    return {
      status: 'reuse_detected',
      message: 'Compromised refresh token reuse detected. All sessions in this family revoked.'
    };
  }

  if (new Date(storedToken.expiresAt) <= new Date()) {
    return { status: 'expired', message: 'Refresh token has expired' };
  }

  let user;
  if (isDBConnected()) {
    user = await prisma.user.findUnique({ where: { id: storedUserId } });
  } else {
    user = reqContext.mockUser || {
      _id: storedUserId,
      id: storedUserId,
      role: 'tourist',
      isActive: true,
      name: 'Test User',
      email: 'test@laketana.com'
    };
  }

  if (!user) {
    return { status: 'invalid', message: 'User no longer exists' };
  }

  if (user.isActive === false) {
    return { status: 'user_inactive', message: 'Account has been deactivated' };
  }

  const newTokens = await issueTokenPair(user, false, {
    family: storedToken.family,
    ip: reqContext.ip,
    userAgent: reqContext.userAgent
  });

  if (isDBConnected()) {
    await prisma.refreshToken.update({
      where: { id: storedToken.id },
      data: {
        isRevoked: true,
        revokedAt: new Date(),
        revokedReason: 'rotated',
        replacedByTokenHash: newTokens.tokenHash
      }
    });
  } else {
    memorySessionStore.set(tokenHash, {
      ...storedToken,
      isRevoked: true,
      revokedAt: new Date(),
      revokedReason: 'rotated',
      replacedByTokenHash: newTokens.tokenHash
    });
  }

  return {
    status: 'success',
    user,
    tokens: newTokens
  };
};

/**
 * Revoke a single refresh token session
 */
const revokeRefreshToken = async (rawRefreshToken, reason = 'logout') => {
  if (!rawRefreshToken) return;
  const tokenHash = hashToken(rawRefreshToken);
  if (isDBConnected()) {
    await prisma.refreshToken.updateMany({
      where: { tokenHash },
      data: { isRevoked: true, revokedAt: new Date(), revokedReason: reason }
    });
  } else {
    const existing = memorySessionStore.get(tokenHash);
    if (existing) {
      memorySessionStore.set(tokenHash, {
        ...existing,
        isRevoked: true,
        revokedAt: new Date(),
        revokedReason: reason
      });
    }
  }
};

/**
 * Revoke all active sessions for a user
 */
const revokeAllUserTokens = async (userId, reason = 'logout_all') => {
  if (!userId) return;
  const uid = String(userId);
  if (isDBConnected()) {
    await prisma.refreshToken.updateMany({
      where: { userId: uid, isRevoked: false },
      data: { isRevoked: true, revokedAt: new Date(), revokedReason: reason }
    });
  } else {
    for (const [key, val] of memorySessionStore.entries()) {
      const valUid = val.userId || val.user;
      if (valUid && valUid.toString() === uid) {
        memorySessionStore.set(key, {
          ...val,
          isRevoked: true,
          revokedAt: new Date(),
          revokedReason: reason
        });
      }
    }
  }
};

/**
 * Retrieve safe metadata for all active sessions belonging to a user
 */
const getUserActiveSessions = async (userId) => {
  if (!userId) return [];
  const uid = String(userId);
  const now = new Date();

  if (isDBConnected()) {
    const sessions = await prisma.refreshToken.findMany({
      where: {
        userId: uid,
        isRevoked: false,
        expiresAt: { gt: now }
      },
      orderBy: { createdAt: 'desc' }
    });

    return sessions.map((s) => ({
      id: s.id,
      family: s.family,
      ip: s.ip,
      userAgent: s.userAgent,
      createdAt: s.createdAt,
      expiresAt: s.expiresAt,
      lastUsedAt: s.updatedAt || s.createdAt
    }));
  }

  const active = [];
  for (const [key, val] of memorySessionStore.entries()) {
    const valUid = val.userId || val.user;
    if (valUid && valUid.toString() === uid && !val.isRevoked && new Date(val.expiresAt) > now) {
      active.push({
        id: val.id ? val.id.toString() : (val._id ? val._id.toString() : key),
        family: val.family,
        ip: val.ip,
        userAgent: val.userAgent,
        createdAt: val.createdAt || now,
        expiresAt: val.expiresAt,
        lastUsedAt: val.updatedAt || val.createdAt || now
      });
    }
  }
  return active.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
};

/**
 * Revoke a specific session by ID ensuring ownership
 */
const revokeSessionById = async (userId, sessionId) => {
  if (!userId || !sessionId) return false;
  const uid = String(userId);

  if (isDBConnected()) {
    const session = await prisma.refreshToken.findFirst({
      where: { id: String(sessionId), userId: uid }
    });
    if (!session || session.isRevoked) return false;
    await prisma.refreshToken.update({
      where: { id: session.id },
      data: { isRevoked: true, revokedAt: new Date(), revokedReason: 'user_revoked' }
    });
    return true;
  }

  for (const [key, val] of memorySessionStore.entries()) {
    const valUid = val.userId || val.user;
    const sId = val.id ? val.id.toString() : (val._id ? val._id.toString() : key);
    if (sId === sessionId.toString() && valUid && valUid.toString() === uid) {
      if (val.isRevoked) return false;
      memorySessionStore.set(key, {
        ...val,
        isRevoked: true,
        revokedAt: new Date(),
        revokedReason: 'user_revoked'
      });
      return true;
    }
  }
  return false;
};

const getMemorySessionStoreSize = () => memorySessionStore.size;
const clearMemorySessionStore = () => memorySessionStore.clear();

module.exports = {
  hashToken,
  sanitizeUser,
  issueTokenPair,
  rotateRefreshToken,
  revokeRefreshToken,
  revokeAllUserTokens,
  getUserActiveSessions,
  revokeSessionById,
  getMemorySessionStoreSize,
  clearMemorySessionStore
};
