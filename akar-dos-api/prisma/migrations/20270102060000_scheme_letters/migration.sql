-- Tata's monthly scheme letters, with the file and what was read from it.
CREATE TABLE "scheme_letters" (
    "id" TEXT NOT NULL,
    "kind" "VehicleType" NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "file_name" TEXT NOT NULL,
    "content" BYTEA NOT NULL,
    "read" JSONB NOT NULL,
    "picks" JSONB NOT NULL DEFAULT '{}',
    "uploaded_by_name" TEXT NOT NULL,
    "uploaded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "applied_by_name" TEXT,
    "applied_at" TIMESTAMP(3),

    CONSTRAINT "scheme_letters_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "scheme_letters_kind_status_idx" ON "scheme_letters"("kind", "status");
