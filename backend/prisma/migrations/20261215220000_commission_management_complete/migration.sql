-- Commission Management Complete Migration
ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "onboarding_zero_commission_until" TIMESTAMP(3);

ALTER TABLE "commission_rules" ALTER COLUMN "rate" SET DEFAULT 0.05;

ALTER TABLE "commission_transactions" ADD COLUMN IF NOT EXISTS "invoice_id" TEXT;
ALTER TABLE "commission_transactions" ADD COLUMN IF NOT EXISTS "collected_amount" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "commission_transactions" ADD COLUMN IF NOT EXISTS "adjusted_amount" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "commission_transactions" ADD COLUMN IF NOT EXISTS "adjustment_reason" TEXT;
ALTER TABLE "commission_transactions" ADD COLUMN IF NOT EXISTS "settlement_status" TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE "commission_transactions" ALTER COLUMN "commission_rate" SET DEFAULT 0.05;

CREATE UNIQUE INDEX IF NOT EXISTS "commission_transactions_booking_key" ON "commission_transactions"("booking");
CREATE INDEX IF NOT EXISTS "commission_transactions_settlement_status_created_at_idx" ON "commission_transactions"("settlement_status", "created_at" DESC);

CREATE TABLE IF NOT EXISTS "commission_settings" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "default_rate" DOUBLE PRECISION NOT NULL DEFAULT 0.05,
  "onboarding_zero_enabled" BOOLEAN NOT NULL DEFAULT false,
  "onboarding_zero_days" INTEGER NOT NULL DEFAULT 30,
  "settlement_mode" TEXT NOT NULL DEFAULT 'monthly_vendor_payment',
  "updated_by" TEXT,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "commission_settings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "commission_invoices" (
  "id" TEXT NOT NULL,
  "invoice_number" TEXT NOT NULL,
  "vendor" TEXT NOT NULL,
  "billing_month" TEXT NOT NULL,
  "total_bookings" INTEGER NOT NULL DEFAULT 0,
  "total_booking_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "total_commission" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "paid_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "outstanding_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "currency" TEXT NOT NULL DEFAULT 'ETB',
  "status" TEXT NOT NULL DEFAULT 'pending',
  "due_date" TIMESTAMP(3) NOT NULL,
  "paid_at" TIMESTAMP(3),
  "notes" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "commission_invoices_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "commission_invoices_invoice_number_key" ON "commission_invoices"("invoice_number");
CREATE UNIQUE INDEX IF NOT EXISTS "commission_invoices_vendor_billing_month_key" ON "commission_invoices"("vendor", "billing_month");
CREATE INDEX IF NOT EXISTS "commission_invoices_status_due_date_idx" ON "commission_invoices"("status", "due_date");

CREATE TABLE IF NOT EXISTS "commission_settlements" (
  "id" TEXT NOT NULL,
  "settlement_reference" TEXT NOT NULL,
  "vendor" TEXT,
  "invoice_id" TEXT,
  "amount" DOUBLE PRECISION NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'ETB',
  "settlement_method" TEXT NOT NULL DEFAULT 'monthly_vendor_payment',
  "settlement_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "status" TEXT NOT NULL DEFAULT 'received',
  "recorded_by" TEXT,
  "notes" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "commission_settlements_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "commission_settlements_settlement_reference_key" ON "commission_settlements"("settlement_reference");
CREATE INDEX IF NOT EXISTS "commission_settlements_settlement_method_settlement_date_idx" ON "commission_settlements"("settlement_method", "settlement_date" DESC);

ALTER TABLE "commission_transactions"
  ADD CONSTRAINT "commission_transactions_invoice_id_fkey"
  FOREIGN KEY ("invoice_id") REFERENCES "commission_invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "commission_invoices"
  ADD CONSTRAINT "commission_invoices_vendor_fkey"
  FOREIGN KEY ("vendor") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "commission_settlements"
  ADD CONSTRAINT "commission_settlements_vendor_fkey"
  FOREIGN KEY ("vendor") REFERENCES "vendors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "commission_settlements"
  ADD CONSTRAINT "commission_settlements_invoice_id_fkey"
  FOREIGN KEY ("invoice_id") REFERENCES "commission_invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;
