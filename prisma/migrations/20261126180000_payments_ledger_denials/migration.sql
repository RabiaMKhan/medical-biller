-- Milestone 5: 835 remittances, the account ledger, denial follow-up and write-offs.

-- CreateEnum
CREATE TYPE "ClaimNoteKind" AS ENUM ('NOTE', 'APPEAL', 'PAYER', 'SYSTEM');

-- CreateEnum
CREATE TYPE "LedgerBucket" AS ENUM ('INSURANCE', 'PATIENT');

-- CreateEnum
CREATE TYPE "LedgerEntryType" AS ENUM ('CHARGE', 'INSURANCE_PAYMENT', 'CONTRACTUAL_ADJUSTMENT', 'TRANSFER', 'WRITE_OFF', 'REVERSAL');

-- CreateEnum
CREATE TYPE "RemittanceSource" AS ENUM ('UPLOAD', 'MOCK_PAYER');

-- CreateEnum
CREATE TYPE "PostingStatus" AS ENUM ('POSTED', 'UNMATCHED', 'EXCEPTION');

-- CreateEnum
CREATE TYPE "AdjustmentCategory" AS ENUM ('CONTRACTUAL', 'PATIENT', 'DENIAL');

-- CreateEnum
CREATE TYPE "AdjustmentRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "claim" ADD COLUMN     "acceptedAt" TIMESTAMP(3),
ADD COLUMN     "adjudicatedAt" TIMESTAMP(3),
ADD COLUMN     "payerClaimControlNumber" TEXT,
ADD COLUMN     "replacesClaimId" TEXT;

