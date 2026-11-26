// Demo payer: plays the insurance company so the payment side can be shown end to end.
// A real hospital receives 277CA acknowledgements and 835 files from its clearinghouse.
// Here a pure function decides what the payer would say, and the result goes through
// the same 835 import and posting code as an uploaded file.
//
// Results are repeatable (hash of the claim number), and they follow the claim:
//   • Contract rate: allowed amount = a share of charges, by payer type. CO-45 for the rest.
//   • Benefits from the mock 271: copay (PR-3), deductible (PR-1), coinsurance (PR-2).
//   • Medicare: 2% sequestration (CO-253).
//   • Lines the scrubber warned about: missing modifier 25/26 or JZ/JW → CO-4;
//     Medicare clinic visit billed as 99213 instead of G0463 → CO-16 + M51.
//   • About 15% of first-time claims get a typical denial: CO-22 (other insurance),
//     CO-50 (medical necessity) or CO-97 (bundled).
//   • Appeals: CO-50 and CO-97 can be overturned; CO-4 / CO-22 need a corrected claim.
import type { ClaimType, EncounterType, PayerType } from "@/generated/prisma/enums";
import { isVisitCode, lineCodingProblems } from "../claims/scrubber";
import { mockEligibilityResponse, stableHash } from "../eligibility";
import type { CasAdjustment, RemitClaim, RemitLine } from "../x12/835";
import { filingIndicator } from "../x12/837";

export type MockPayerLine = {
  lineNumber: number;
  revenueCode: string | null;
  procedureCode: string | null;
  modifiers: string[];
  serviceDate: Date;
  units: number;
  chargeCents: number;
};

export type MockPayerClaim = {
  claimNumber: string;
  type: ClaimType;
  frequencyCode: string;
  encounterType: EncounterType;
  billTypeCode: string | null;
  placeOfServiceCode: string | null;
  statementFrom: Date;
  statementTo: Date;
  payer: { type: PayerType; ediPayerId: string };
  coverage: { memberId: string; planName: string | null; effectiveFrom: Date; effectiveTo: Date | null };
  patient: { firstName: string; lastName: string };
  lines: MockPayerLine[];
  /** How many times the payer has processed this claim already (for the payer claim number). */
  adjudicationCount: number;
};

/** Allowed amount as a share of billed charges, in thousandths. */
export function allowedPermille(payerType: PayerType, ediPayerId: string): number {
  switch (payerType) {
    case "MEDICARE":
      return 280;
    case "MEDICARE_ADVANTAGE":
      return 320;
    case "MEDICAID":
      return 220;
    case "TRICARE":
      return 300;
    case "WORKERS_COMP":
      return 650; // state fee schedule
    case "COMMERCIAL":
      return [450, 520, 580][stableHash(ediPayerId) % 3]; // each contract differs
  }
}

/** About 1 claim in 8 waits one more cycle after the payer accepts it ("in process"). */
export const isHeldForReview = (claimNumber: string) => stableHash(`${claimNumber}:hold`) % 8 === 0;

/**
 * About 1 claim in 25 comes back with the patient control number mangled
 * (leading zeros dropped), so it lands in the unmatched queue for a person.
 */
export function returnedControlNumber(claimNumber: string, firstTime: boolean): string {
  if (!firstTime || stableHash(`${claimNumber}:pcn`) % 25 !== 0) return claimNumber;
  return String(Number(claimNumber.replace(/\D/g, "")));
}

/** The payer's own claim number (ICN): year + day of year + our number + attempt. */
export function payerClaimNumber(claimNumber: string, attempt: number, paymentDate: Date): string {
  const start = Date.UTC(paymentDate.getUTCFullYear(), 0, 1);
  const dayOfYear = Math.floor((paymentDate.getTime() - start) / 86_400_000) + 1;
  return `${String(paymentDate.getUTCFullYear()).slice(2)}${String(dayOfYear).padStart(3, "0")}${claimNumber.replace(/\D/g, "").padStart(9, "0")}${String(attempt).padStart(2, "0")}`;
}

type Denial = { carc: string; rarc: string | null; lineNumbers: number[] | "ALL" };

