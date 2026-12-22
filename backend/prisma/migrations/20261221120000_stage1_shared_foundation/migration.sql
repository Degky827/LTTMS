-- Stage 1: Shared Foundation (Roles, Customer Types, Permits, Permit Rules, Orders Payment/Commission)

-- 1. User customer_type & business buyer fields
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "customer_type" TEXT NOT NULL DEFAULT 'individual';
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "business_name" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "trade_licence_number" TEXT;

-- 2. Vendor vendor_type & assisted registration (created_by_user_id)
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "vendor_type" TEXT NOT NULL DEFAULT 'general';
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "created_by_user_id" TEXT;

CREATE INDEX IF NOT EXISTS "vendors_vendor_type_idx" ON "vendors"("vendor_type");

ALTER TABLE "vendors"
  DROP CONSTRAINT IF EXISTS "vendors_created_by_user_id_fkey";
ALTER TABLE "vendors"
  ADD CONSTRAINT "vendors_created_by_user_id_fkey"
  FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 3. VendorPermit table (vendor_permit)
CREATE TABLE IF NOT EXISTS "vendor_permit" (
  "permit_id" TEXT NOT NULL,
  "vendor_id" TEXT NOT NULL,
  "permit_type" TEXT NOT NULL,
  "permit_number" TEXT,
  "issuer" TEXT,
  "file_ref" TEXT,
  "expires_at" TIMESTAMP(3),
  "status" TEXT NOT NULL DEFAULT 'pending',
  "verified_by" TEXT,
  "verified_at" TIMESTAMP(3),
  "reject_reason" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "vendor_permit_pkey" PRIMARY KEY ("permit_id"),
  CONSTRAINT "vendor_permit_type_chk" CHECK ("permit_type" IN (
    'fishing_permit',
    'trade_licence',
    'vessel_registration',
    'rental_permit',
    'cooperative_membership',
    'skipper_certificate'
  )),
  CONSTRAINT "vendor_permit_status_chk" CHECK ("status" IN (
    'pending',
    'approved',
    'rejected',
    'expired'
  ))
);

CREATE INDEX IF NOT EXISTS "vendor_permit_vendor_id_permit_type_status_idx"
  ON "vendor_permit"("vendor_id", "permit_type", "status");
CREATE INDEX IF NOT EXISTS "vendor_permit_status_expires_at_idx"
  ON "vendor_permit"("status", "expires_at");

ALTER TABLE "vendor_permit"
  DROP CONSTRAINT IF EXISTS "vendor_permit_vendor_id_fkey";
ALTER TABLE "vendor_permit"
  ADD CONSTRAINT "vendor_permit_vendor_id_fkey"
  FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "vendor_permit"
  DROP CONSTRAINT IF EXISTS "vendor_permit_verified_by_fkey";
ALTER TABLE "vendor_permit"
  ADD CONSTRAINT "vendor_permit_verified_by_fkey"
  FOREIGN KEY ("verified_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 4. PermitRule config table (permit_rules)
CREATE TABLE IF NOT EXISTS "permit_rules" (
  "id" TEXT NOT NULL,
  "vendor_type" TEXT NOT NULL,
  "rule_key" TEXT NOT NULL,
  "required_permit_types" JSONB NOT NULL DEFAULT '[]',
  "match_mode" TEXT NOT NULL DEFAULT 'all',
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "description" TEXT,
  "updated_by" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "permit_rules_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "permit_rules_vendor_type_rule_key_key"
  ON "permit_rules"("vendor_type", "rule_key");
CREATE INDEX IF NOT EXISTS "permit_rules_vendor_type_enabled_idx"
  ON "permit_rules"("vendor_type", "enabled");

ALTER TABLE "permit_rules"
  DROP CONSTRAINT IF EXISTS "permit_rules_updated_by_fkey";
ALTER TABLE "permit_rules"
  ADD CONSTRAINT "permit_rules_updated_by_fkey"
  FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Default permit rules:
-- shore_fisher and boat_fisher need fishing_permit OR cooperative_membership
-- rental_owner needs vessel_registration AND (if enabled) rental_permit
INSERT INTO "permit_rules" ("id", "vendor_type", "rule_key", "required_permit_types", "match_mode", "enabled", "description")
VALUES
  ('rule_shore_fisher_primary', 'shore_fisher', 'fishing_primary', '["fishing_permit","cooperative_membership"]', 'any', true, 'Shore fishers require a fishing permit or cooperative membership'),
  ('rule_boat_fisher_primary', 'boat_fisher', 'fishing_primary', '["fishing_permit","cooperative_membership"]', 'any', true, 'Boat fishers require a fishing permit or cooperative membership'),
  ('rule_rental_owner_vessel', 'rental_owner', 'rental_vessel_registration', '["vessel_registration"]', 'all', true, 'Rental owners require vessel registration'),
  ('rule_rental_owner_permit', 'rental_owner', 'rental_permit_directive_1162', '["rental_permit"]', 'all', false, 'Inland Water Transport Directive 1162/2026 written rental permit (toggleable)')
ON CONFLICT ("vendor_type", "rule_key") DO NOTHING;

-- 5. Payments and CommissionTransaction: nullable booking_id, add order_id, CHECK constraint (exactly one set)
ALTER TABLE "payments" ALTER COLUMN "booking" DROP NOT NULL;
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "order_id" TEXT;
CREATE INDEX IF NOT EXISTS "payments_order_id_created_at_idx" ON "payments"("order_id", "created_at" DESC);

ALTER TABLE "payments" DROP CONSTRAINT IF EXISTS "payments_booking_or_order_chk";
ALTER TABLE "payments"
  ADD CONSTRAINT "payments_booking_or_order_chk"
  CHECK ((("booking" IS NOT NULL)::int + ("order_id" IS NOT NULL)::int) = 1);

ALTER TABLE "commission_transactions" ALTER COLUMN "booking" DROP NOT NULL;
ALTER TABLE "commission_transactions" ADD COLUMN IF NOT EXISTS "order_id" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "commission_transactions_order_id_key" ON "commission_transactions"("order_id");

ALTER TABLE "commission_transactions" DROP CONSTRAINT IF EXISTS "commission_transactions_booking_or_order_chk";
ALTER TABLE "commission_transactions"
  ADD CONSTRAINT "commission_transactions_booking_or_order_chk"
  CHECK ((("booking" IS NOT NULL)::int + ("order_id" IS NOT NULL)::int) = 1);
