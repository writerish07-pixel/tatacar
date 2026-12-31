ALTER TABLE "price_list" ADD COLUMN "sales_cap" DECIMAL(12,2), ADD COLUMN "leader_cap" DECIMAL(12,2), ADD COLUMN "manager_cap" DECIMAL(12,2);
ALTER TABLE "inventory_units" ADD COLUMN "engine_no" TEXT;
ALTER TABLE "leads" ADD COLUMN "details" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "quotations" ADD COLUMN "choices" JSONB, ADD COLUMN "finance" JSONB, ADD COLUMN "limits" JSONB;
ALTER TABLE "bookings" ADD COLUMN "delivery_place" TEXT, ADD COLUMN "instructions" TEXT;