/** The typical denial (if any) this payer gives a first-time claim. */
export function randomDenial(claim: Pick<MockPayerClaim, "claimNumber" | "lines" | "payer">): Denial | null {
  const roll = stableHash(`${claim.claimNumber}:denial`) % 100;
  const others = claim.lines.filter((line) => !isVisitCode(line.procedureCode));
  if (roll < 4 && (claim.payer.type === "COMMERCIAL" || claim.payer.type === "MEDICARE_ADVANTAGE")) {
    return { carc: "22", rarc: null, lineNumbers: "ALL" };
  }
  if (roll >= 4 && roll < 10 && others.length > 0) {
    const priciest = others.reduce((a, b) => (b.chargeCents > a.chargeCents ? b : a));
    return { carc: "50", rarc: "N115", lineNumbers: [priciest.lineNumber] };
  }
  if (roll >= 10 && roll < 15 && claim.lines.length >= 2 && others.length > 0) {
    const cheapest = others.reduce((a, b) => (b.chargeCents < a.chargeCents ? b : a));
    return { carc: "97", rarc: "M15", lineNumbers: [cheapest.lineNumber] };
  }
  return null;
}

export type AdjudicateOptions = {
  paymentDate: Date;
  /** Typical denials only hit first-time original claims, not corrected ones. */
  allowRandomDenials: boolean;
  /** Denial reasons overturned on appeal: those lines are paid this time. */
  overturned?: readonly string[];
};

/** What the payer pays for one claim, as an 835 CLP loop. */
export function adjudicate(claim: MockPayerClaim, options: AdjudicateOptions): RemitClaim {
  const institutional = claim.type === "INSTITUTIONAL";
  const overturned = new Set(options.overturned ?? []);
  const eligibility = mockEligibilityResponse({
    payerType: claim.payer.type,
    memberId: claim.coverage.memberId,
    planName: claim.coverage.planName,
    coverageActive: true,
    effectiveFrom: claim.coverage.effectiveFrom,
    effectiveTo: claim.coverage.effectiveTo,
    serviceDate: claim.statementFrom,
    serviceTypeCode: claim.encounterType === "EMERGENCY" ? "86" : "50",
  });

  // Line-by-line denials, most specific first.
  const deniedLines = new Map<number, { carc: string; rarc: string | null }>();
  const wholeClaim = (carc: string) => claim.lines.forEach((line) => deniedLines.set(line.lineNumber, { carc, rarc: null }));
  if (eligibility.status === "NOT_FOUND") wholeClaim("31");
  else if (eligibility.status === "INACTIVE") wholeClaim("27");
  else {
    for (const problem of lineCodingProblems({ type: claim.type, lines: claim.lines }, claim.payer.type)) {
      // A wrong code is a billing error (CARC 16 + RARC M51); a missing modifier is CARC 4.
      const wrongCode = problem.rule === "MEDICARE_USE_G0463";
      deniedLines.set(problem.lineNumber, { carc: wrongCode ? "16" : "4", rarc: wrongCode ? "M51" : null });
    }
    const denial = options.allowRandomDenials ? randomDenial(claim) : null;
    if (denial && !overturned.has(denial.carc)) {
      const numbers = denial.lineNumbers === "ALL" ? claim.lines.map((l) => l.lineNumber) : denial.lineNumbers;
      for (const n of numbers) if (!deniedLines.has(n)) deniedLines.set(n, { carc: denial.carc, rarc: denial.rarc });
    }
  }

  // Patient share: copay and deductible on the hospital claim (once per visit), coinsurance on everything.
  let copayLeft = institutional ? (eligibility.copayCents ?? 0) : 0;
  let deductibleLeft = institutional ? Math.max(0, (eligibility.deductibleCents ?? 0) - (eligibility.deductibleMetCents ?? 0)) : 0;
  const coinsurance = eligibility.coinsurancePercent ?? 0;
  const rate = allowedPermille(claim.payer.type, claim.payer.ediPayerId);

  const lines: RemitLine[] = claim.lines.map((line) => {
    const base = {
      procedureCode: line.procedureCode,
      modifiers: line.modifiers,
      revenueCode: institutional ? line.revenueCode : null,
      chargeCents: line.chargeCents,
      units: line.units,
      serviceDate: line.serviceDate,
      lineItemControl: String(line.lineNumber),
    };
    const denied = deniedLines.get(line.lineNumber);
    if (denied) {
      return {
        ...base,
        paidCents: 0,
        allowedCents: null,
        adjustments: [{ groupCode: "CO", reasonCode: denied.carc, amountCents: line.chargeCents }],
        remarkCodes: denied.rarc ? [denied.rarc] : [],
      };
    }
    const allowed = Math.round((line.chargeCents * rate) / 1000);
    const copay = Math.min(copayLeft, allowed);
    copayLeft -= copay;
    const deductible = Math.min(deductibleLeft, allowed - copay);
    deductibleLeft -= deductible;
    const coinsuranceCents = Math.round(((allowed - copay - deductible) * coinsurance) / 100);
    let paid = allowed - copay - deductible - coinsuranceCents;
    const sequestration = claim.payer.type === "MEDICARE" ? Math.round((paid * 2) / 100) : 0;
    paid -= sequestration;

    const adjustments: CasAdjustment[] = [
      { groupCode: "CO", reasonCode: "45", amountCents: line.chargeCents - allowed },
      { groupCode: "CO", reasonCode: "253", amountCents: sequestration },
      { groupCode: "PR", reasonCode: "3", amountCents: copay },
      { groupCode: "PR", reasonCode: "1", amountCents: deductible },
      { groupCode: "PR", reasonCode: "2", amountCents: coinsuranceCents },
    ].filter((a) => a.amountCents !== 0);
    return { ...base, paidCents: paid, allowedCents: allowed, adjustments, remarkCodes: [] };
  });

  const total = (pick: (line: RemitLine) => number) => lines.reduce((sum, line) => sum + pick(line), 0);
  const patientShare = total((line) => line.adjustments.filter((a) => a.groupCode === "PR").reduce((sum, a) => sum + a.amountCents, 0));
  const allDenied = deniedLines.size === claim.lines.length;

  return {
    patientControlNumber: returnedControlNumber(claim.claimNumber, claim.adjudicationCount === 0 && claim.frequencyCode === "1"),
    statusCode: allDenied ? "4" : "1",
    chargeCents: total((line) => line.chargeCents),
    paidCents: total((line) => line.paidCents),
    patientResponsibilityCents: patientShare,
    filingIndicator: filingIndicator(claim.payer.type, claim.type),
    payerClaimControlNumber: payerClaimNumber(claim.claimNumber, claim.adjudicationCount + 1, options.paymentDate),
    facilityCode: institutional ? (claim.billTypeCode ?? "0131").slice(1, 3) : claim.placeOfServiceCode,
    frequencyCode: claim.frequencyCode,
    patient: { lastName: claim.patient.lastName, firstName: claim.patient.firstName, memberId: claim.coverage.memberId },
    statementFrom: claim.statementFrom,
    statementTo: claim.statementTo,
    adjustments: [],
    remarkCodes: [],
    lines,
  };
}

