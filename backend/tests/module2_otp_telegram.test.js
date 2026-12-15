process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-at-least-32-characters-long-key';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-chars-long';
process.env.JWT_BLACKLIST_ENABLED = 'false';
process.env.OTP_PEPPER = 'test-otp-pepper-secret-32-chars!!';
process.env.TELEGRAM_WEBHOOK_SECRET = 'test-tg-webhook-secret-token';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const jwt = require('jsonwebtoken');

const app = require('../src/app');
const { prisma } = require('../src/config/database');
const authService = require('../src/services/authService');
const { sendSms } = require('../src/services/notifications/smsAdapter');
const { createOtp, verifyOtp, hashOtpCode } = require('../src/services/otpService');

// In-memory store for mocked Prisma models
const otpStore = [];
const usersStore = [
  {
    id: 'user-vendor-1',
    name: 'Abebe Boat',
    email: 'abebe@laketana.test',
    phone: '+251911223344',
    role: 'vendor',
    isActive: true,
    isSuspended: false,
    isVerified: true,
    phoneVerified: true,
    lockUntil: null,
    loginAttempts: 0,
    password: 'hashed-old-password'
  },
  {
    id: 'user-vendor-2',
    name: 'Kebede Lodge',
    email: 'kebede@laketana.test',
    phone: '+251922334455',
    role: 'vendor',
    isActive: true,
    isSuspended: false,
    isVerified: true,
    phoneVerified: true,
    lockUntil: null,
    loginAttempts: 0,
    password: 'hashed-old-password-2'
  }
];
const vendorsStore = [
  { id: 'vendor-1', userId: 'user-vendor-1', telegramChatId: null },
  { id: 'vendor-2', userId: 'user-vendor-2', telegramChatId: '999888777' }
];
const refreshTokensRevokedCalls = [];

// Patch Prisma methods for isolated unit/integration tests
prisma.otpVerification = {
  count: async ({ where }) => {
    return otpStore.filter(
      (r) => r.phone === where.phone && r.purpose === where.purpose && r.createdAt >= where.createdAt.gte
    ).length;
  },
  updateMany: async ({ where, data }) => {
    let count = 0;
    for (const r of otpStore) {
      if (r.phone === where.phone && r.purpose === where.purpose && r.consumedAt === null) {
        Object.assign(r, data);
        count++;
      }
    }
    return { count };
  },
  create: async ({ data }) => {
    const rec = { id: `otp-${otpStore.length + 1}`, consumedAt: null, createdAt: new Date(), ...data };
    otpStore.push(rec);
    return rec;
  },
  findFirst: async ({ where }) => {
    const matches = otpStore.filter(
      (r) => r.phone === where.phone && r.purpose === where.purpose && r.consumedAt === null
    );
    return matches[matches.length - 1] || null;
  },
  findMany: async ({ where }) => {
    return otpStore.filter(
      (r) =>
        r.purpose === where.purpose &&
        r.consumedAt === null &&
        r.expiresAt > where.expiresAt.gt
    );
  },
  update: async ({ where, data }) => {
    const rec = otpStore.find((r) => r.id === where.id);
    if (rec) Object.assign(rec, data);
    return rec;
  }
};

prisma.user.findUnique = async ({ where }) => {
  if (where.phone) return usersStore.find((u) => u.phone === where.phone) || null;
  if (where.id) return usersStore.find((u) => u.id === where.id) || null;
  return null;
};

prisma.user.update = async ({ where, data }) => {
  const u = usersStore.find((x) => x.id === where.id);
  if (u) Object.assign(u, data);
  return u;
};

prisma.user.updateMany = async () => ({ count: 1 });

prisma.vendor.findUnique = async ({ where }) => {
  return vendorsStore.find((v) => v.userId === where.userId) || null;
};

prisma.vendor.findFirst = async ({ where }) => {
  return (
    vendorsStore.find(
      (v) => v.telegramChatId === where.telegramChatId && v.userId !== where.userId.not
    ) || null
  );
};

prisma.vendor.update = async ({ where, data }) => {
  const v = vendorsStore.find((x) => x.userId === where.userId);
  if (v) Object.assign(v, data);
  return v;
};

prisma.refreshToken = {
  create: async ({ data }) => ({ id: 'rt-1', ...data }),
  updateMany: async ({ where, data }) => {
    refreshTokensRevokedCalls.push({ where, data });
    return { count: 1 };
  }
};

prisma.auditLog = { create: async () => ({ id: 'audit-1' }) };

test('SMS ADAPTER: forbids mock SMS when NODE_ENV=production without live provider', async () => {
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    await assert.rejects(
      () => sendSms({ to: '+251911223344', message: 'test' }),
      /Mock SMS adapter cannot be used in production/
    );
  } finally {
    process.env.NODE_ENV = prevEnv;
  }
});

