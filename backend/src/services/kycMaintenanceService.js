const fs = require('fs');
const path = require('path');
const { prisma } = require('../config/database');
const { KYC_UPLOAD_DIR } = require('../utils/fileUploadSecurity');
const { VENDOR_STATUS } = require('../constants/vendorStatuses');
const logger = require('../utils/logger');

const ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;

/**
 * Orphan upload cleanup:
 * - Only deletes files strictly inside storageDir
 * - 24h grace period
 * - Per-run deletion cap
 * - Reports DB rows whose underlying file is missing
 */
async function runOrphanUploadCleanup({
  prismaClient = prisma,
  storageDir = KYC_UPLOAD_DIR,
  now = new Date(),
  maxDelete = Number(process.env.MAX_ORPHAN_DELETE_PER_RUN || 100)
} = {}) {
  const root = path.resolve(storageDir);
  if (!fs.existsSync(root)) {
    return { deletedFiles: 0, missingFiles: [] };
  }

  const docs = await prismaClient.vendorDocument.findMany({
    select: { id: true, fileUrl: true }
  });

  const referencedKeys = new Set(
    docs.map((d) => path.basename(String(d.fileUrl || '').replace(/^kyc:\/\//, ''))).filter(Boolean)
  );

  const diskEntries = await fs.promises.readdir(root, { withFileTypes: true });
  const diskFiles = new Set(diskEntries.filter((e) => e.isFile()).map((e) => e.name));

  // Report DB rows whose file is missing on disk
  const missingFiles = [];
  for (const d of docs) {
    const key = path.basename(String(d.fileUrl || '').replace(/^kyc:\/\//, ''));
    if (key && !diskFiles.has(key)) {
      missingFiles.push({ documentId: d.id, key });
    }
  }

  let deletedFiles = 0;
  const cutoffMs = now.getTime() - ORPHAN_GRACE_MS;

  for (const filename of diskFiles) {
    if (deletedFiles >= maxDelete) break;
    if (referencedKeys.has(filename)) continue;

    const resolved = path.resolve(root, filename);
    if (!resolved.startsWith(root + path.sep)) continue;

    const stat = await fs.promises.stat(resolved);
    if (stat.mtimeMs < cutoffMs) {
      await fs.promises.unlink(resolved);
      deletedFiles++;
    }
  }

  return { deletedFiles, missingFiles };
}

/**
 * Retention job for rejected and abandoned draft applications.
 * Dry-run by default; every actual deletion/anonymization is audited.
 */
async function runRetentionCleanup({
  prismaClient = prisma,
  dryRun = true,
  rejectedDays = Number(process.env.REJECTED_RETENTION_DAYS || 365),
  draftDays = Number(process.env.ABANDONED_DRAFT_DAYS || 90),
  now = new Date()
} = {}) {
  const rejectedCutoff = new Date(now.getTime() - rejectedDays * 24 * 60 * 60 * 1000);
  const draftCutoff = new Date(now.getTime() - draftDays * 24 * 60 * 60 * 1000);

  const candidates = await prismaClient.vendor.findMany({
    where: {
      OR: [
        { verificationStatus: VENDOR_STATUS.REJECTED, updatedAt: { lt: rejectedCutoff } },
        { verificationStatus: VENDOR_STATUS.DRAFT, updatedAt: { lt: draftCutoff } }
      ]
    },
    select: { id: true, userId: true, verificationStatus: true, updatedAt: true }
  });

  if (dryRun) {
    return { dryRun: true, candidateCount: candidates.length, deletedCount: 0 };
  }

  let deletedCount = 0;
  for (const v of candidates) {
    await prismaClient.$transaction(async (tx) => {
      await tx.vendor.delete({ where: { id: v.id } });
      await tx.auditLog.create({
        data: {
          actorId: null,
          action: 'system.kyc.retention_purged',
          targetType: 'Vendor',
          targetId: v.id,
          previousState: { verificationStatus: v.verificationStatus },
          metadata: { actorType: 'system', reason: 'Retention period expired' }
        }
      });
    });
    deletedCount++;
  }

  return { dryRun: false, candidateCount: candidates.length, deletedCount };
}

/**
 * Housekeeping for expired OTPs, used/expired Telegram link codes, and expired/revoked refresh tokens.
 */
async function runAuthHousekeeping({
  prismaClient = prisma,
  now = new Date(),
  notificationRetentionDays = Number(process.env.NOTIFICATION_RETENTION_DAYS || 90)
} = {}) {
  const tokenCutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const notifCutoff = new Date(now.getTime() - notificationRetentionDays * 24 * 60 * 60 * 1000);

  const [otpRes, tokenRes, notifRes] = await Promise.all([
    prismaClient.otpVerification.deleteMany({
      where: {
        OR: [{ expiresAt: { lt: now } }, { consumedAt: { lt: tokenCutoff } }]
      }
    }),
    prismaClient.refreshToken.deleteMany({
      where: {
        OR: [{ expiresAt: { lt: now } }, { isRevoked: true, updatedAt: { lt: tokenCutoff } }]
      }
    }),
    prismaClient.notification.deleteMany({
      where: {
        deliveryStatus: 'sent',
        sentAt: { lt: notifCutoff }
      }
    })
  ]);

  return {
    deletedOtps: otpRes?.count || 0,
    deletedRefreshTokens: tokenRes?.count || 0,
    deletedSentNotifications: notifRes?.count || 0
  };
}

/**
 * Single-instance job runner using transaction-scoped pg_try_advisory_xact_lock
 * (safe with PgBouncer / Neon transaction pooling) + JobRunLog visibility.
 */
async function runScheduledJobWithLock({ prismaClient = prisma, jobName, jobFn }) {
  return prismaClient.$transaction(async (tx) => {
    let lockAcquired = true;
    if (typeof tx.$queryRaw === 'function') {
      const res = await tx.$queryRaw`SELECT pg_try_advisory_xact_lock(hashtext(${jobName})) AS locked`;
      if (Array.isArray(res) && res[0] && res[0].locked === false) {
        lockAcquired = false;
      }
    }

    if (!lockAcquired) {
      return { skipped: true, jobName, reason: 'lock_held_by_another_instance' };
    }

    const runLog = await tx.jobRunLog.create({
      data: { jobName, status: 'running' }
    });

    try {
      const summary = await jobFn(tx);
      await tx.jobRunLog.update({
        where: { id: runLog.id },
        data: { status: 'completed', summary, finishedAt: new Date() }
      });
      return { skipped: false, jobName, status: 'completed', summary };
    } catch (err) {
      logger.error({ jobName, err: err.message }, 'Scheduled job failed');
      await tx.jobRunLog.update({
        where: { id: runLog.id },
        data: { status: 'failed', error: String(err.message).slice(0, 500), finishedAt: new Date() }
      });
      throw err;
    }
  });
}

module.exports = {
  ORPHAN_GRACE_MS,
  runOrphanUploadCleanup,
  runRetentionCleanup,
  runAuthHousekeeping,
  runScheduledJobWithLock
};
