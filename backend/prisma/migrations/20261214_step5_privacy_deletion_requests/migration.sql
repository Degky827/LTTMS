-- Step 5: Data deletion request queue for Proclamation 1321/2024
CREATE TABLE IF NOT EXISTS "deletion_requests" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "reason" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "reviewer_id" TEXT,
  "review_notes" TEXT,
  "reviewed_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "deletion_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "deletion_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "deletion_requests_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "deletion_requests_status_created_at_idx"
  ON "deletion_requests"("status", "created_at" DESC);

CREATE INDEX IF NOT EXISTS "deletion_requests_user_id_idx"
  ON "deletion_requests"("user_id");