test('OTP SERVICE: handles wrong, expired, reused OTP, and 5-attempt lockout', async () => {
  otpStore.length = 0;
  const phone = '+251911223344';

  const { code } = await createOtp({ phone, purpose: 'login' });

  // Wrong OTP
  const wrong = await verifyOtp({ phone, purpose: 'login', code: '000000' });
  assert.equal(wrong.valid, false);
  assert.equal(wrong.reason, 'mismatch');

  // Reused / single-use OTP
  const ok = await verifyOtp({ phone, purpose: 'login', code });
  assert.equal(ok.valid, true);
  const reuse = await verifyOtp({ phone, purpose: 'login', code });
  assert.equal(reuse.valid, false);

  // Expired OTP
  const expired = await createOtp({ phone, purpose: 'login', ttlMs: -1000 });
  const expRes = await verifyOtp({ phone, purpose: 'login', code: expired.code });
  assert.equal(expRes.valid, false);
  assert.equal(expRes.reason, 'expired');

  // Lockout after 5 wrong attempts
  const lockOtp = await createOtp({ phone, purpose: 'login' });
  for (let i = 0; i < 5; i++) {
    await verifyOtp({ phone, purpose: 'login', code: '999999' });
  }
  const lockedAttempt = await verifyOtp({ phone, purpose: 'login', code: lockOtp.code });
  assert.equal(lockedAttempt.valid, false);
});

test('NO ENUMERATION: identical responses for registered and unregistered phones on send, login, reset', async () => {
  otpStore.length = 0;
  const regPhone = '+251911223344';
  const unregPhone = '+251999887766';

  const sendReg = await request(app).post('/api/v1/auth/otp/send').send({ phone: regPhone, purpose: 'login' });
  const sendUnreg = await request(app).post('/api/v1/auth/otp/send').send({ phone: unregPhone, purpose: 'login' });
  assert.equal(sendReg.status, sendUnreg.status);
  assert.deepEqual(sendReg.body, sendUnreg.body);

  const loginReg = await request(app).post('/api/v1/auth/otp/login').send({ phone: regPhone, code: '123456' });
  const loginUnreg = await request(app).post('/api/v1/auth/otp/login').send({ phone: unregPhone, code: '123456' });
  assert.equal(loginReg.status, 401);
  assert.equal(loginReg.status, loginUnreg.status);
  assert.deepEqual(loginReg.body, loginUnreg.body);

  const resetReg = await request(app)
    .post('/api/v1/auth/otp/reset-password')
    .send({ phone: regPhone, code: '123456', newPassword: 'NewStrong@Password123' });
  const resetUnreg = await request(app)
    .post('/api/v1/auth/otp/reset-password')
    .send({ phone: unregPhone, code: '123456', newPassword: 'NewStrong@Password123' });
  assert.equal(resetReg.status, 400);
  assert.equal(resetReg.status, resetUnreg.status);
  assert.deepEqual(resetReg.body, resetUnreg.body);
});

test('PASSWORD RESET: revokes all active refresh tokens after OTP reset', async () => {
  otpStore.length = 0;
  authService.clearMemorySessionStore();
  const phone = '+251911223344';

  const issued = await authService.issueTokenPair(usersStore[0], false, {});
  assert.equal((await authService.getUserActiveSessions('user-vendor-1')).length, 1);

  const { code } = await createOtp({ phone, purpose: 'reset_password' });
  const res = await request(app)
    .post('/api/v1/auth/otp/reset-password')
    .send({ phone, code, newPassword: 'NewStrong@Password123' });

  assert.equal(res.status, 200);
  assert.equal((await authService.getUserActiveSessions('user-vendor-1')).length, 0);
});

test('TELEGRAM LINKING: rejects invalid webhook secret, reused link code, and already-linked chat_id', async () => {
  otpStore.length = 0;
  const vendorToken = jwt.sign({ id: 'user-vendor-1', role: 'vendor' }, process.env.JWT_SECRET, { expiresIn: '15m' });

  // 1. Generate single-use link code
  const linkRes = await request(app)
    .post('/api/v1/auth/telegram/link-code')
    .set('Authorization', `Bearer ${vendorToken}`);
  assert.equal(linkRes.status, 200);
  const code = linkRes.body.data.code;

  // 2. Reject invalid webhook secret
  const badSecret = await request(app)
    .post('/api/v1/auth/telegram/webhook')
    .set('X-Telegram-Bot-Api-Secret-Token', 'wrong-secret')
    .send({ message: { chat: { id: 555444333 }, text: `/start ${code}` } });
  assert.equal(badSecret.status, 401);

  // 3. Reject chat_id already linked to vendor-2
  const conflictRes = await request(app)
    .post('/api/v1/auth/telegram/webhook')
    .set('X-Telegram-Bot-Api-Secret-Token', process.env.TELEGRAM_WEBHOOK_SECRET)
    .send({ message: { chat: { id: 999888777 }, text: `/start ${code}` } });
  assert.equal(conflictRes.status, 409);

  // 4. Valid link succeeds and consumes code
  const okRes = await request(app)
    .post('/api/v1/auth/telegram/webhook')
    .set('X-Telegram-Bot-Api-Secret-Token', process.env.TELEGRAM_WEBHOOK_SECRET)
    .send({ message: { chat: { id: 555444333 }, text: `/start ${code}` } });
  assert.equal(okRes.status, 200);
  assert.equal(vendorsStore[0].telegramChatId, '555444333');

  // 5. Reused link code is rejected
  const reuseRes = await request(app)
    .post('/api/v1/auth/telegram/webhook')
    .set('X-Telegram-Bot-Api-Secret-Token', process.env.TELEGRAM_WEBHOOK_SECRET)
    .send({ message: { chat: { id: 555444333 }, text: `/start ${code}` } });
  assert.equal(reuseRes.status, 400);
});
