-- Sequences for medical record numbers and hospital account numbers.
-- A sequence hands out each number exactly once, even when two staff register
-- at the same moment (MAX()+1 in app code would race and create duplicates).
-- setval continues after any numbers that already exist.
CREATE SEQUENCE "patient_mrn_seq";
SELECT setval('patient_mrn_seq', COALESCE((SELECT MAX(substring("mrn" FROM 2)::bigint) FROM "patient"), 1000000));

CREATE SEQUENCE "encounter_account_seq";
SELECT setval('encounter_account_seq', COALESCE((SELECT MAX("accountNumber"::bigint) FROM "encounter"), 4000000000));

-- CreateEnum
CREATE TYPE "EligibilityStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'NOT_FOUND');

-- DropIndex
DROP INDEX "encounter_status_idx";

-- AlterTable
ALTER TABLE "encounter" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ALTER COLUMN "accountNumber" SET DEFAULT (nextval('encounter_account_seq'::regclass))::text;

-- AlterTable
ALTER TABLE "patient" ALTER COLUMN "mrn" SET DEFAULT ('M'::text || nextval('patient_mrn_seq'::regclass));

-- CreateTable
CREATE TABLE "eligibility_check" (
    "id" TEXT NOT NULL,
    "coverageId" TEXT NOT NULL,
    "checkedById" TEXT NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "serviceDate" DATE NOT NULL,
    "serviceTypeCode" TEXT NOT NULL,
    "status" "EligibilityStatus" NOT NULL,
    "rejectReasonCode" TEXT,
    "message" TEXT NOT NULL,
    "traceNumber" TEXT NOT NULL,
    "planName" TEXT,
    "copayCents" INTEGER,
    "coinsurancePercent" INTEGER,
    "deductibleCents" INTEGER,
    "deductibleMetCents" INTEGER,
    "outOfPocketMaxCents" INTEGER,
    "outOfPocketMetCents" INTEGER,

    CONSTRAINT "eligibility_check_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "eligibility_check_coverageId_checkedAt_idx" ON "eligibility_check"("coverageId", "checkedAt");

-- CreateIndex
CREATE UNIQUE INDEX "coverage_one_active_per_priority" ON "coverage"("patientId", "priority") WHERE ("active" = true);

-- CreateIndex
CREATE INDEX "encounter_status_arrivedAt_idx" ON "encounter"("status", "arrivedAt");

-- AddForeignKey
ALTER TABLE "eligibility_check" ADD CONSTRAINT "eligibility_check_coverageId_fkey" FOREIGN KEY ("coverageId") REFERENCES "coverage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eligibility_check" ADD CONSTRAINT "eligibility_check_checkedById_fkey" FOREIGN KEY ("checkedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

