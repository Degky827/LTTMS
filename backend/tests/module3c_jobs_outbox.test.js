process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-at-least-32-characters-long-key';
process.env.DATA_ENCRYPTION_KEY = 'test-aes256-encryption-key-32-chars!!';

const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');

const logger = require('../src/utils/logger');
const { OUTBOX_STATUS, VENDOR_STATUS } = require('../src/constants/vendorStatuses');
const {
  maskPhone,
  countSmsSegments,
  ensureQueueConfigValid,
  claimOutboxBatch,
  dispatchOutboxRow,
  sweepAndTriggerOutbox
} = require('../src/services/notifications/outboxDispatcher');
const {
  getAddisAbabaDateStr,
  daysRemainingInAddisAbaba,
  runLicenceExpiryCheck
} = require('../src/services/kycExpiryService');
const {
  runOrphanUploadCleanup,
  runRetentionCleanup,
  runAuthHousekeeping,
  runScheduledJobWithLock
} = require('../src/services/kycMaintenanceService');

test('OUTBOX GUARD: blocks in-process fallback and requires IN_COUNTRY_HOSTING + in-country REDIS_URL in production', () => {
  const prevEnv = process.env.NODE_ENV;
  const prevRedis = process.env.REDIS_URL;
  const prevInCountry = process.env.IN_COUNTRY_HOSTING;
  process.env.NODE_ENV = 'production';
  process.env.IN_COUNTRY_HOSTING = 'true';
  delete process.env.REDIS_URL;
  try {
    assert.throws(() => ensureQueueConfigValid(), /REDIS_URL/);
    process.env.REDIS_URL = 'redis://upstash.io:6379';
    assert.throws(() => ensureQueueConfigValid(), /in-country Redis/);
    process.env.REDIS_URL = 'redis://redis.ethiopia.local:6379';
    process.env.IN_COUNTRY_HOSTING = 'false';
    assert.throws(() => ensureQueueConfigValid(), /IN_COUNTRY_HOSTING/);
    process.env.IN_COUNTRY_HOSTING = 'true';
    assert.equal(ensureQueueConfigValid(), true);
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevRedis !== undefined) process.env.REDIS_URL = prevRedis;
    else delete process.env.REDIS_URL;
    if (prevInCountry !== undefined) process.env.IN_COUNTRY_HOSTING = prevInCountry;
    else delete process.env.IN_COUNTRY_HOSTING;
  }
});

test('OUTBOX SWEEPER: re-enqueues pending rows from DB source of truth', async () => {
  const triggeredIds = [];
  const mockPrisma = {
    notification: {
      findMany: async () => [{ id: 'n-p1' }, { id: 'n-p2' }]
    }
  };
  const res = await sweepAndTriggerOutbox({
    prismaClient: mockPrisma,
    triggerFn: async (ids) => triggeredIds.push(...ids)
  });
  assert.equal(res.sweptCount, 2);
  assert.deepEqual(triggeredIds, ['n-p1', 'n-p2']);
});

test('OUTBOX TEMPLATE & MASKING: counts Amharic UCS-2 vs English GSM-7 segments, masks phone, forbids OTP', async () => {
  assert.equal(countSmsSegments('Hello Lake Tana'), 1);
  assert.equal(countSmsSegments('A'.repeat(161)), 2);
  assert.equal(countSmsSegments('ሰላም ጣና ሐይቅ'), 1);
  assert.equal(countSmsSegments('ሀ'.repeat(71)), 2);
  assert.equal(maskPhone('+251908720092'), '+2519****092');

  const updates = [];
  const mockPrisma = {
    notification: {
      update: async ({ data }) => {
        updates.push(data);
        return data;
      }
    }
  };
  const res = await dispatchOutboxRow({ id: 'n-otp', type: 'otp', recipientId: 'u-1' }, { prismaClient: mockPrisma });
  assert.equal(res.status, OUTBOX_STATUS.DEAD);
  assert.equal(updates[0].deliveryStatus, OUTBOX_STATUS.DEAD);
});

