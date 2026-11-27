// Patient billing rules: how a patient payment is applied, when a statement is due,
// and what a statement line shows. Pure functions, so every rule has a unit test.
import type { LedgerBucket, LedgerEntryType, PatientPaymentMethod } from "@/generated/prisma/enums";
import { addDays } from "../dates";

export const PAYMENT_METHOD_LABELS: Record<PatientPaymentMethod, string> = {
  CASH: "Cash",
  CHECK: "Check",
  CARD: "Card",
  ONLINE: "Online portal",
};

/** Patients get 30 days to pay a statement, and a new one at most every 28 days. */
export const STATEMENT_TERMS_DAYS = 30;
export const STATEMENT_CYCLE_DAYS = 28;
/** Statements in this window count toward the notice number (1st, 2nd, final). */
export const NOTICE_WINDOW_DAYS = 120;

export const noticeLabel = (noticeNumber: number) =>
  noticeNumber <= 1 ? "Statement" : noticeNumber === 2 ? "Second notice" : "Final notice";

export const statementDueDate = (statementDate: Date) => addDays(statementDate, STATEMENT_TERMS_DAYS);

/** A statement is due when the patient owes money and hasn't had one this cycle. */
export function isStatementDue(balanceCents: number, lastStatementDate: Date | null, today: Date): boolean {
  if (balanceCents <= 0) return false;
  if (!lastStatementDate) return true;
  return today.getTime() - lastStatementDate.getTime() >= STATEMENT_CYCLE_DAYS * 86_400_000;
}

export type OpenVisit = { encounterId: string; balanceCents: number };

/**
 * Apply a patient payment to their oldest open visits first (the list must be oldest first).
 * Refuses to pay more than is owed: credit balances and refunds are not handled here.
 */
export function allocatePayment(visits: readonly OpenVisit[], amountCents: number): { encounterId: string; amountCents: number }[] {
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) throw new Error("A payment must be a positive amount of cents");
  const owed = visits.reduce((sum, v) => sum + Math.max(0, v.balanceCents), 0);
  if (amountCents > owed) throw new Error("The payment is more than the patient owes");
  const parts: { encounterId: string; amountCents: number }[] = [];
  let left = amountCents;
  for (const visit of visits) {
    if (left === 0) break;
    if (visit.balanceCents <= 0) continue;
    const applied = Math.min(left, visit.balanceCents);
    parts.push({ encounterId: visit.encounterId, amountCents: applied });
    left -= applied;
  }
  return parts;
}

export type LedgerRow = { bucket: LedgerBucket; type: LedgerEntryType; amountCents: number };

export type VisitSummary = {
  insurancePaidCents: number;
  insuranceAdjustedCents: number; // contract write-downs and write-offs
  insurancePendingCents: number; // still with insurance, not owed by the patient yet
  patientShareCents: number; // deductible, coinsurance, copay, or self-pay charges
  patientPaidCents: number;
  balanceCents: number; // what the patient owes now
};

/** One visit on a statement, from its ledger rows. */
export function summarizeVisit(rows: readonly LedgerRow[]): VisitSummary {
  const sum = (filter: (row: LedgerRow) => boolean) => rows.filter(filter).reduce((total, row) => total + row.amountCents, 0);
  const insurance = (row: LedgerRow) => row.bucket === "INSURANCE";
  const patient = (row: LedgerRow) => row.bucket === "PATIENT";
  return {
    insurancePaidCents: -sum((r) => insurance(r) && r.type === "INSURANCE_PAYMENT") || 0,
    insuranceAdjustedCents: -sum((r) => insurance(r) && (r.type === "CONTRACTUAL_ADJUSTMENT" || r.type === "WRITE_OFF")) || 0,
    insurancePendingCents: sum(insurance),
    patientShareCents: sum((r) => patient(r) && r.type !== "PATIENT_PAYMENT"),
    patientPaidCents: -sum((r) => patient(r) && r.type === "PATIENT_PAYMENT") || 0,
    balanceCents: sum(patient),
  };
}

/** Card numbers never go in the reference field (PCI DSS): no runs of 12+ digits. */
export const looksLikeCardNumber = (text: string) => /\d{12,}/.test(text.replace(/[\s-]/g, ""));
