-- Revert Stage 3: Fish Ordering Market Migration
DROP TABLE IF EXISTS "fish_species_blocklist";
DROP TABLE IF EXISTS "fish_order_fill";
DROP TABLE IF EXISTS "fish_order";
DROP TABLE IF EXISTS "fish_request";
DROP TABLE IF EXISTS "fish_listing";
