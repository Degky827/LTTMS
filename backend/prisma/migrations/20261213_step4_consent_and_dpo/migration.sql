-- Step 4: Consent table for Proclamation 1321/2024 compliance
CREATE TABLE IF NOT EXISTS "consents" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "granted" BOOLEAN NOT NULL DEFAULT true,
  "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "notice_version" TEXT NOT NULL DEFAULT '2026-12-v1',

  CONSTRAINT "consents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "consents_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "consents_user_id_purpose_timestamp_idx"
  ON "consents"("user_id", "purpose", "timestamp" DESC);
