-- Numbers handed out by Postgres: claim numbers (CLM000000001) and X12 interchange
-- control numbers (ISA13). A sequence never gives the same number twice.
CREATE SEQUENCE "claim_number_seq";
CREATE SEQUENCE "x12_interchange_seq";

-- CreateEnum
CREATE TYPE "ChargeType" AS ENUM ('FACILITY', 'PROFESSIONAL');

-- CreateEnum
CREATE TYPE "ClaimType" AS ENUM ('INSTITUTIONAL', 'PROFESSIONAL');

-- CreateEnum
CREATE TYPE "ClaimStatus" AS ENUM ('DRAFT', 'SCRUBBED', 'SUBMITTED', 'ACCEPTED', 'REJECTED', 'PAID', 'PARTIALLY_PAID', 'DENIED', 'APPEALED', 'CLOSED');

-- CreateEnum
CREATE TYPE "EditSeverity" AS ENUM ('ERROR', 'WARNING');

-- DropForeignKey
ALTER TABLE "charge_master_item" DROP CONSTRAINT "charge_master_item_revenueCode_fkey";

-- AlterTable
ALTER TABLE "charge" ADD COLUMN     "chargeType" "ChargeType" NOT NULL DEFAULT 'FACILITY',
ADD COLUMN     "renderingProviderId" TEXT,
ALTER COLUMN "revenueCode" DROP NOT NULL;

-- AlterTable
ALTER TABLE "charge_master_item" ADD COLUMN     "chargeType" "ChargeType" NOT NULL DEFAULT 'FACILITY',
ALTER COLUMN "revenueCode" DROP NOT NULL;