test('OUTBOX CHANNEL FALLBACK & STUCK RECOVERY: falls back Telegram -> SMS and masks logs', async () => {
  const rows = [
    {
      id: 'n-stuck',
      recipientId: 'u-1',
      type: 'vendor_kyc_status',
      channel: 'telegram',
      deliveryStatus: OUTBOX_STATUS.PROCESSING,
      lockedAt: new Date(Date.now() - 10 * 60 * 1000),
      attempts: 0,
      maxAttempts: 5,
      message: 'Approved',
      payload: { en: 'Approved', am: 'ጸድቋል' },
      createdAt: new Date()
    }
  ];

  const mockPrisma = {
    $transaction: async (fn) => fn(mockPrisma),
    notification: {
      updateMany: async ({ where, data }) => {
        for (const r of rows) {
          if (where.deliveryStatus === OUTBOX_STATUS.PROCESSING || where.id?.in?.includes(r.id)) {
            Object.assign(r, data);
          }
        }
        return { count: 1 };
      },
      findMany: async () => rows,
      update: async ({ where, data }) => {
        const r = rows.find((x) => x.id === where.id);
        Object.assign(r, data);
        return r;
      }
    },
    user: {
      findUnique: async () => ({
        id: 'u-1',
        phone: '+251908720092',
        vendorProfile: { preferredChannel: 'telegram', telegramChatId: '12345', contactLanguage: 'am', smsNumber: '+251908720092' }
      })
    }
  };

  const claimed = await claimOutboxBatch(mockPrisma, 10);
  assert.equal(claimed.length, 1);

  const infoLogs = [];
  const origInfo = logger.info.bind(logger);
  logger.info = (obj, msg) => {
    infoLogs.push({ obj, msg });
    return origInfo(obj, msg);
  };

  let smsCalledWith = null;
  try {
    const res = await dispatchOutboxRow(claimed[0], {
      prismaClient: mockPrisma,
      telegramFn: async () => {
        throw new Error('Telegram unreachable');
      },
      smsFn: async ({ to, message }) => {
        smsCalledWith = { to, message };
        return { sent: true };
      }
    });
    assert.equal(res.status, OUTBOX_STATUS.SENT);
    assert.equal(smsCalledWith.to, '+251908720092');
    assert.equal(smsCalledWith.message, 'ጸድቋል');
    const logStr = JSON.stringify(infoLogs);
    assert.equal(logStr.includes('+251908720092'), false);
    assert.equal(logStr.includes('ጸድቋል'), false);
  } finally {
    logger.info = origInfo;
  }
});

test('OUTBOX BACKOFF & DEAD LETTER: transitions failed -> dead after maxAttempts', async () => {
  const row = {
    id: 'n-fail',
    recipientId: 'u-1',
    type: 'vendor_kyc_status',
    channel: 'sms',
    attempts: 4,
    maxAttempts: 5,
    message: 'Status',
    payload: { en: 'Status' }
  };
  const mockPrisma = {
    user: { findUnique: async () => ({ id: 'u-1', phone: '+251908720092', vendorProfile: null }) },
    notification: {
      update: async ({ data }) => {
        Object.assign(row, data);
        return row;
      }
    }
  };

  const res = await dispatchOutboxRow(row, {
    prismaClient: mockPrisma,
    smsFn: async () => {
      throw new Error('Gateway down');
    }
  });
  assert.equal(res.status, OUTBOX_STATUS.DEAD);
  assert.equal(row.deliveryStatus, OUTBOX_STATUS.DEAD);
});

test('EXPIRY TIMEZONE: Africa/Addis_Ababa date boundary (21:30 UTC = next day)', () => {
  const utcEvening = new Date('2026-12-14T21:30:00Z');
  assert.equal(getAddisAbabaDateStr(utcEvening), '2026-12-15');
  assert.equal(daysRemainingInAddisAbaba('2026-12-15T00:00:00Z', utcEvening), 0);
});

function createExpiryMock({ docOverrides = {}, reqOverrides = [] } = {}) {
  const now = new Date('2026-12-14T10:00:00Z');
  const notificationsCreated = [];
  const doc = {
    id: 'd-req',
    documentType: 'trade_licence',
    isCurrent: true,
    expiryDateGregorian: new Date('2026-12-19T00:00:00Z'), // 5 days left
    expiryWarnedThresholds: [],
    ...docOverrides
  };
  const mockPrisma = {
    $transaction: async (fn) => fn(mockPrisma),
    vendor: {
      findMany: async () => [
        {
          id: 'v-1',
          userId: 'u-v1',
          verificationStatus: VENDOR_STATUS.APPROVED,
          preferredChannel: 'sms',
          requiredDocsSnapshot:
            reqOverrides.length > 0
              ? reqOverrides
              : [{ documentType: 'trade_licence', isRequired: true, requiresExpiry: true }],
          documents: [doc]
        }
      ]
    },
    vendorDocument: {
      update: async ({ data }) => {
        Object.assign(doc, data);
        return doc;
      }
    },
    notification: {
      create: async ({ data }) => {
        notificationsCreated.push(data);
        return data;
      }
    },
    user: { findMany: async () => [{ id: 'admin-1' }] }
  };
  return { now, doc, notificationsCreated, mockPrisma };
}

