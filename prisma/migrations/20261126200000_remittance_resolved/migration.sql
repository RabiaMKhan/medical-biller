-- A person can close an unmatched or exception 835 line without posting it (duplicate, not our claim).
-- AlterEnum
ALTER TYPE "PostingStatus" ADD VALUE 'RESOLVED';

-- AlterTable
ALTER TABLE "remittance_claim" ADD COLUMN     "resolutionNote" TEXT;


-- Closed lines are final, like posted ones.
CREATE OR REPLACE FUNCTION remittance_claim_protect() RETURNS trigger AS $$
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
  IF OLD."postingStatus"::text IN ('POSTED', 'RESOLVED') THEN
    RAISE EXCEPTION 'a posted or closed remittance claim is final';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
