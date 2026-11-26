// Payment posting rules: how one 835 claim (CLP loop) becomes ledger entries and a
// new claim status. Pure functions, so every rule has a unit test.
//
//   payment              → INSURANCE_PAYMENT (−paid)
//   CO-45 and other contract codes → CONTRACTUAL_ADJUSTMENT (−amount)
//   PR (deductible, coinsurance, copay) → TRANSFER pair: −amount insurance, +amount patient
//   denials (CO-50, CO-97, ...) → nothing posted: the amount stays open on the claim
//
// A reversal (CLP02 = 22) has every amount negated, so the same rules undo the earlier posting.
import type { AdjustmentCategory, ClaimStatus, LedgerBucket, LedgerEntryType } from "@/generated/prisma/enums";
import { CARC_LABELS } from "./codes";

export type PostingAdjustment = { groupCode: string; reasonCode: string; amountCents: number; category: AdjustmentCategory };

export type LedgerDraft = {
  bucket: LedgerBucket;
  type: LedgerEntryType;
  amountCents: number;
  groupCode: string | null;
  reasonCode: string | null;
  description: string;
};

export type PostingPlan = {
  entries: LedgerDraft[];
  /** Denied amount left open on the claim by this 835 (negative on a reversal). */
  deniedCents: number;
  status: ClaimStatus;
};

/** Statuses a claim can be in when a payer's 835 arrives for it. */
export const REMIT_POSTABLE_CLAIM_STATUSES: readonly ClaimStatus[] = ["SUBMITTED", "ACCEPTED", "PAID", "PARTIALLY_PAID", "DENIED", "APPEALED", "CLOSED"];

export function planPosting(input: {
  statusCode: string;
  paidCents: number;
  patientResponsibilityCents: number;
  adjustments: readonly PostingAdjustment[];
  /** The claim was replaced by a corrected claim: once its payment is reversed it is closed. */
  replaced: boolean;
}): PostingPlan {
  const reversal = input.statusCode === "22";
  const prefix = reversal ? "Reversed: " : "";
  const entries: LedgerDraft[] = [];

  if (input.paidCents !== 0) {
    entries.push({
      bucket: "INSURANCE",
      type: "INSURANCE_PAYMENT",
      amountCents: -input.paidCents,
      groupCode: null,
      reasonCode: null,
      description: input.paidCents > 0 ? "Payment from payer" : "Payment taken back by payer",
    });
  }

  // One entry per group + reason, even when the payer listed it on several lines.
  const totals = new Map<string, PostingAdjustment>();
  for (const adjustment of input.adjustments) {
    const key = `${adjustment.category}:${adjustment.groupCode}:${adjustment.reasonCode}`;
    const current = totals.get(key);
    totals.set(key, current ? { ...current, amountCents: current.amountCents + adjustment.amountCents } : { ...adjustment });
  }

  let deniedCents = 0;
  for (const { category, groupCode, reasonCode, amountCents } of totals.values()) {
    if (amountCents === 0) continue;
    const label = `${groupCode}-${reasonCode} ${CARC_LABELS[reasonCode] ?? ""}`.trim();
    if (category === "DENIAL") {
      deniedCents += amountCents;
    } else if (category === "CONTRACTUAL") {
      entries.push({ bucket: "INSURANCE", type: "CONTRACTUAL_ADJUSTMENT", amountCents: -amountCents, groupCode, reasonCode, description: `${prefix}${label}` });
    } else {
      entries.push({ bucket: "INSURANCE", type: "TRANSFER", amountCents: -amountCents, groupCode, reasonCode, description: `${prefix}To patient: ${label}` });
      entries.push({ bucket: "PATIENT", type: "TRANSFER", amountCents, groupCode, reasonCode, description: `${prefix}From insurance: ${label}` });
    }
  }

  return { entries, deniedCents, status: claimStatusAfter(input.statusCode, deniedCents, input.paidCents, input.patientResponsibilityCents, input.replaced) };
}

function claimStatusAfter(statusCode: string, deniedCents: number, paidCents: number, patientCents: number, replaced: boolean): ClaimStatus {
  if (statusCode === "22") return replaced ? "CLOSED" : "ACCEPTED"; // waiting for the payer's new decision
  if (statusCode === "4") return "DENIED";
  if (deniedCents <= 0) return "PAID";
  return paidCents > 0 || patientCents > 0 ? "PARTIALLY_PAID" : "DENIED";
}

/** Account balances are always computed from the ledger, never stored. */
export function ledgerBalances(entries: readonly { bucket: LedgerBucket; amountCents: number }[]) {
  const insuranceCents = entries.filter((e) => e.bucket === "INSURANCE").reduce((sum, e) => sum + e.amountCents, 0);
  const patientCents = entries.filter((e) => e.bucket === "PATIENT").reduce((sum, e) => sum + e.amountCents, 0);
  return { insuranceCents, patientCents, totalCents: insuranceCents + patientCents };
}
