-- Stage 3: Fish Ordering Market (fish_listing, fish_request, fish_order, fish_order_fill, fish_species_blocklist)

-- 1. fish_listing
CREATE TABLE IF NOT EXISTS "fish_listing" (
  "listing_id" TEXT NOT NULL,
  "vendor_id" TEXT NOT NULL,
  "species" TEXT NOT NULL,
  "form" TEXT NOT NULL DEFAULT 'fresh',
  "available_kg" DOUBLE PRECISION NOT NULL,
  "price_per_kg_birr" DOUBLE PRECISION NOT NULL,
  "catch_date" TIMESTAMP(3) NOT NULL,
  "landing_place" TEXT NOT NULL,
  "pickup_from" TIMESTAMP(3) NOT NULL,
  "pickup_until" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "created_by_user_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fish_listing_pkey" PRIMARY KEY ("listing_id"),
  CONSTRAINT "fish_listing_available_kg_chk" CHECK ("available_kg" >= 0),
  CONSTRAINT "fish_listing_form_chk" CHECK ("form" IN ('fresh', 'dried')),
  CONSTRAINT "fish_listing_status_chk" CHECK ("status" IN ('active', 'sold_out', 'expired', 'suspended', 'archived'))
);

CREATE INDEX IF NOT EXISTS "fish_listing_vendor_id_status_idx" ON "fish_listing"("vendor_id", "status");
CREATE INDEX IF NOT EXISTS "fish_listing_species_form_status_idx" ON "fish_listing"("species", "form", "status");
CREATE INDEX IF NOT EXISTS "fish_listing_pickup_until_status_idx" ON "fish_listing"("pickup_until", "status");

ALTER TABLE "fish_listing" DROP CONSTRAINT IF EXISTS "fish_listing_vendor_id_fkey";
ALTER TABLE "fish_listing"
  ADD CONSTRAINT "fish_listing_vendor_id_fkey"
  FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "fish_listing" DROP CONSTRAINT IF EXISTS "fish_listing_created_by_user_id_fkey";
ALTER TABLE "fish_listing"
  ADD CONSTRAINT "fish_listing_created_by_user_id_fkey"
  FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 2. fish_request
CREATE TABLE IF NOT EXISTS "fish_request" (
  "request_id" TEXT NOT NULL,
  "buyer_id" TEXT NOT NULL,
  "species" TEXT NOT NULL,
  "quantity_kg" DOUBLE PRECISION NOT NULL,
  "filled_kg" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "max_price_per_kg" DOUBLE PRECISION NOT NULL,
  "needed_by" TIMESTAMP(3) NOT NULL,
  "delivery_place" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fish_request_pkey" PRIMARY KEY ("request_id"),
  CONSTRAINT "fish_request_status_chk" CHECK ("status" IN ('open', 'partially_filled', 'filled', 'cancelled', 'expired'))
);

CREATE INDEX IF NOT EXISTS "fish_request_status_species_needed_by_idx" ON "fish_request"("status", "species", "needed_by");
CREATE INDEX IF NOT EXISTS "fish_request_buyer_id_created_at_idx" ON "fish_request"("buyer_id", "created_at" DESC);

