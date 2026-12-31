ALTER TABLE "inventory_units" ADD COLUMN "held_for" TEXT, ADD COLUMN "old_stock_support" DECIMAL(12,2);

-- Punch 2.0 and Punch, Safari 2.0 and Safari are one model in the dealer's new lists.
UPDATE "price_list" p SET "model" = regexp_replace(p."model", '\s+\d\.\d$', '')
WHERE p."model" ~ '\s+\d\.\d$' AND NOT EXISTS (
  SELECT 1 FROM "price_list" o WHERE o."id" <> p."id" AND regexp_replace(o."model", '\s+\d\.\d$', '') = regexp_replace(p."model", '\s+\d\.\d$', '')
    AND o."fuel" = p."fuel" AND o."variant" = p."variant" AND o."model_year" = p."model_year");
UPDATE "accessories" a SET "model" = regexp_replace(a."model", '\s+\d\.\d$', '')
WHERE a."model" ~ '\s+\d\.\d$' AND NOT EXISTS (
  SELECT 1 FROM "accessories" o WHERE o."id" <> a."id" AND regexp_replace(o."model", '\s+\d\.\d$', '') = regexp_replace(a."model", '\s+\d\.\d$', '') AND o."name" = a."name");
UPDATE "inventory_units" SET "model" = regexp_replace("model", '\s+\d\.\d$', '') WHERE "model" ~ '\s+\d\.\d$';
UPDATE "leads" SET "model" = regexp_replace("model", '\s+\d\.\d$', '') WHERE "model" ~ '\s+\d\.\d$';
UPDATE "test_drives" SET "model" = regexp_replace("model", '\s+\d\.\d$', '') WHERE "model" ~ '\s+\d\.\d$';
UPDATE "quotations" SET "model" = regexp_replace("model", '\s+\d\.\d$', '') WHERE "model" ~ '\s+\d\.\d$';
UPDATE "bookings" SET "model" = regexp_replace("model", '\s+\d\.\d$', '') WHERE "model" ~ '\s+\d\.\d$';
