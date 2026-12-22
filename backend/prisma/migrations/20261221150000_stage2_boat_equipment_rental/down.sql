-- Revert Stage 2: Boat & Water Equipment Rental Migration
DROP TABLE IF EXISTS "rental";
DROP TABLE IF EXISTS "rental_item";
DELETE FROM "categories" WHERE "slug" = 'water-rental';