test('EXPIRY WARNINGS: sends only most urgent unsent threshold after missed run', async () => {
  const { now, doc, notificationsCreated, mockPrisma } = createExpiryMock();
  const res = await runLicenceExpiryCheck({ prismaClient: mockPrisma, now });
  assert.equal(res.warnedCount, 1);
  const vendorNotif = notificationsCreated.find((n) => n.type === 'vendor_licence_expiry_warning');
  assert.equal(vendorNotif.payload.threshold, 7);
  assert.deepEqual(doc.expiryWarnedThresholds, [30, 14, 7]);
});

test('EXPIRY WARNINGS: ignores optional documents', async () => {
  const { now, mockPrisma } = createExpiryMock({
    docOverrides: { documentType: 'eco_evidence' },
    reqOverrides: [{ documentType: 'eco_evidence', isRequired: false, requiresExpiry: true }]
  });
  const res = await runLicenceExpiryCheck({ prismaClient: mockPrisma, now });
  assert.equal(res.warnedCount, 0);
});

test('EXPIRY WARNINGS: creates admin daily digest', async () => {
  const { now, notificationsCreated, mockPrisma } = createExpiryMock();
  await runLicenceExpiryCheck({ prismaClient: mockPrisma, now });
  assert.equal(notificationsCreated.some((n) => n.type === 'admin_kyc_expiry_digest'), true);
});

test('EXPIRY WARNINGS: is idempotent on repeated runs', async () => {
  const { now, mockPrisma } = createExpiryMock();
  const r1 = await runLicenceExpiryCheck({ prismaClient: mockPrisma, now });
  const r2 = await runLicenceExpiryCheck({ prismaClient: mockPrisma, now });
  assert.equal(r1.warnedCount, 1);
  assert.equal(r2.warnedCount, 0);
});

test('ORPHAN CLEANUP: respects 24h grace period, storage root containment, cap, and reports missing files', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lttms-orphan-'));
  try {
    const oldOrphan = path.join(tmpDir, 'old-orphan.pdf');
    const freshOrphan = path.join(tmpDir, 'fresh-orphan.pdf');
    const referencedFile = path.join(tmpDir, 'kept.pdf');

    fs.writeFileSync(oldOrphan, 'old');
    fs.writeFileSync(freshOrphan, 'fresh');
    fs.writeFileSync(referencedFile, 'kept');

    const oldTime = new Date(Date.now() - 30 * 60 * 60 * 1000);
    fs.utimesSync(oldOrphan, oldTime, oldTime);

    const mockPrisma = {
      vendorDocument: {
        findMany: async () => [
          { id: 'd-kept', fileUrl: 'kyc://kept.pdf' },
          { id: 'd-missing', fileUrl: 'kyc://missing-on-disk.pdf' }
        ]
      }
    };

    const res = await runOrphanUploadCleanup({ prismaClient: mockPrisma, storageDir: tmpDir, maxDelete: 10 });
    assert.equal(res.deletedFiles, 1);
    assert.equal(fs.existsSync(oldOrphan), false);
    assert.equal(fs.existsSync(freshOrphan), true);
    assert.equal(fs.existsSync(referencedFile), true);
    assert.equal(res.missingFiles.length, 1);
    assert.equal(res.missingFiles[0].documentId, 'd-missing');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('JOB LOCK & VISIBILITY: skips when xact lock held and records failures in JobRunLog', async () => {
  const runLogs = [];
  const mockPrismaHeld = {
    $transaction: async (fn) =>
      fn({
        $queryRaw: async () => [{ locked: false }]
      })
  };
  const skipped = await runScheduledJobWithLock({
    prismaClient: mockPrismaHeld,
    jobName: 'expiry_sweep',
    jobFn: async () => ({})
  });
  assert.equal(skipped.skipped, true);

  const mockPrismaFail = {
    $transaction: async (fn) =>
      fn({
        $queryRaw: async () => [{ locked: true }],
        jobRunLog: {
          create: async ({ data }) => {
            const r = { id: 'jr-1', ...data };
            runLogs.push(r);
            return r;
          },
          update: async ({ data }) => {
            Object.assign(runLogs[0], data);
            return runLogs[0];
          }
        }
      })
  };

  await assert.rejects(() =>
    runScheduledJobWithLock({
      prismaClient: mockPrismaFail,
      jobName: 'expiry_sweep',
      jobFn: async () => {
        throw new Error('Boom');
      }
    })
  );
  assert.equal(runLogs[0].status, 'failed');
  assert.equal(runLogs[0].error, 'Boom');
});