const negate = (adjustments: readonly CasAdjustment[]) => adjustments.map((a) => ({ ...a, amountCents: -a.amountCents }));

/**
 * A payer takes back an earlier decision with a CLP02 = 22 loop: the same claim with every
 * amount negated. Sent before a corrected claim or an overturned appeal is paid.
 */
export function reversalOf(previous: RemitClaim, claimNumber: string): RemitClaim {
  return {
    ...previous,
    patientControlNumber: claimNumber,
    statusCode: "22",
    chargeCents: -previous.chargeCents,
    paidCents: -previous.paidCents,
    patientResponsibilityCents: -previous.patientResponsibilityCents,
    adjustments: negate(previous.adjustments),
    remarkCodes: [],
    lines: previous.lines.map((line) => ({
      ...line,
      chargeCents: -line.chargeCents,
      paidCents: -line.paidCents,
      allowedCents: line.allowedCents === null ? null : -line.allowedCents,
      adjustments: negate(line.adjustments),
      remarkCodes: [],
    })),
  };
}

/** Appeal outcome. Coding and coverage denials aren't changed on appeal: they need a corrected claim. */
export function appealDecision(claimNumber: string, deniedReasons: readonly string[]): { overturned: string[]; message: string } {
  const roll = stableHash(`${claimNumber}:appeal`);
  const overturned = deniedReasons.filter((carc) => (carc === "50" && roll % 3 !== 0) || (carc === "97" && roll % 2 === 0));
  if (overturned.length > 0) return { overturned, message: "Appeal approved: the payer reprocessed the claim." };
  if (deniedReasons.some((carc) => ["4", "16", "22", "27", "31", "197"].includes(carc))) {
    return { overturned, message: "Appeal not accepted: this denial needs a corrected (replacement) claim." };
  }
  return { overturned, message: "Appeal denied: the payer upheld its decision." };
}