-- CreateTable
CREATE TABLE "claim" (
    "id" TEXT NOT NULL,
    "claimNumber" TEXT NOT NULL DEFAULT ('CLM'::text || lpad((nextval('claim_number_seq'::regclass))::text, 9, '0'::text)),
    "encounterId" TEXT NOT NULL,
    "coverageId" TEXT NOT NULL,
    "payerId" TEXT NOT NULL,
    "type" "ClaimType" NOT NULL,
    "status" "ClaimStatus" NOT NULL DEFAULT 'DRAFT',
    "frequencyCode" CHAR(1) NOT NULL DEFAULT '1',
    "billTypeCode" CHAR(4),
    "placeOfServiceCode" CHAR(2),
    "attendingProviderId" TEXT NOT NULL,
    "renderingProviderId" TEXT,
    "statementFrom" DATE NOT NULL,
    "statementTo" DATE NOT NULL,
    "totalChargeCents" INTEGER NOT NULL,
    "diagnosisCodes" TEXT[],
    "priorAuthNumber" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "scrubbedAt" TIMESTAMP(3),
    "submittedAt" TIMESTAMP(3),
    "submittedById" TEXT,
    "submissionId" TEXT,

    CONSTRAINT "claim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "claim_line" (
    "id" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "lineNumber" INTEGER NOT NULL,
    "chargeId" TEXT,
    "revenueCode" CHAR(4),
    "procedureCode" TEXT,
    "modifiers" TEXT[],
    "serviceDate" DATE NOT NULL,
    "units" INTEGER NOT NULL,
    "chargeCents" INTEGER NOT NULL,
    "diagnosisPointers" INTEGER[],

    CONSTRAINT "claim_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "claim_edit" (
    "id" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "rule" TEXT NOT NULL,
    "severity" "EditSeverity" NOT NULL,
    "message" TEXT NOT NULL,
    "lineNumber" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "claim_edit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "claim_submission" (
    "id" TEXT NOT NULL,
    "interchangeControlNumber" INTEGER NOT NULL DEFAULT nextval('x12_interchange_seq'::regclass),
    "type" "ClaimType" NOT NULL,
    "fileName" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "claimCount" INTEGER NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "claim_submission_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "claim_claimNumber_key" ON "claim"("claimNumber");

-- CreateIndex
CREATE INDEX "claim_status_createdAt_idx" ON "claim"("status", "createdAt");

-- CreateIndex
CREATE INDEX "claim_encounterId_idx" ON "claim"("encounterId");

-- CreateIndex
CREATE UNIQUE INDEX "claim_line_claimId_lineNumber_key" ON "claim_line"("claimId", "lineNumber");

-- CreateIndex
CREATE INDEX "claim_edit_claimId_idx" ON "claim_edit"("claimId");

-- CreateIndex
CREATE UNIQUE INDEX "claim_submission_interchangeControlNumber_key" ON "claim_submission"("interchangeControlNumber");

-- AddForeignKey
ALTER TABLE "charge_master_item" ADD CONSTRAINT "charge_master_item_revenueCode_fkey" FOREIGN KEY ("revenueCode") REFERENCES "revenue_code"("code") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charge" ADD CONSTRAINT "charge_renderingProviderId_fkey" FOREIGN KEY ("renderingProviderId") REFERENCES "provider"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "claim" ADD CONSTRAINT "claim_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "encounter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "claim" ADD CONSTRAINT "claim_coverageId_fkey" FOREIGN KEY ("coverageId") REFERENCES "coverage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "claim" ADD CONSTRAINT "claim_payerId_fkey" FOREIGN KEY ("payerId") REFERENCES "payer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "claim" ADD CONSTRAINT "claim_attendingProviderId_fkey" FOREIGN KEY ("attendingProviderId") REFERENCES "provider"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "claim" ADD CONSTRAINT "claim_renderingProviderId_fkey" FOREIGN KEY ("renderingProviderId") REFERENCES "provider"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "claim" ADD CONSTRAINT "claim_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "claim" ADD CONSTRAINT "claim_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "claim" ADD CONSTRAINT "claim_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "claim_submission"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "claim_line" ADD CONSTRAINT "claim_line_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "claim"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "claim_line" ADD CONSTRAINT "claim_line_chargeId_fkey" FOREIGN KEY ("chargeId") REFERENCES "charge"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "claim_edit" ADD CONSTRAINT "claim_edit_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "claim"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "claim_submission" ADD CONSTRAINT "claim_submission_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ─────────────────────────────────────────────
-- Safeguards Prisma can't express
-- ─────────────────────────────────────────────

-- Facility items/lines carry a revenue code (UB-04 FL 42); professional lines name
-- the doctor who did the work (837P rendering provider).
ALTER TABLE "charge_master_item"
  ADD CONSTRAINT cdm_facility_needs_revenue_code CHECK ("chargeType" = 'PROFESSIONAL' OR "revenueCode" IS NOT NULL);
ALTER TABLE "charge"
  ADD CONSTRAINT charge_facility_needs_revenue_code CHECK ("chargeType" = 'PROFESSIONAL' OR "revenueCode" IS NOT NULL),
  ADD CONSTRAINT charge_professional_needs_provider CHECK ("chargeType" = 'FACILITY' OR "renderingProviderId" IS NOT NULL);

-- Claim shape: an 837I has a bill type; an 837P has a place of service and a rendering doctor.
ALTER TABLE "claim"
  ADD CONSTRAINT claim_type_fields CHECK (
    ("type" = 'INSTITUTIONAL' AND "billTypeCode" IS NOT NULL) OR
    ("type" = 'PROFESSIONAL' AND "placeOfServiceCode" IS NOT NULL AND "renderingProviderId" IS NOT NULL)
  ),
  ADD CONSTRAINT claim_statement_dates CHECK ("statementTo" >= "statementFrom"),
  ADD CONSTRAINT claim_total_positive CHECK ("totalChargeCents" > 0);
ALTER TABLE "claim_line"
  ADD CONSTRAINT claim_line_units_positive CHECK ("units" > 0),
  ADD CONSTRAINT claim_line_max_4_modifiers CHECK (cardinality("modifiers") <= 4),
  ADD CONSTRAINT claim_line_max_4_pointers CHECK (cardinality("diagnosisPointers") <= 4);

-- Once a claim has been sent, it is evidence of what was billed: it can't be deleted
-- and its lines can't change. Corrections go out as a replacement claim (frequency 7).
CREATE FUNCTION claim_block_delete_after_submit() RETURNS trigger AS $$
BEGIN
  IF OLD."status" NOT IN ('DRAFT', 'SCRUBBED') THEN
    RAISE EXCEPTION 'claim % was submitted and can''t be deleted', OLD."claimNumber";
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER claim_no_delete_after_submit BEFORE DELETE ON "claim"
  FOR EACH ROW EXECUTE FUNCTION claim_block_delete_after_submit();

CREATE FUNCTION claim_line_block_changes_after_submit() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "claim" WHERE "id" = OLD."claimId" AND "status" NOT IN ('DRAFT', 'SCRUBBED')) THEN
    RAISE EXCEPTION 'lines of a submitted claim can''t change (% blocked)', TG_OP;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER claim_line_no_change_after_submit BEFORE UPDATE OR DELETE ON "claim_line"
  FOR EACH ROW EXECUTE FUNCTION claim_line_block_changes_after_submit();
