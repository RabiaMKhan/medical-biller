-- Milestone 6: patient payments (receipts) and patient statements.

-- Receipt and statement numbers come from sequences, so two clerks never get the same number.
CREATE SEQUENCE patient_receipt_seq START 1;
CREATE SEQUENCE patient_statement_seq START 1;

-- CreateEnum
CREATE TYPE "PatientPaymentMethod" AS ENUM ('CASH', 'CHECK', 'CARD', 'ONLINE');

-- AlterEnum
ALTER TYPE "LedgerEntryType" ADD VALUE 'PATIENT_PAYMENT';

-- AlterTable
ALTER TABLE "ledger_entry" ADD COLUMN     "patientPaymentId" TEXT;

-- CreateTable
CREATE TABLE "patient_payment" (
    "id" TEXT NOT NULL,
    "receiptNumber" TEXT NOT NULL DEFAULT ('R'::text || lpad((nextval('patient_receipt_seq'::regclass))::text, 8, '0'::text)),
    "patientId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "method" "PatientPaymentMethod" NOT NULL,
    "reference" TEXT,
    "receivedOn" DATE NOT NULL,
    "postedById" TEXT NOT NULL,
    "postedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_statement" (
    "id" TEXT NOT NULL,
    "statementNumber" TEXT NOT NULL DEFAULT ('S'::text || lpad((nextval('patient_statement_seq'::regclass))::text, 8, '0'::text)),
    "patientId" TEXT NOT NULL,
    "noticeNumber" INTEGER NOT NULL,
    "statementDate" DATE NOT NULL,
    "dueDate" DATE NOT NULL,
    "balanceCents" INTEGER NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_statement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "patient_payment_receiptNumber_key" ON "patient_payment"("receiptNumber");

-- CreateIndex
CREATE INDEX "patient_payment_patientId_receivedOn_idx" ON "patient_payment"("patientId", "receivedOn");

-- CreateIndex
CREATE UNIQUE INDEX "patient_statement_statementNumber_key" ON "patient_statement"("statementNumber");

-- CreateIndex
CREATE INDEX "patient_statement_patientId_createdAt_idx" ON "patient_statement"("patientId", "createdAt");

-- CreateIndex
CREATE INDEX "patient_statement_statementDate_idx" ON "patient_statement"("statementDate");

-- AddForeignKey
ALTER TABLE "ledger_entry" ADD CONSTRAINT "ledger_entry_patientPaymentId_fkey" FOREIGN KEY ("patientPaymentId") REFERENCES "patient_payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_payment" ADD CONSTRAINT "patient_payment_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_payment" ADD CONSTRAINT "patient_payment_postedById_fkey" FOREIGN KEY ("postedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_statement" ADD CONSTRAINT "patient_statement_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_statement" ADD CONSTRAINT "patient_statement_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ─────────────────────────────────────────────
-- Database guards
-- ─────────────────────────────────────────────

-- A patient payment row lowers the patient balance and points at its receipt.
-- (type::text: the new enum value can't be used as an enum inside this migration's transaction.)
ALTER TABLE "ledger_entry"
  ADD CONSTRAINT ledger_patient_payment CHECK (
    "type"::text <> 'PATIENT_PAYMENT' OR ("bucket" = 'PATIENT' AND "amountCents" < 0 AND "patientPaymentId" IS NOT NULL)
  );

-- Receipts: positive, and the reference can never hold a card number (PCI: no long digit runs).
ALTER TABLE "patient_payment"
  ADD CONSTRAINT patient_payment_positive CHECK ("amountCents" > 0),
  ADD CONSTRAINT patient_payment_no_card_number CHECK ("reference" IS NULL OR "reference" !~ '[0-9]{12,}');

ALTER TABLE "patient_statement"
  ADD CONSTRAINT statement_balance_positive CHECK ("balanceCents" > 0),
  ADD CONSTRAINT statement_notice_number CHECK ("noticeNumber" >= 1),
  ADD CONSTRAINT statement_due_after_date CHECK ("dueDate" >= "statementDate");

-- Receipts and statements are records of what happened: never changed or deleted.
CREATE TRIGGER patient_payment_no_update_delete BEFORE UPDATE OR DELETE ON "patient_payment"
  FOR EACH ROW EXECUTE FUNCTION block_changes();
CREATE TRIGGER patient_statement_no_update_delete BEFORE UPDATE OR DELETE ON "patient_statement"
  FOR EACH ROW EXECUTE FUNCTION block_changes();
