// Code sets for remittances and denials. Safe to import in client components.
//
// CARC (Claim Adjustment Reason Codes) say WHY a payer paid less than billed.
// The group code says WHO carries the amount:
//   CO contractual obligation: the hospital writes it off, the patient can't be billed
//   PR patient responsibility: deductible, coinsurance, copay
//   OA other adjustment, PI payer-initiated reduction
// RARC (Remittance Advice Remark Codes) add detail. The official code lists are
// maintained by X12; the labels below are this app's own short wording.
import type { AdjustmentCategory, ClaimStatus, LedgerEntryType } from "@/generated/prisma/enums";
import type { RoleName } from "../permissions";

export const GROUP_CODE_LABELS: Record<string, string> = {
  CO: "Contractual",
  PR: "Patient responsibility",
  OA: "Other adjustment",
  PI: "Payer reduction",
};

export const CARC_LABELS: Record<string, string> = {
  "1": "Deductible",
  "2": "Coinsurance",
  "3": "Copay",
  "4": "Modifier missing or doesn't fit the procedure",
  "16": "Claim is missing information",
  "18": "Duplicate claim or service",
  "22": "Another payer may be primary (coordination of benefits)",
  "23": "Already paid in part by a prior payer",
  "27": "Coverage ended before the service",
  "29": "Filed after the time limit",
  "31": "Patient isn't a member of this plan",
  "45": "Charge above the contracted rate",
  "50": "Not medically necessary in the payer's view",
  "96": "Service not covered",
  "97": "Bundled: paid as part of another service",
  "197": "Prior authorization missing",
  "253": "Sequestration (federal payment cut)",
};

export const RARC_LABELS: Record<string, string> = {
  M15: "Bundled into another procedure billed on the same day",
  M51: "Missing, incomplete or invalid procedure code",
  MA130: "Claim can't be processed: missing or invalid information",
  N115: "Decision based on a local coverage determination (LCD)",
};

/** CLP02 claim status codes. */
export const CLAIM_STATUS_CODE_LABELS: Record<string, string> = {
  "1": "Processed as primary",
  "2": "Processed as secondary",
  "3": "Processed as tertiary",
  "4": "Denied",
  "19": "Processed as primary, sent on to the next payer",
  "20": "Processed as secondary, sent on to the next payer",
  "21": "Processed as tertiary, sent on to the next payer",
  "22": "Reversal of an earlier payment",
  "23": "Not the payer's claim, sent on to another payer",
};

/** CLP02 values this app can post. 23 (not our claim) and unknown codes go to a person. */
export const POSTABLE_STATUS_CODES = new Set(["1", "2", "3", "4", "19", "20", "21", "22"]);

/** CARCs that are part of the payer contract: posted automatically as adjustments. */
const CONTRACTUAL_CARCS = new Set(["45", "23", "253", "59", "94"]);

/**
 * How an 835 adjustment is posted. Denials are NOT written off automatically:
 * the amount stays open on the claim so someone corrects, appeals or writes it off.
 */
export function adjustmentCategory(groupCode: string, reasonCode: string): AdjustmentCategory {
  if (groupCode === "PR") return "PATIENT";
  if (CONTRACTUAL_CARCS.has(reasonCode)) return "CONTRACTUAL";
  return "DENIAL";
}

export const carcLabel = (groupCode: string, reasonCode: string) =>
  `${groupCode}-${reasonCode} ${CARC_LABELS[reasonCode] ?? "See the CARC list"}`;

/** What a biller usually does about each denial reason. */
export const DENIAL_NEXT_STEP: Record<string, string> = {
  "4": "Fix the modifier and send a replacement claim.",
  "16": "Fix the billing error (for example the procedure code) and send a replacement claim.",
  "22": "Confirm other insurance with the patient, then send a replacement claim.",
  "27": "Check coverage dates; bill the right payer or the patient.",
  "29": "Write off: the filing limit has passed.",
  "31": "Fix the member ID on the coverage, then send a replacement claim.",
  "50": "Appeal with the medical records.",
  "96": "Check the patient's benefits; write off or bill the patient if they signed a waiver.",
  "97": "Write off, or appeal if the service was separate (modifier 59).",
  "197": "Get the authorization number, then send a replacement claim.",
};

export const nextStepFor = (reasonCode: string) => DENIAL_NEXT_STEP[reasonCode] ?? "Read the remittance and decide.";

export const LEDGER_TYPE_LABELS: Record<LedgerEntryType, string> = {
  CHARGE: "Charges billed",
  INSURANCE_PAYMENT: "Insurance payment",
  CONTRACTUAL_ADJUSTMENT: "Contractual adjustment",
  TRANSFER: "Transfer",
  WRITE_OFF: "Write-off",
  REVERSAL: "Reversal",
  PATIENT_PAYMENT: "Patient payment",
};

// ── Write-offs (UC-15) ──────────────────────────────

export const WRITE_OFF_REASONS = {
  DENIAL_BUNDLED: "Denial: bundled service",
  DENIAL_MEDICAL_NECESSITY: "Denial: not medically necessary, appeal lost",
  DENIAL_NO_AUTHORIZATION: "Denial: no prior authorization",
  DENIAL_TIMELY_FILING: "Denial: filed too late",
  DENIAL_OTHER: "Denial: other reason",
  SMALL_BALANCE: "Small balance",
  ADMINISTRATIVE: "Administrative adjustment",
} as const;
export type WriteOffReason = keyof typeof WRITE_OFF_REASONS;
export const WRITE_OFF_REASON_CODES = Object.keys(WRITE_OFF_REASONS) as [WriteOffReason, ...WriteOffReason[]];

/** Write-offs up to this amount post at once. Larger ones need a Revenue Cycle Manager. */
export const WRITE_OFF_LIMIT_CENTS: Partial<Record<RoleName, number>> = {
  biller: 25_000, // $250
  revenue_manager: 1_000_000, // $10,000
};

export const writeOffLimit = (role: RoleName) => WRITE_OFF_LIMIT_CENTS[role] ?? 0;

/** Claim statuses with an open insurance balance that someone has to work. */
export const DENIAL_STATUSES = ["DENIED", "PARTIALLY_PAID"] as const satisfies readonly ClaimStatus[];
export const isOpenDenial = (status: ClaimStatus) => (DENIAL_STATUSES as readonly ClaimStatus[]).includes(status);
