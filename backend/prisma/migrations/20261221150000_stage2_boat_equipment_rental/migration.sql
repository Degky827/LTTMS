-- Stage 2: Boat & Water Equipment Rental (rental_item, rental, Water Rental category)

-- 1. Seed "Water Rental" category
INSERT INTO "categories" ("id", "name", "name_am", "slug", "description", "icon", "is_active", "display_order", "updated_at")
VALUES (
  'cat_water_rental',
  'Water Rental',
  'የውሃ ኪራይ',
  'water-rental',
  'Tankwa papyrus boats, motor boats, kayaks, life jackets, and fishing gear rentals on Lake Tana',
  'anchor',
  true,
  6,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("slug") DO NOTHING;

-- 2. Create rental_item table
CREATE TABLE IF NOT EXISTS "rental_item" (
  "item_id" TEXT NOT NULL,
  "vendor_id" TEXT NOT NULL,
  "service_id" TEXT NOT NULL,
  "item_type" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "capacity_persons" INTEGER NOT NULL DEFAULT 1,
  "motorised" BOOLEAN NOT NULL DEFAULT false,
  "price_per_hour_birr" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "price_per_day_birr" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "deposit_birr" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "condition" TEXT NOT NULL DEFAULT 'good',
  "vessel_registration_no" TEXT,
  "requires_operator" BOOLEAN NOT NULL DEFAULT false,
  "life_jackets_available" INTEGER NOT NULL DEFAULT 0,
  "photos" JSONB NOT NULL DEFAULT '[]',
  "status" TEXT NOT NULL DEFAULT 'draft',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "rental_item_pkey" PRIMARY KEY ("item_id"),
  CONSTRAINT "rental_item_type_chk" CHECK ("item_type" IN (
    'tankwa', 'motor_boat', 'kayak', 'life_jacket', 'fishing_gear'
  )),
  CONSTRAINT "rental_item_status_chk" CHECK ("status" IN (
    'draft', 'pending_approval', 'active', 'suspended', 'archived'
  ))
);

CREATE INDEX IF NOT EXISTS "rental_item_vendor_id_status_idx" ON "rental_item"("vendor_id", "status");
CREATE INDEX IF NOT EXISTS "rental_item_item_type_status_motorised_idx" ON "rental_item"("item_type", "status", "motorised");
CREATE INDEX IF NOT EXISTS "rental_item_service_id_idx" ON "rental_item"("service_id");

ALTER TABLE "rental_item"
  DROP CONSTRAINT IF EXISTS "rental_item_vendor_id_fkey";
ALTER TABLE "rental_item"
  ADD CONSTRAINT "rental_item_vendor_id_fkey"
  FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "rental_item"
  DROP CONSTRAINT IF EXISTS "rental_item_service_id_fkey";
ALTER TABLE "rental_item"
  ADD CONSTRAINT "rental_item_service_id_fkey"
  FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 3. Create rental table
CREATE TABLE IF NOT EXISTS "rental" (
  "rental_id" TEXT NOT NULL,
  "booking_id" TEXT NOT NULL,
  "item_id" TEXT NOT NULL,
  "start_time" TIMESTAMP(3) NOT NULL,
  "due_time" TIMESTAMP(3) NOT NULL,
  "handed_over_at" TIMESTAMP(3),
  "returned_at" TIMESTAMP(3),
  "condition_out" TEXT,
  "condition_in" TEXT,
  "life_jackets_given" INTEGER NOT NULL DEFAULT 0,
  "damage_note" TEXT,
  "deposit_status" TEXT NOT NULL DEFAULT 'pending',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "rental_pkey" PRIMARY KEY ("rental_id"),
  CONSTRAINT "rental_deposit_status_chk" CHECK ("deposit_status" IN (
    'pending', 'held_by_vendor', 'returned', 'deducted'
  ))
);

CREATE UNIQUE INDEX IF NOT EXISTS "rental_booking_id_key" ON "rental"("booking_id");
CREATE INDEX IF NOT EXISTS "rental_item_id_start_time_due_time_idx" ON "rental"("item_id", "start_time", "due_time");
CREATE INDEX IF NOT EXISTS "rental_deposit_status_idx" ON "rental"("deposit_status");

ALTER TABLE "rental"
  DROP CONSTRAINT IF EXISTS "rental_booking_id_fkey";
ALTER TABLE "rental"
  ADD CONSTRAINT "rental_booking_id_fkey"
  FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "rental"
  DROP CONSTRAINT IF EXISTS "rental_item_id_fkey";
ALTER TABLE "rental"
  ADD CONSTRAINT "rental_item_id_fkey"
  FOREIGN KEY ("item_id") REFERENCES "rental_item"("item_id") ON DELETE CASCADE ON UPDATE CASCADE;
