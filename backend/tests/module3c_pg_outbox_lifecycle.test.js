/**
 * Real PostgreSQL Tests for Module 3c:
 * 1. Two concurrent outbox dispatchers (SKIP LOCKED) -> zero duplicate sends.
 * 2. Two concurrent scheduled job runs (pg_try_advisory_xact_lock) -> one runs, one skips.
 * 3. EXPIRY_GRACE_DAYS > 0 delays suspension; auto-suspension is idempotent; new doc version resets warnings.
 * 4. Full lifecycle: expiry -> auto-suspended (system actor) -> renewed doc -> under_review -> approved.
 * 5. Retention (dryRun=true vs dryRun=false + AuditLog) & Housekeeping (OTP, Telegram link codes, sent notifications).
 * DEV ONLY — refuses to run when NODE_ENV=production.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

if (process.env.NODE_ENV === 'production') {
  throw new Error('module3c_pg_outbox_lifecycle.test.js must NEVER run in NODE_ENV=production');
}

const test = require('node:test');
const assert = require('node:assert/strict');
const { prisma, connectDB, disconnectDB } = require('../src/config/database');
const { processOutboxCycle } = require('../src/services/notifications/outboxDispatcher');
const { runLicenceExpiryCheck } = require('../src/services/kycExpiryService');
const {
  runRetentionCleanup,
  runAuthHousekeeping,
  runScheduledJobWithLock
} = require('../src/services/kycMaintenanceService');
const { transitionVendorStatus } = require('../src/services/vendorStateMachine');
const { VENDOR_STATUS, OUTBOX_STATUS } = require('../src/constants/vendorStatuses');

test.before(async () => connectDB());

test.after(async () => disconnectDB());

test('PG SKIP LOCKED: two concurrent dispatchers send each outbox row once with zero duplicates', async () => {
  const suffix = Date.now();
  const user = await prisma.user.create({
    data: {
      name: `Outbox User ${suffix}`,
      email: `outbox-${suffix}@laketana.test`,
      phone: `+2519${String(suffix).slice(-8)}`,
      password: 'hashed-password-placeholder',
      role: 'vendor',
      phoneVerified: true
    }
  });

  const n1 = await prisma.notification.create({
    data: {
      recipientId: user.id,
      type: 'vendor_kyc_status',
      title: 'Test 1',
      message: 'Message 1',
      channel: 'sms',
      deliveryStatus: OUTBOX_STATUS.PENDING,
      payload: { en: 'Message 1', am: 'መልዕክት 1' }
    }
  });
  const n2 = await prisma.notification.create({
    data: {
      recipientId: user.id,
      type: 'vendor_kyc_status',
      title: 'Test 2',
      message: 'Message 2',
      channel: 'sms',
      deliveryStatus: OUTBOX_STATUS.PENDING,
      payload: { en: 'Message 2', am: 'መልዕክት 2' }
    }
  });

  const sentMessages = [];
  const smsMock = async ({ to, message }) => {
    sentMessages.push({ to, message });
    return { sent: true };
  };

  try {
    await Promise.all([
      processOutboxCycle({ prismaClient: prisma, limit: 10, smsFn: smsMock }),
      processOutboxCycle({ prismaClient: prisma, limit: 10, smsFn: smsMock })
    ]);

    const ourSent = sentMessages.filter((m) => m.to === user.phone);
    assert.equal(ourSent.length, 2);

    const dbRows = await prisma.notification.findMany({ where: { id: { in: [n1.id, n2.id] } } });
    assert.equal(dbRows.every((r) => r.deliveryStatus === OUTBOX_STATUS.SENT), true);
  } finally {
    await prisma.notification.deleteMany({ where: { recipientId: user.id } });
    await prisma.user.delete({ where: { id: user.id } });
  }
});

test('PG XACT LOCK: two concurrent runs of same job serialize via pg_try_advisory_xact_lock (one skips)', async () => {
  const jobName = `pg-xact-test-${Date.now()}`;
  try {
    const results = await Promise.all([
      runScheduledJobWithLock({
        prismaClient: prisma,
        jobName,
        jobFn: async () => {
          await new Promise((r) => setTimeout(r, 400));
          return { ok: true };
        }
      }),
      runScheduledJobWithLock({
        prismaClient: prisma,
        jobName,
        jobFn: async () => {
          await new Promise((r) => setTimeout(r, 400));
          return { ok: true };
        }
      })
    ]);

    const completed = results.filter((r) => !r.skipped);
    const skipped = results.filter((r) => r.skipped);
    assert.equal(completed.length, 1);
    assert.equal(skipped.length, 1);
  } finally {
    await prisma.jobRunLog.deleteMany({ where: { jobName } });
  }
});

async function createLifecycleFixture(suffix) {
  const vendorUser = await prisma.user.create({
    data: {
      name: `Lifecycle Vendor ${suffix}`,
      email: `life-${suffix}@laketana.test`,
      phone: `+2517${String(suffix).slice(-8)}`,
      password: 'hashed-password-placeholder',
      role: 'vendor',
      phoneVerified: true
    }
  });
  const adminUser = await prisma.user.create({
    data: {
      name: `Lifecycle Admin ${suffix}`,
      email: `life-adm-${suffix}@laketana.test`,
      phone: `+2519${String(suffix + 5).slice(-8)}`,
      password: 'hashed-password-placeholder',
      role: 'admin'
    }
  });
  const vendor = await prisma.vendor.create({
    data: {
      userId: vendorUser.id,
      businessName: `Lifecycle Boat ${suffix}`,
      businessType: 'boat_tour',
      location: 'Bahir Dar',
      verificationStatus: VENDOR_STATUS.APPROVED,
      status: 'approved',
      requiredDocsSnapshot: [{ documentType: 'trade_licence', isRequired: true, requiresExpiry: true }]
    }
  });
  const expiredDoc = await prisma.vendorDocument.create({
    data: {
      vendorId: vendor.id,
      documentType: 'trade_licence',
      version: 1,
      isCurrent: true,
      fileUrl: 'kyc://expired.pdf',
      originalFilename: 'expired.pdf',
      mimeType: 'application/pdf',
      fileSize: 512,
      expiryDateGregorian: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      expiryWarnedThresholds: [30, 14, 7],
      status: 'approved',
      checklist: { valid: true, nameMatches: true, notExpired: true, numberRecorded: true }
    }
  });
  return { vendorUser, adminUser, vendor, expiredDoc };
}

async function cleanupLifecycleFixture({ vendorUser, adminUser, vendor }) {
  await prisma.notification.deleteMany({ where: { recipientId: { in: [vendorUser.id, adminUser.id] } } });
  await prisma.auditLog.deleteMany({ where: { targetId: vendor.id } });
  await prisma.vendorVerificationHistory.deleteMany({ where: { vendorId: vendor.id } });
  await prisma.vendorDocument.deleteMany({ where: { vendorId: vendor.id } });
  await prisma.vendor.deleteMany({ where: { id: vendor.id } });
  await prisma.user.deleteMany({ where: { id: { in: [vendorUser.id, adminUser.id] } } });
}

test('PG EXPIRY GRACE: EXPIRY_GRACE_DAYS > 0 delays auto-suspension', async () => {
  const fixture = await createLifecycleFixture(Date.now() + 2);
  try {
    await runLicenceExpiryCheck({ prismaClient: prisma, graceDays: 5 });
    const stillApproved = await prisma.vendor.findUnique({ where: { id: fixture.vendor.id } });
    assert.equal(stillApproved.verificationStatus, VENDOR_STATUS.APPROVED);
  } finally {
    await cleanupLifecycleFixture(fixture);
  }
});

test('PG AUTO-SUSPENSION IDEMPOTENT: repeated expiry check writes only one system suspension history row', async () => {
  const fixture = await createLifecycleFixture(Date.now() + 3);
  try {
    await runLicenceExpiryCheck({ prismaClient: prisma, graceDays: 0 });
    await runLicenceExpiryCheck({ prismaClient: prisma, graceDays: 0 });
    const afterSuspend = await prisma.vendor.findUnique({ where: { id: fixture.vendor.id } });
    assert.equal(afterSuspend.verificationStatus, VENDOR_STATUS.SUSPENDED);
    const sysHistCount = await prisma.vendorVerificationHistory.count({
      where: { vendorId: fixture.vendor.id, newStatus: VENDOR_STATUS.SUSPENDED, actorType: 'system' }
    });
    assert.equal(sysHistCount, 1);
  } finally {
    await cleanupLifecycleFixture(fixture);
  }
});

test('PG NEW DOC VERSION RESETS WARNINGS: renewed document resets expiryWarnedThresholds to empty', async () => {
  const fixture = await createLifecycleFixture(Date.now() + 4);
  try {
    await prisma.vendorDocument.update({
      where: { id: fixture.expiredDoc.id },
      data: { isCurrent: false, retiredAt: new Date() }
    });
    const renewedDoc = await prisma.vendorDocument.create({
      data: {
        vendorId: fixture.vendor.id,
        documentType: 'trade_licence',
        version: 2,
        isCurrent: true,
        fileUrl: 'kyc://renewed.pdf',
        originalFilename: 'renewed.pdf',
        mimeType: 'application/pdf',
        fileSize: 512,
        expiryDateGregorian: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000),
        status: 'submitted',
        checklist: { valid: true, nameMatches: true, notExpired: true, numberRecorded: true }
      }
    });
    assert.deepEqual(renewedDoc.expiryWarnedThresholds, []);
  } finally {
    await cleanupLifecycleFixture(fixture);
  }
});

test('PG LIFECYCLE: expiry -> auto-suspended (system) -> renewed doc -> under_review -> approved', async () => {
  const fixture = await createLifecycleFixture(Date.now() + 5);
  try {
    await runLicenceExpiryCheck({ prismaClient: prisma, graceDays: 0 });
    const afterSuspend = await prisma.vendor.findUnique({ where: { id: fixture.vendor.id } });
    assert.equal(afterSuspend.verificationStatus, VENDOR_STATUS.SUSPENDED);

    await prisma.vendorDocument.update({
      where: { id: fixture.expiredDoc.id },
      data: { isCurrent: false, retiredAt: new Date() }
    });
    await prisma.vendorDocument.create({
      data: {
        vendorId: fixture.vendor.id,
        documentType: 'trade_licence',
        version: 2,
        isCurrent: true,
        fileUrl: 'kyc://renewed.pdf',
        originalFilename: 'renewed.pdf',
        mimeType: 'application/pdf',
        fileSize: 512,
        expiryDateGregorian: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000),
        status: 'submitted',
        checklist: { valid: true, nameMatches: true, notExpired: true, numberRecorded: true }
      }
    });

    await transitionVendorStatus({
      prismaClient: prisma,
      vendorId: fixture.vendor.id,
      targetStatus: VENDOR_STATUS.UNDER_REVIEW,
      actorId: fixture.vendorUser.id,
      action: 'vendor.renewal.submitted'
    });
    await transitionVendorStatus({
      prismaClient: prisma,
      vendorId: fixture.vendor.id,
      targetStatus: VENDOR_STATUS.APPROVED,
      actorId: fixture.adminUser.id,
      action: 'admin.kyc.approve',
      extraVendorData: { status: 'approved', approvedAt: new Date() }
    });

    const finalVendor = await prisma.vendor.findUnique({ where: { id: fixture.vendor.id } });
    assert.equal(finalVendor.verificationStatus, VENDOR_STATUS.APPROVED);
  } finally {
    await cleanupLifecycleFixture(fixture);
  }
});

test('PG RETENTION DRY RUN: dryRun=true deletes nothing', async () => {
  const suffix = Date.now() + 9;
  const oldDate = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000);
  const user = await prisma.user.create({
    data: {
      name: `Retention Dry ${suffix}`,
      email: `ret-dry-${suffix}@laketana.test`,
      phone: `+2519${String(suffix).slice(-8)}`,
      password: 'hashed-password-placeholder',
      role: 'vendor'
    }
  });
  const vendor = await prisma.vendor.create({
    data: {
      userId: user.id,
      businessName: `Old Rejected Dry ${suffix}`,
      businessType: 'boat_tour',
      location: 'Bahir Dar',
      verificationStatus: VENDOR_STATUS.REJECTED,
      status: 'rejected'
    }
  });
  await prisma.$executeRaw`UPDATE vendors SET updated_at = ${oldDate} WHERE id = ${vendor.id}`;

  try {
    const dry = await runRetentionCleanup({ prismaClient: prisma, dryRun: true, rejectedDays: 365 });
    assert.equal(dry.dryRun, true);
    assert.equal(dry.deletedCount, 0);
    assert.ok(await prisma.vendor.findUnique({ where: { id: vendor.id } }));
  } finally {
    await prisma.vendor.deleteMany({ where: { id: vendor.id } });
    await prisma.user.deleteMany({ where: { id: user.id } });
  }
});

test('PG RETENTION LIVE: dryRun=false deletes expired rejected vendor and writes AuditLog', async () => {
  const suffix = Date.now() + 10;
  const oldDate = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000);
  const user = await prisma.user.create({
    data: {
      name: `Retention Live ${suffix}`,
      email: `ret-live-${suffix}@laketana.test`,
      phone: `+2519${String(suffix).slice(-8)}`,
      password: 'hashed-password-placeholder',
      role: 'vendor'
    }
  });
  const vendor = await prisma.vendor.create({
    data: {
      userId: user.id,
      businessName: `Old Rejected Live ${suffix}`,
      businessType: 'boat_tour',
      location: 'Bahir Dar',
      verificationStatus: VENDOR_STATUS.REJECTED,
      status: 'rejected'
    }
  });
  await prisma.$executeRaw`UPDATE vendors SET updated_at = ${oldDate} WHERE id = ${vendor.id}`;

  try {
    const live = await runRetentionCleanup({ prismaClient: prisma, dryRun: false, rejectedDays: 365 });
    assert.equal(live.deletedCount >= 1, true);
    assert.equal(await prisma.vendor.findUnique({ where: { id: vendor.id } }), null);
    const auditCount = await prisma.auditLog.count({
      where: { targetId: vendor.id, action: 'system.kyc.retention_purged' }
    });
    assert.equal(auditCount, 1);
  } finally {
    await prisma.auditLog.deleteMany({ where: { targetId: vendor.id } });
    await prisma.vendor.deleteMany({ where: { id: vendor.id } });
    await prisma.user.deleteMany({ where: { id: user.id } });
  }
});

test('PG HOUSEKEEPING OTP: purges expired OTP rows', async () => {
  const suffix = Date.now() + 11;
  const otp = await prisma.otpVerification.create({
    data: {
      phone: `+2519${String(suffix).slice(-8)}`,
      codeHash: `otp-hash-${suffix}`,
      purpose: 'login',
      expiresAt: new Date(Date.now() - 1000)
    }
  });
  try {
    await runAuthHousekeeping({ prismaClient: prisma });
    assert.equal(await prisma.otpVerification.findUnique({ where: { id: otp.id } }), null);
  } finally {
    await prisma.otpVerification.deleteMany({ where: { id: otp.id } });
  }
});

test('PG HOUSEKEEPING TELEGRAM: purges expired Telegram link codes', async () => {
  const suffix = Date.now() + 12;
  const tgOtp = await prisma.otpVerification.create({
    data: {
      phone: `tg:test-${suffix}`,
      codeHash: `tg-hash-${suffix}`,
      purpose: 'telegram_link',
      expiresAt: new Date(Date.now() - 1000)
    }
  });
  try {
    await runAuthHousekeeping({ prismaClient: prisma });
    assert.equal(await prisma.otpVerification.findUnique({ where: { id: tgOtp.id } }), null);
  } finally {
    await prisma.otpVerification.deleteMany({ where: { id: tgOtp.id } });
  }
});

test('PG HOUSEKEEPING NOTIFICATIONS: purges sent notifications older than retention window', async () => {
  const suffix = Date.now() + 13;
  const oldDate = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000);
  const user = await prisma.user.create({
    data: {
      name: `Notif Retention ${suffix}`,
      email: `notif-ret-${suffix}@laketana.test`,
      phone: `+2519${String(suffix).slice(-8)}`,
      password: 'hashed-password-placeholder',
      role: 'vendor'
    }
  });
  const oldNotif = await prisma.notification.create({
    data: {
      recipientId: user.id,
      type: 'vendor_kyc_status',
      title: 'Old Sent',
      message: 'Old Sent',
      deliveryStatus: OUTBOX_STATUS.SENT,
      sentAt: oldDate
    }
  });
  try {
    await runAuthHousekeeping({ prismaClient: prisma, notificationRetentionDays: 90 });
    assert.equal(await prisma.notification.findUnique({ where: { id: oldNotif.id } }), null);
  } finally {
    await prisma.notification.deleteMany({ where: { recipientId: user.id } });
    await prisma.user.deleteMany({ where: { id: user.id } });
  }
});
