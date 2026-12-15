-- Module 3c: Outbox retry/locking fields, expiry threshold tracking, system actor support, and JobRunLog
ALTER TABLE "vendor_documents"
  ADD COLUMN IF NOT EXISTS "expiry_warned_thresholds" JSONB NOT NULL DEFAULT '[]';

ALTER TABLE "vendor_verification_history"
  ALTER COLUMN "actor" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "actor_type" TEXT NOT NULL DEFAULT 'user';

ALTER TABLE "vendor_verification_history"
  DROP CONSTRAINT IF EXISTS "vendor_verification_history_actor_fkey";

ALTER TABLE "vendor_verification_history"
  ADD CONSTRAINT "vendor_verification_history_actor_fkey"
  FOREIGN KEY ("actor") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "notifications"
  ADD COLUMN IF NOT EXISTS "attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "max_attempts" INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS "next_retry_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "locked_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "last_error" TEXT,
  ADD COLUMN IF NOT EXISTS "sent_at" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "notifications_delivery_status_next_retry_at_idx"
  ON "notifications"("delivery_status", "next_retry_at");

CREATE TABLE IF NOT EXISTS "job_run_logs" (
  "id" TEXT NOT NULL,
  "job_name" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'running',
  "summary" JSONB NOT NULL DEFAULT '{}',
  "error" TEXT,
  "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finished_at" TIMESTAMP(3),
  CONSTRAINT "job_run_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "job_run_logs_job_name_started_at_idx"
  ON "job_run_logs"("job_name", "started_at" DESC);
