/**
 * BullMQ / Scheduled Job Definitions for Module 3c.
 *
 * Schedules (all guarded by pg_try_advisory_xact_lock + fixed BullMQ repeatable jobId):
 * - outbox-sweeper:       every 1 min   (* * * * *)    — re-enqueues pending/failed outbox rows
 * - licence-expiry-check: daily 01:00   (0 1 * * *)    — Africa/Addis_Ababa warnings (30/14/7d) & auto-suspend
 * - orphan-upload-cleanup:daily 02:00   (0 2 * * *)    — removes >24h unreferenced files inside KYC_UPLOAD_DIR
 * - auth-housekeeping:    daily 03:00   (0 3 * * *)    — purges expired OTPs, Telegram links, refresh tokens, old sent notices
 * - retention-dry-run:    weekly Sun 04:00 (0 4 * * 0) — dry-run retention report (audited when dryRun=false)
 *
 * Restart behaviour: DB is source of truth; on restart the outbox sweeper picks up any pending/failed rows
 * and repeatable jobs resume from their cron schedule without duplicate execution.
 */
const { ensureQueueConfigValid, processOutboxCycle, sweepAndTriggerOutbox } = require('./notifications/outboxDispatcher');
const { runLicenceExpiryCheck } = require('./kycExpiryService');
const { runPermitExpiryCheck } = require('./permitService');
const { runFishExpiryCheck } = require('./fishMarketService');
const {
  runOrphanUploadCleanup,
  runRetentionCleanup,
  runAuthHousekeeping,
  runScheduledJobWithLock
} = require('./kycMaintenanceService');

const JOB_SCHEDULES = Object.freeze([
  { name: 'outbox-sweeper', cron: '* * * * *', jobId: 'lttms-outbox-sweeper' },
  { name: 'licence-expiry-check', cron: '0 1 * * *', tz: 'Africa/Addis_Ababa', jobId: 'lttms-licence-expiry-check' },
  { name: 'permit-expiry-check', cron: '15 1 * * *', tz: 'Africa/Addis_Ababa', jobId: 'lttms-permit-expiry-check' },
  { name: 'fish-expiry-check', cron: '*/15 * * * *', tz: 'Africa/Addis_Ababa', jobId: 'lttms-fish-expiry-check' },
  { name: 'orphan-upload-cleanup', cron: '0 2 * * *', tz: 'Africa/Addis_Ababa', jobId: 'lttms-orphan-upload-cleanup' },
  { name: 'auth-housekeeping', cron: '0 3 * * *', tz: 'Africa/Addis_Ababa', jobId: 'lttms-auth-housekeeping' },
  { name: 'retention-dry-run', cron: '0 4 * * 0', tz: 'Africa/Addis_Ababa', jobId: 'lttms-retention-dry-run' }
]);

async function executeNamedJob(jobName) {
  switch (jobName) {
    case 'outbox-sweeper':
      return sweepAndTriggerOutbox({ triggerFn: () => processOutboxCycle() });
    case 'licence-expiry-check':
      return runScheduledJobWithLock({ jobName, jobFn: () => runLicenceExpiryCheck() });
    case 'permit-expiry-check':
      return runScheduledJobWithLock({ jobName, jobFn: () => runPermitExpiryCheck() });
    case 'fish-expiry-check':
      return runScheduledJobWithLock({ jobName, jobFn: () => runFishExpiryCheck() });
    case 'orphan-upload-cleanup':
      return runScheduledJobWithLock({ jobName, jobFn: () => runOrphanUploadCleanup() });
    case 'auth-housekeeping':
      return runScheduledJobWithLock({ jobName, jobFn: () => runAuthHousekeeping() });
    case 'retention-dry-run':
      return runScheduledJobWithLock({ jobName, jobFn: () => runRetentionCleanup({ dryRun: true }) });
    default:
      throw new Error(`Unknown job: ${jobName}`);
  }
}

/**
 * Startup catch-up helper: runs licence-expiry-check once at startup (under advisory xact lock)
 * so any expirations missed during an outage are caught immediately.
 */
async function runStartupCatchUp({ enabled = process.env.KYC_SCHEDULER_STARTUP_CATCHUP !== 'false' } = {}) {
  if (!enabled) return { skipped: true, reason: 'disabled' };
  const licenceResult = await runScheduledJobWithLock({
    jobName: 'licence-expiry-check',
    jobFn: () => runLicenceExpiryCheck()
  });
  const permitResult = await runScheduledJobWithLock({
    jobName: 'permit-expiry-check',
    jobFn: () => runPermitExpiryCheck()
  });
  return { licenceResult, permitResult };
}

module.exports = {
  JOB_SCHEDULES,
  executeNamedJob,
  ensureQueueConfigValid,
  runStartupCatchUp
};
