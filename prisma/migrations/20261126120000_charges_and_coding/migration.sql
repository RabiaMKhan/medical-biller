-- CreateEnum
CREATE TYPE "ChargeSource" AS ENUM ('INTERFACE', 'MANUAL');

-- AlterTable
ALTER TABLE "encounter" ADD COLUMN     "codedAt" TIMESTAMP(3),
ADD COLUMN     "codedById" TEXT;

-- CreateTable
CREATE TABLE "charge" (
    "id" TEXT NOT NULL,
    "encounterId" TEXT NOT NULL,
    "chargeMasterItemId" TEXT NOT NULL,
    "serviceDate" DATE NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPriceCents" INTEGER NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "revenueCode" CHAR(4) NOT NULL,
    "procedureCode" TEXT,
    "modifiers" TEXT[],
    "source" "ChargeSource" NOT NULL,
    "reversesChargeId" TEXT,
    "postedById" TEXT,
    "postedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "charge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "encounter_diagnosis" (
    "id" TEXT NOT NULL,
    "encounterId" TEXT NOT NULL,
    "diagnosisCodeId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "addedById" TEXT,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "encounter_diagnosis_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "charge_reversesChargeId_key" ON "charge"("reversesChargeId");

-- CreateIndex
CREATE INDEX "charge_encounterId_idx" ON "charge"("encounterId");

-- CreateIndex
CREATE UNIQUE INDEX "encounter_diagnosis_encounterId_sequence_key" ON "encounter_diagnosis"("encounterId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "encounter_diagnosis_encounterId_diagnosisCodeId_key" ON "encounter_diagnosis"("encounterId", "diagnosisCodeId");

-- AddForeignKey
ALTER TABLE "encounter" ADD CONSTRAINT "encounter_codedById_fkey" FOREIGN KEY ("codedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charge" ADD CONSTRAINT "charge_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "encounter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charge" ADD CONSTRAINT "charge_chargeMasterItemId_fkey" FOREIGN KEY ("chargeMasterItemId") REFERENCES "charge_master_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charge" ADD CONSTRAINT "charge_reversesChargeId_fkey" FOREIGN KEY ("reversesChargeId") REFERENCES "charge"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charge" ADD CONSTRAINT "charge_postedById_fkey" FOREIGN KEY ("postedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "encounter_diagnosis" ADD CONSTRAINT "encounter_diagnosis_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "encounter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "encounter_diagnosis" ADD CONSTRAINT "encounter_diagnosis_diagnosisCodeId_fkey" FOREIGN KEY ("diagnosisCodeId") REFERENCES "diagnosis_code"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "encounter_diagnosis" ADD CONSTRAINT "encounter_diagnosis_addedById_fkey" FOREIGN KEY ("addedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ─────────────────────────────────────────────
-- Safeguards Prisma can't express
-- ─────────────────────────────────────────────

-- Charges are append-only, like a ledger. A wrong line is fixed with a reversal
-- line, so the account always shows what was posted, when and by whom.
CREATE FUNCTION charge_block_changes() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'charge is append-only (% blocked): post a reversal line instead', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER charge_no_update_delete BEFORE UPDATE OR DELETE ON "charge"
  FOR EACH ROW EXECUTE FUNCTION charge_block_changes();
CREATE TRIGGER charge_no_truncate BEFORE TRUNCATE ON "charge"
  FOR EACH STATEMENT EXECUTE FUNCTION charge_block_changes();

-- Money and quantity rules.
ALTER TABLE "charge"
  ADD CONSTRAINT charge_total_matches CHECK ("totalCents" = "quantity" * "unitPriceCents"),
  ADD CONSTRAINT charge_price_not_negative CHECK ("unitPriceCents" >= 0),
  -- Normal lines are positive; a reversal line is negative and points at the line it cancels.
  ADD CONSTRAINT charge_reversal_sign CHECK (
    ("reversesChargeId" IS NULL AND "quantity" > 0) OR ("reversesChargeId" IS NOT NULL AND "quantity" < 0)
  ),
  ADD CONSTRAINT charge_max_4_modifiers CHECK (cardinality("modifiers") <= 4);

-- The facility claim (837I) holds up to 25 diagnoses.
ALTER TABLE "encounter_diagnosis"
  ADD CONSTRAINT encounter_diagnosis_sequence_range CHECK ("sequence" BETWEEN 1 AND 25);

-- CDM price history: no two rows of one charge code may cover the same day,
-- so every service date has exactly one price.
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE "charge_master_item"
  ADD CONSTRAINT cdm_no_overlapping_prices
    EXCLUDE USING gist ("chargeCode" WITH =, daterange("effectiveFrom", "effectiveTo", '[]') WITH &&),
  ADD CONSTRAINT cdm_price_positive CHECK ("unitPriceCents" > 0),
  ADD CONSTRAINT cdm_dates_in_order CHECK ("effectiveTo" IS NULL OR "effectiveTo" >= "effectiveFrom");