ALTER TABLE "fish_request" DROP CONSTRAINT IF EXISTS "fish_request_buyer_id_fkey";
ALTER TABLE "fish_request"
  ADD CONSTRAINT "fish_request_buyer_id_fkey"
  FOREIGN KEY ("buyer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 3. fish_order
CREATE TABLE IF NOT EXISTS "fish_order" (
  "order_id" TEXT NOT NULL,
  "buyer_id" TEXT NOT NULL,
  "listing_id" TEXT,
  "request_id" TEXT,
  "vendor_id" TEXT NOT NULL,
  "quantity_kg" DOUBLE PRECISION NOT NULL,
  "unit_price_birr" DOUBLE PRECISION NOT NULL,
  "total_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "final_weight_kg" DOUBLE PRECISION,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "pickup_time" TIMESTAMP(3),
  "pickup_place" TEXT,
  "payment_method" TEXT NOT NULL DEFAULT 'pay_on_pickup',
  "payment_status" TEXT NOT NULL DEFAULT 'unpaid',
  "buyer_confirmed_at" TIMESTAMP(3),
  "seller_rating" INTEGER,
  "seller_review" TEXT,
  "expires_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fish_order_pkey" PRIMARY KEY ("order_id"),
  CONSTRAINT "fish_order_status_chk" CHECK ("status" IN (
    'pending', 'accepted', 'declined', 'ready', 'handed_over', 'completed', 'cancelled', 'expired'
  ))
);

CREATE INDEX IF NOT EXISTS "fish_order_buyer_id_created_at_idx" ON "fish_order"("buyer_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "fish_order_vendor_id_status_created_at_idx" ON "fish_order"("vendor_id", "status", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "fish_order_status_expires_at_idx" ON "fish_order"("status", "expires_at");

ALTER TABLE "fish_order" DROP CONSTRAINT IF EXISTS "fish_order_buyer_id_fkey";
ALTER TABLE "fish_order"
  ADD CONSTRAINT "fish_order_buyer_id_fkey"
  FOREIGN KEY ("buyer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "fish_order" DROP CONSTRAINT IF EXISTS "fish_order_listing_id_fkey";
ALTER TABLE "fish_order"
  ADD CONSTRAINT "fish_order_listing_id_fkey"
  FOREIGN KEY ("listing_id") REFERENCES "fish_listing"("listing_id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "fish_order" DROP CONSTRAINT IF EXISTS "fish_order_request_id_fkey";
ALTER TABLE "fish_order"
  ADD CONSTRAINT "fish_order_request_id_fkey"
  FOREIGN KEY ("request_id") REFERENCES "fish_request"("request_id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "fish_order" DROP CONSTRAINT IF EXISTS "fish_order_vendor_id_fkey";
ALTER TABLE "fish_order"
  ADD CONSTRAINT "fish_order_vendor_id_fkey"
  FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 4. fish_order_fill
CREATE TABLE IF NOT EXISTS "fish_order_fill" (
  "fill_id" TEXT NOT NULL,
  "request_id" TEXT NOT NULL,
  "order_id" TEXT NOT NULL,
  "vendor_id" TEXT NOT NULL,
  "quantity_kg" DOUBLE PRECISION NOT NULL,
  "unit_price_birr" DOUBLE PRECISION NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fish_order_fill_pkey" PRIMARY KEY ("fill_id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "fish_order_fill_order_id_key" ON "fish_order_fill"("order_id");
CREATE INDEX IF NOT EXISTS "fish_order_fill_request_id_idx" ON "fish_order_fill"("request_id");
CREATE INDEX IF NOT EXISTS "fish_order_fill_vendor_id_idx" ON "fish_order_fill"("vendor_id");

ALTER TABLE "fish_order_fill" DROP CONSTRAINT IF EXISTS "fish_order_fill_request_id_fkey";
ALTER TABLE "fish_order_fill"
  ADD CONSTRAINT "fish_order_fill_request_id_fkey"
  FOREIGN KEY ("request_id") REFERENCES "fish_request"("request_id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "fish_order_fill" DROP CONSTRAINT IF EXISTS "fish_order_fill_order_id_fkey";
ALTER TABLE "fish_order_fill"
  ADD CONSTRAINT "fish_order_fill_order_id_fkey"
  FOREIGN KEY ("order_id") REFERENCES "fish_order"("order_id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "fish_order_fill" DROP CONSTRAINT IF EXISTS "fish_order_fill_vendor_id_fkey";
ALTER TABLE "fish_order_fill"
  ADD CONSTRAINT "fish_order_fill_vendor_id_fkey"
  FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 5. fish_species_blocklist
CREATE TABLE IF NOT EXISTS "fish_species_blocklist" (
  "id" TEXT NOT NULL,
  "species" TEXT NOT NULL,
  "reason" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_by" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fish_species_blocklist_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "fish_species_blocklist_species_key" ON "fish_species_blocklist"("species");

ALTER TABLE "fish_species_blocklist" DROP CONSTRAINT IF EXISTS "fish_species_blocklist_created_by_fkey";
ALTER TABLE "fish_species_blocklist"
  ADD CONSTRAINT "fish_species_blocklist_created_by_fkey"
  FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
