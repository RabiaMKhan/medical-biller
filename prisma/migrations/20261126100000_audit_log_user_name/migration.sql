-- Who did it, by name, as it was at the time of the event.
-- Existing rows stay NULL: the audit log is append-only, so history is never rewritten.
-- AlterTable
ALTER TABLE "audit_log" ADD COLUMN     "userName" TEXT;