-- CreateTable
CREATE TABLE "claim_note" (
    "id" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "kind" "ClaimNoteKind" NOT NULL,
    "text" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "claim_note_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_entry" (
    "id" TEXT NOT NULL,
    "encounterId" TEXT NOT NULL,
    "claimId" TEXT,
    "bucket" "LedgerBucket" NOT NULL,
    "type" "LedgerEntryType" NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "groupCode" CHAR(2),
    "reasonCode" TEXT,
    "description" TEXT NOT NULL,
    "remittanceClaimId" TEXT,
    "adjustmentRequestId" TEXT,
    "reversesEntryId" TEXT,
    "postedById" TEXT NOT NULL,
    "postedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "remittance" (
    "id" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "contentSha256" TEXT NOT NULL,
    "source" "RemittanceSource" NOT NULL,
    "payerId" TEXT,
    "payerName" TEXT NOT NULL,
    "payerIdentifier" TEXT NOT NULL,
    "traceNumber" TEXT NOT NULL,
    "paymentMethod" TEXT NOT NULL,
    "paymentCents" INTEGER NOT NULL,
    "paymentDate" DATE NOT NULL,
    "providerAdjustments" JSONB,
    "importedById" TEXT NOT NULL,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "remittance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "remittance_claim" (
    "id" TEXT NOT NULL,
    "remittanceId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "patientControlNumber" TEXT NOT NULL,
    "statusCode" TEXT NOT NULL,
    "chargeCents" INTEGER NOT NULL,
    "paidCents" INTEGER NOT NULL,
    "patientResponsibilityCents" INTEGER NOT NULL,
    "payerClaimControlNumber" TEXT,
    "patientName" TEXT,
    "remarkCodes" TEXT[],
    "claimId" TEXT,
    "postingStatus" "PostingStatus" NOT NULL,
    "exceptionReason" TEXT,
    "postedAt" TIMESTAMP(3),
    "postedById" TEXT,

    CONSTRAINT "remittance_claim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "remittance_service_line" (
    "id" TEXT NOT NULL,
    "remittanceClaimId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "lineItemControl" TEXT,
    "procedureCode" TEXT,
    "modifiers" TEXT[],
    "revenueCode" CHAR(4),
    "chargeCents" INTEGER NOT NULL,
    "paidCents" INTEGER NOT NULL,
    "allowedCents" INTEGER,
    "units" INTEGER,
    "serviceDate" DATE,
    "remarkCodes" TEXT[],

    CONSTRAINT "remittance_service_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "remittance_adjustment" (
    "id" TEXT NOT NULL,
    "remittanceClaimId" TEXT NOT NULL,
    "serviceLineId" TEXT,
    "groupCode" CHAR(2) NOT NULL,
    "reasonCode" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "category" "AdjustmentCategory" NOT NULL,

    CONSTRAINT "remittance_adjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "adjustment_request" (
    "id" TEXT NOT NULL,
    "encounterId" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "reasonCode" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "status" "AdjustmentRequestStatus" NOT NULL,
    "requestedById" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,

    CONSTRAINT "adjustment_request_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "claim_note_claimId_createdAt_idx" ON "claim_note"("claimId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_entry_reversesEntryId_key" ON "ledger_entry"("reversesEntryId");

-- CreateIndex
CREATE INDEX "ledger_entry_encounterId_postedAt_idx" ON "ledger_entry"("encounterId", "postedAt");

-- CreateIndex
CREATE INDEX "ledger_entry_claimId_idx" ON "ledger_entry"("claimId");

-- CreateIndex
CREATE UNIQUE INDEX "remittance_contentSha256_key" ON "remittance"("contentSha256");

-- CreateIndex
CREATE INDEX "remittance_importedAt_idx" ON "remittance"("importedAt");

-- CreateIndex
CREATE UNIQUE INDEX "remittance_payerIdentifier_traceNumber_key" ON "remittance"("payerIdentifier", "traceNumber");

-- CreateIndex
CREATE INDEX "remittance_claim_claimId_idx" ON "remittance_claim"("claimId");

-- CreateIndex
CREATE INDEX "remittance_claim_postingStatus_idx" ON "remittance_claim"("postingStatus");

-- CreateIndex
CREATE UNIQUE INDEX "remittance_claim_remittanceId_sequence_key" ON "remittance_claim"("remittanceId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "remittance_service_line_remittanceClaimId_sequence_key" ON "remittance_service_line"("remittanceClaimId", "sequence");

-- CreateIndex
CREATE INDEX "remittance_adjustment_remittanceClaimId_idx" ON "remittance_adjustment"("remittanceClaimId");

-- CreateIndex
CREATE INDEX "adjustment_request_status_requestedAt_idx" ON "adjustment_request"("status", "requestedAt");

-- CreateIndex
CREATE UNIQUE INDEX "claim_replacesClaimId_key" ON "claim"("replacesClaimId");

-- AddForeignKey
ALTER TABLE "claim" ADD CONSTRAINT "claim_replacesClaimId_fkey" FOREIGN KEY ("replacesClaimId") REFERENCES "claim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "claim_note" ADD CONSTRAINT "claim_note_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "claim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "claim_note" ADD CONSTRAINT "claim_note_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entry" ADD CONSTRAINT "ledger_entry_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "encounter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entry" ADD CONSTRAINT "ledger_entry_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "claim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entry" ADD CONSTRAINT "ledger_entry_remittanceClaimId_fkey" FOREIGN KEY ("remittanceClaimId") REFERENCES "remittance_claim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entry" ADD CONSTRAINT "ledger_entry_adjustmentRequestId_fkey" FOREIGN KEY ("adjustmentRequestId") REFERENCES "adjustment_request"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entry" ADD CONSTRAINT "ledger_entry_reversesEntryId_fkey" FOREIGN KEY ("reversesEntryId") REFERENCES "ledger_entry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entry" ADD CONSTRAINT "ledger_entry_postedById_fkey" FOREIGN KEY ("postedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "remittance" ADD CONSTRAINT "remittance_payerId_fkey" FOREIGN KEY ("payerId") REFERENCES "payer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "remittance" ADD CONSTRAINT "remittance_importedById_fkey" FOREIGN KEY ("importedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "remittance_claim" ADD CONSTRAINT "remittance_claim_remittanceId_fkey" FOREIGN KEY ("remittanceId") REFERENCES "remittance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "remittance_claim" ADD CONSTRAINT "remittance_claim_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "claim"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "remittance_claim" ADD CONSTRAINT "remittance_claim_postedById_fkey" FOREIGN KEY ("postedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "remittance_service_line" ADD CONSTRAINT "remittance_service_line_remittanceClaimId_fkey" FOREIGN KEY ("remittanceClaimId") REFERENCES "remittance_claim"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "remittance_adjustment" ADD CONSTRAINT "remittance_adjustment_remittanceClaimId_fkey" FOREIGN KEY ("remittanceClaimId") REFERENCES "remittance_claim"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "remittance_adjustment" ADD CONSTRAINT "remittance_adjustment_serviceLineId_fkey" FOREIGN KEY ("serviceLineId") REFERENCES "remittance_service_line"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adjustment_request" ADD CONSTRAINT "adjustment_request_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "encounter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adjustment_request" ADD CONSTRAINT "adjustment_request_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "claim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adjustment_request" ADD CONSTRAINT "adjustment_request_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adjustment_request" ADD CONSTRAINT "adjustment_request_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ─────────────────────────────────────────────
-- Database guards (defence in depth: the app checks these too)
-- ─────────────────────────────────────────────

-- A replacement claim (frequency 7) always points at the claim it replaces, and only it does.
ALTER TABLE "claim"
  ADD CONSTRAINT claim_replacement_link CHECK (("frequencyCode" = '7') = ("replacesClaimId" IS NOT NULL));

-- Ledger rules.
ALTER TABLE "ledger_entry"
  ADD CONSTRAINT ledger_amount_not_zero CHECK ("amountCents" <> 0),
  ADD CONSTRAINT ledger_charge_positive CHECK ("type" <> 'CHARGE' OR "amountCents" > 0),
  ADD CONSTRAINT ledger_write_off_negative CHECK ("type" <> 'WRITE_OFF' OR "amountCents" < 0),
  ADD CONSTRAINT ledger_reversal_link CHECK (("type" = 'REVERSAL') = ("reversesEntryId" IS NOT NULL)),
  ADD CONSTRAINT ledger_insurance_needs_claim CHECK ("bucket" <> 'INSURANCE' OR "claimId" IS NOT NULL),
  ADD CONSTRAINT ledger_group_code CHECK ("groupCode" IS NULL OR "groupCode" IN ('CO', 'PR', 'OA', 'PI'));

-- The ledger is append-only: a wrong entry is cancelled by a REVERSAL row.
CREATE FUNCTION ledger_block_changes() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'ledger is append-only (% blocked): post a reversal instead', TG_OP;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER ledger_no_update_delete BEFORE UPDATE OR DELETE ON "ledger_entry"
  FOR EACH ROW EXECUTE FUNCTION ledger_block_changes();
CREATE TRIGGER ledger_no_truncate BEFORE TRUNCATE ON "ledger_entry"
  FOR EACH STATEMENT EXECUTE FUNCTION ledger_block_changes();

-- A reversal must cancel its original exactly: same account, same bucket, opposite amount.
CREATE FUNCTION ledger_check_reversal() RETURNS trigger AS $$
DECLARE
  original "ledger_entry"%ROWTYPE;
BEGIN
  IF NEW."reversesEntryId" IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT * INTO original FROM "ledger_entry" WHERE "id" = NEW."reversesEntryId";
  IF original."type" = 'REVERSAL' THEN
    RAISE EXCEPTION 'a reversal can''t be reversed: post a new entry instead';
  END IF;
  IF original."amountCents" <> -NEW."amountCents"
     OR original."encounterId" <> NEW."encounterId"
     OR original."bucket" <> NEW."bucket"
     OR original."claimId" IS DISTINCT FROM NEW."claimId" THEN
    RAISE EXCEPTION 'a reversal must cancel the original entry exactly';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER ledger_reversal_matches BEFORE INSERT ON "ledger_entry"
  FOR EACH ROW EXECUTE FUNCTION ledger_check_reversal();

-- Claim follow-up notes and received 835 files are records: never changed or deleted.
CREATE FUNCTION block_changes() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only (% blocked)', TG_TABLE_NAME, TG_OP;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER claim_note_no_update_delete BEFORE UPDATE OR DELETE ON "claim_note"
  FOR EACH ROW EXECUTE FUNCTION block_changes();
CREATE TRIGGER remittance_no_update_delete BEFORE UPDATE OR DELETE ON "remittance"
  FOR EACH ROW EXECUTE FUNCTION block_changes();
CREATE TRIGGER remittance_line_no_update_delete BEFORE UPDATE OR DELETE ON "remittance_service_line"
  FOR EACH ROW EXECUTE FUNCTION block_changes();
CREATE TRIGGER remittance_adjustment_no_update_delete BEFORE UPDATE OR DELETE ON "remittance_adjustment"
  FOR EACH ROW EXECUTE FUNCTION block_changes();

-- A remittance claim may only gain its match (claim, posting status). What the payer sent never changes,
-- and once posted it is final.
CREATE FUNCTION remittance_claim_protect() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'remittance claims can''t be deleted';
  END IF;
  IF (NEW."remittanceId", NEW."sequence", NEW."patientControlNumber", NEW."statusCode", NEW."chargeCents",
      NEW."paidCents", NEW."patientResponsibilityCents", NEW."payerClaimControlNumber", NEW."patientName", NEW."remarkCodes")
     IS DISTINCT FROM
     (OLD."remittanceId", OLD."sequence", OLD."patientControlNumber", OLD."statusCode", OLD."chargeCents",
      OLD."paidCents", OLD."patientResponsibilityCents", OLD."payerClaimControlNumber", OLD."patientName", OLD."remarkCodes") THEN
    RAISE EXCEPTION 'the payer''s data in an 835 can''t be changed';
  END IF;
  IF OLD."postingStatus" = 'POSTED' THEN
    RAISE EXCEPTION 'a posted remittance claim is final';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER remittance_claim_protect_changes BEFORE UPDATE OR DELETE ON "remittance_claim"
  FOR EACH ROW EXECUTE FUNCTION remittance_claim_protect();

-- Write-offs: positive amount, a decision once made is final, and nobody approves their own request.
ALTER TABLE "adjustment_request"
  ADD CONSTRAINT adjustment_amount_positive CHECK ("amountCents" > 0),
  ADD CONSTRAINT adjustment_decided_when_not_pending CHECK (("status" = 'PENDING') = ("decidedAt" IS NULL)),
  ADD CONSTRAINT adjustment_not_self_approved CHECK ("decidedById" IS NULL OR "decidedById" <> "requestedById");

CREATE FUNCTION adjustment_request_lock() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD."status" <> 'PENDING' THEN
    RAISE EXCEPTION 'a decided write-off request can''t change (% blocked)', TG_OP;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER adjustment_request_final BEFORE UPDATE OR DELETE ON "adjustment_request"
  FOR EACH ROW EXECUTE FUNCTION adjustment_request_lock();

-- ─────────────────────────────────────────────
-- Backfill: claims submitted before the ledger existed get their CHARGE entry,
-- dated when they were submitted, so account balances start correct.
-- ─────────────────────────────────────────────
INSERT INTO "ledger_entry" ("id", "encounterId", "claimId", "bucket", "type", "amountCents", "description", "postedById", "postedAt")
SELECT gen_random_uuid()::text, c."encounterId", c."id", 'INSURANCE', 'CHARGE', c."totalChargeCents",
       'Claim billed to payer', c."submittedById", c."submittedAt"
FROM "claim" c
WHERE c."status" NOT IN ('DRAFT', 'SCRUBBED') AND c."submittedById" IS NOT NULL AND c."submittedAt" IS NOT NULL;
