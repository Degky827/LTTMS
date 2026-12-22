-- Revert Stage 1: Shared Foundation Migration

-- 5. Revert CommissionTransaction & Payment changes
ALTER TABLE "commission_transactions" DROP CONSTRAINT IF EXISTS "commission_transactions_booking_or_order_chk";
DROP INDEX IF EXISTS "commission_transactions_order_id_key";
ALTER TABLE "commission_transactions" DROP COLUMN IF EXISTS "order_id";
ALTER TABLE "commission_transactions" ALTER COLUMN "booking" SET NOT NULL;

ALTER TABLE "payments" DROP CONSTRAINT IF EXISTS "payments_booking_or_order_chk";
DROP INDEX IF EXISTS "payments_order_id_created_at_idx";
ALTER TABLE "payments" DROP COLUMN IF EXISTS "order_id";
ALTER TABLE "payments" ALTER COLUMN "booking" SET NOT NULL;

-- 4. Drop permit_rules
DROP TABLE IF EXISTS "permit_rules";

-- 3. Drop vendor_permit
DROP TABLE IF EXISTS "vendor_permit";

-- 2. Revert Vendor columns
ALTER TABLE "vendors" DROP CONSTRAINT IF EXISTS "vendors_created_by_user_id_fkey";
DROP INDEX IF EXISTS "vendors_vendor_type_idx";
ALTER TABLE "vendors" DROP COLUMN IF EXISTS "created_by_user_id";
ALTER TABLE "vendors" DROP COLUMN IF EXISTS "vendor_type";

-- 1. Revert User columns
ALTER TABLE "users" DROP COLUMN IF EXISTS "trade_licence_number";
ALTER TABLE "users" DROP COLUMN IF EXISTS "business_name";
ALTER TABLE "users" DROP COLUMN IF EXISTS "customer_type";
