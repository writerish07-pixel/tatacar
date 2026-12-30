-- CreateEnum
CREATE TYPE "UnitStatus" AS ENUM ('AVAILABLE', 'ALLOCATED', 'DELIVERED', 'DEMO', 'TRANSIT', 'BLOCKED');

-- CreateEnum
CREATE TYPE "LeadStage" AS ENUM ('NEW', 'CONTACTED', 'TEST_DRIVEN', 'QUOTED', 'BOOKED', 'DELIVERED', 'LOST');

-- CreateEnum
CREATE TYPE "LeadGrade" AS ENUM ('HOT', 'WARM', 'COLD');

-- CreateEnum
CREATE TYPE "TestDriveStatus" AS ENUM ('REQUESTED', 'WAITLISTED', 'SCHEDULED', 'OUT', 'DONE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "QuotationStatus" AS ENUM ('PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "PurchaseMode" AS ENUM ('OWN_FUNDS', 'LOAN');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('ACTIVE', 'DELIVERED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "StepStatus" AS ENUM ('LOCKED', 'READY', 'DONE', 'SKIPPED');

-- CreateEnum
CREATE TYPE "PaymentMode" AS ENUM ('CASH', 'UPI', 'CARD', 'BANK', 'CHEQUE', 'LOAN', 'EXCHANGE');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('RECEIVED', 'VERIFIED', 'REJECTED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "UserRole" ADD VALUE 'INSURANCE_EXEC';
ALTER TYPE "UserRole" ADD VALUE 'RTO_EXEC';
ALTER TYPE "UserRole" ADD VALUE 'CRM_EXEC';

-- CreateTable
CREATE TABLE "price_list" (
    "id" TEXT NOT NULL,
    "vehicle_type" "VehicleType" NOT NULL,
    "model" TEXT NOT NULL,
    "fuel" TEXT NOT NULL,
    "variant" TEXT NOT NULL,
    "model_year" INTEGER NOT NULL,
    "ex_showroom" DECIMAL(12,2) NOT NULL,
    "lines" JSONB NOT NULL DEFAULT '[]',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "price_list_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_units" (
    "id" TEXT NOT NULL,
    "vin" TEXT NOT NULL,
    "vehicle_type" "VehicleType" NOT NULL,
    "model" TEXT NOT NULL,
    "fuel" TEXT NOT NULL,
    "variant" TEXT NOT NULL,
    "colour" TEXT NOT NULL,
    "model_year" INTEGER NOT NULL,
    "stock_date" DATE NOT NULL,
    "location" TEXT,
    "key_number" TEXT,
    "status" "UnitStatus" NOT NULL DEFAULT 'AVAILABLE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inventory_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accessories" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "model" TEXT NOT NULL DEFAULT 'ALL',
    "price" DECIMAL(12,2) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "accessories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leads" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "mobile" TEXT NOT NULL,
    "alt_mobile" TEXT,
    "email" TEXT,
    "address" TEXT,
    "source" TEXT NOT NULL,
    "vehicle_type" "VehicleType" NOT NULL,
    "model" TEXT NOT NULL,
    "fuel" TEXT NOT NULL,
    "variant" TEXT,
    "colour" TEXT,
    "purchase_mode" "PurchaseMode",
    "expected_date" DATE,
    "old_car" TEXT,
    "grade" "LeadGrade" NOT NULL DEFAULT 'WARM',
    "stage" "LeadStage" NOT NULL DEFAULT 'NEW',
    "consent" BOOLEAN NOT NULL DEFAULT false,
    "assigned_to_id" TEXT NOT NULL,
    "created_by_id" TEXT NOT NULL,
    "branch_id" TEXT,
    "first_contact_at" TIMESTAMP(3),
    "next_follow_up_at" TIMESTAMP(3),
    "escalated_at" TIMESTAMP(3),
    "lost_reason" TEXT,
    "lost_to" TEXT,
    "claimed_at" TIMESTAMP(3),
    "claim_note" TEXT,
    "claim_closed_at" TIMESTAMP(3),
    "last_checked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead_activities" (
    "id" TEXT NOT NULL,
    "lead_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "note" TEXT,
    "actor_id" TEXT,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lead_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "test_drives" (
    "id" TEXT NOT NULL,
    "lead_id" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "fuel" TEXT NOT NULL,
    "status" "TestDriveStatus" NOT NULL DEFAULT 'REQUESTED',
    "preferred_at" TIMESTAMP(3),
    "scheduled_at" TIMESTAMP(3),
    "unit_id" TEXT,
    "licence_no" TEXT,
    "km_out" INTEGER,
    "km_in" INTEGER,
    "out_at" TIMESTAMP(3),
    "in_at" TIMESTAMP(3),
    "feedback" TEXT,
    "requested_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "test_drives_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quotations" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "lead_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "model" TEXT NOT NULL,
    "fuel" TEXT NOT NULL,
    "variant" TEXT NOT NULL,
    "colour" TEXT NOT NULL,
    "model_year" INTEGER NOT NULL,
    "ex_showroom" DECIMAL(12,2) NOT NULL,
    "breakdown" JSONB NOT NULL,
    "additional_discount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "accessory_total" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(12,2) NOT NULL,
    "status" "QuotationStatus" NOT NULL,
    "valid_until" DATE NOT NULL,
    "created_by_id" TEXT NOT NULL,
    "created_by_name" TEXT NOT NULL,
    "decided_by_name" TEXT,
    "decision_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quotations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bookings" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "lead_id" TEXT NOT NULL,
    "quotation_id" TEXT NOT NULL,
    "sales_id" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "fuel" TEXT NOT NULL,
    "variant" TEXT NOT NULL,
    "colour" TEXT NOT NULL,
    "model_year" INTEGER NOT NULL,
    "purchase_mode" "PurchaseMode" NOT NULL,
    "status" "BookingStatus" NOT NULL DEFAULT 'ACTIVE',
    "promised_date" DATE,
    "car_total" DECIMAL(12,2) NOT NULL,
    "accessory_total" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "accessories" JSONB NOT NULL DEFAULT '[]',
    "unit_id" TEXT,
    "queued_at" TIMESTAMP(3),
    "allocated_at" TIMESTAMP(3),
    "cancel_reason" TEXT,
    "cancel_asked_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),
    "refund_due" DECIMAL(12,2),
    "refund_ref" TEXT,
    "refunded_at" TIMESTAMP(3),
    "delivered_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_steps" (
    "id" TEXT NOT NULL,
    "booking_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "status" "StepStatus" NOT NULL DEFAULT 'LOCKED',
    "data" JSONB NOT NULL DEFAULT '{}',
    "ready_at" TIMESTAMP(3),
    "escalated_at" TIMESTAMP(3),
    "done_at" TIMESTAMP(3),
    "done_by_name" TEXT,

    CONSTRAINT "booking_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" TEXT NOT NULL,
    "receipt_no" SERIAL NOT NULL,
    "booking_id" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "mode" "PaymentMode" NOT NULL,
    "reference" TEXT,
    "status" "PaymentStatus" NOT NULL DEFAULT 'RECEIVED',
    "received_by_id" TEXT NOT NULL,
    "received_by_name" TEXT NOT NULL,
    "decided_by_name" TEXT,
    "decided_at" TIMESTAMP(3),
    "reject_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "unmatched_receipts" (
    "id" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "mode" "PaymentMode" NOT NULL,
    "reference" TEXT NOT NULL,
    "payer_name" TEXT,
    "mobile" TEXT,
    "received_on" DATE NOT NULL,
    "note" TEXT,
    "resolved_at" TIMESTAMP(3),
    "resolved_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "unmatched_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "price_list_model_fuel_variant_model_year_key" ON "price_list"("model", "fuel", "variant", "model_year");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_units_vin_key" ON "inventory_units"("vin");

-- CreateIndex
CREATE INDEX "inventory_units_status_model_fuel_variant_colour_stock_date_idx" ON "inventory_units"("status", "model", "fuel", "variant", "colour", "stock_date");

-- CreateIndex
CREATE UNIQUE INDEX "accessories_name_model_key" ON "accessories"("name", "model");

-- CreateIndex
CREATE UNIQUE INDEX "leads_number_key" ON "leads"("number");

-- CreateIndex
CREATE INDEX "leads_mobile_idx" ON "leads"("mobile");

-- CreateIndex
CREATE INDEX "leads_assigned_to_id_stage_idx" ON "leads"("assigned_to_id", "stage");

-- CreateIndex
CREATE INDEX "leads_stage_next_follow_up_at_idx" ON "leads"("stage", "next_follow_up_at");

-- CreateIndex
CREATE INDEX "leads_created_at_idx" ON "leads"("created_at");

-- CreateIndex
CREATE INDEX "lead_activities_lead_id_created_at_idx" ON "lead_activities"("lead_id", "created_at");

-- CreateIndex
CREATE INDEX "test_drives_status_scheduled_at_idx" ON "test_drives"("status", "scheduled_at");

-- CreateIndex
CREATE UNIQUE INDEX "quotations_number_key" ON "quotations"("number");

-- CreateIndex
CREATE INDEX "quotations_status_idx" ON "quotations"("status");

-- CreateIndex
CREATE UNIQUE INDEX "quotations_lead_id_version_key" ON "quotations"("lead_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_number_key" ON "bookings"("number");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_unit_id_key" ON "bookings"("unit_id");

-- CreateIndex
CREATE INDEX "bookings_status_queued_at_idx" ON "bookings"("status", "queued_at");

-- CreateIndex
CREATE INDEX "bookings_sales_id_idx" ON "bookings"("sales_id");

-- CreateIndex
CREATE INDEX "booking_steps_status_ready_at_idx" ON "booking_steps"("status", "ready_at");

-- CreateIndex
CREATE UNIQUE INDEX "booking_steps_booking_id_code_key" ON "booking_steps"("booking_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "payments_receipt_no_key" ON "payments"("receipt_no");

-- CreateIndex
CREATE INDEX "payments_status_idx" ON "payments"("status");

-- CreateIndex
CREATE UNIQUE INDEX "unmatched_receipts_reference_key" ON "unmatched_receipts"("reference");

-- CreateIndex
CREATE INDEX "unmatched_receipts_resolved_at_idx" ON "unmatched_receipts"("resolved_at");

-- CreateIndex
CREATE INDEX "tasks_entity_id_type_status_idx" ON "tasks"("entity_id", "type", "status");

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_assigned_to_id_fkey" FOREIGN KEY ("assigned_to_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_activities" ADD CONSTRAINT "lead_activities_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_drives" ADD CONSTRAINT "test_drives_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_drives" ADD CONSTRAINT "test_drives_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "inventory_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_quotation_id_fkey" FOREIGN KEY ("quotation_id") REFERENCES "quotations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_sales_id_fkey" FOREIGN KEY ("sales_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "inventory_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_steps" ADD CONSTRAINT "booking_steps_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The same bank reference can only be receipted once (rejected ones may be re-entered).
CREATE UNIQUE INDEX "payments_reference_live_key" ON "payments" ("mode", lower("reference")) WHERE "reference" IS NOT NULL AND "status" <> 'REJECTED';

-- One open enquiry per mobile number.
CREATE UNIQUE INDEX "leads_open_mobile_key" ON "leads" ("mobile") WHERE "stage" NOT IN ('DELIVERED', 'LOST');

-- One live booking per enquiry.
CREATE UNIQUE INDEX "bookings_live_lead_key" ON "bookings" ("lead_id") WHERE "status" = 'ACTIVE';
