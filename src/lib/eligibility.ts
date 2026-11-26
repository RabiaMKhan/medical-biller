// Mock payer for X12 270/271 eligibility checks.
// A real system sends a 270 inquiry through a clearinghouse and parses the 271 reply.
// Here a pure function plays the payer, so results are realistic and repeatable:
// the same member always gets the same benefits.
//
// Demo triggers: a Medicare member ID that isn't a valid MBI → AAA 72,
// any member ID ending in 000 → AAA 75 (subscriber not found).
import type { EligibilityStatus, PayerType } from "@/generated/prisma/enums";
import { isWithinDates } from "./dates";
import { isValidMbi } from "./identifiers";

export type EligibilityRequest = {
  payerType: PayerType;
  memberId: string;
  planName: string | null;
  coverageActive: boolean;
  effectiveFrom: Date;
  effectiveTo: Date | null;
  serviceDate: Date;
  /** X12 service type code: 30 plan coverage, 50 hospital outpatient, 86 emergency. */
  serviceTypeCode: string;
};

type Benefits = {
  planName: string | null;
  copayCents: number | null;
  coinsurancePercent: number | null;
  deductibleCents: number | null;
  deductibleMetCents: number | null;
  outOfPocketMaxCents: number | null;
  outOfPocketMetCents: number | null;
};

export type EligibilityResponse = Benefits & {
  status: EligibilityStatus;
  rejectReasonCode: string | null;
  message: string;
};

const NO_BENEFITS: Benefits = {
  planName: null,
  copayCents: null,
  coinsurancePercent: null,
  deductibleCents: null,
  deductibleMetCents: null,
  outOfPocketMaxCents: null,
  outOfPocketMetCents: null,
};

/** FNV-1a hash: stable across runs, so mock benefits never change for a member. */
export function stableHash(text: string): number {
  let hash = 0x811c9dc5;
  for (const char of text) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

const wholeDollars = (cents: number) => Math.round(cents / 100) * 100;

type PlanDesign = Omit<Benefits, "deductibleMetCents" | "outOfPocketMetCents">;

/** Typical plan designs per payer type (made-up amounts). */
function planDesign(payerType: PayerType, hash: number, emergency: boolean, planName: string | null): PlanDesign {
  const choose = <T>(options: readonly T[]) => options[hash % options.length];
  switch (payerType) {
    case "MEDICARE":
      // Original Medicare Part B: yearly deductible, then 20%, and no out-of-pocket limit.
      return { planName: planName ?? "Medicare Part B", copayCents: null, coinsurancePercent: 20, deductibleCents: 28_300, outOfPocketMaxCents: null };
    case "MEDICARE_ADVANTAGE":
      return { planName: planName ?? "Medicare Advantage HMO", copayCents: emergency ? 12_000 : 5_000, coinsurancePercent: 0, deductibleCents: 0, outOfPocketMaxCents: choose([450_000, 670_000]) };
    case "MEDICAID":
      return { planName: planName ?? "Medicaid", copayCents: emergency ? 0 : 400, coinsurancePercent: 0, deductibleCents: 0, outOfPocketMaxCents: null };
    case "TRICARE":
      return { planName: planName ?? "TRICARE Prime", copayCents: 0, coinsurancePercent: 0, deductibleCents: 0, outOfPocketMaxCents: 100_000 };
    case "WORKERS_COMP":
      // Work injuries: the employer's carrier pays, the patient owes nothing.
      return { planName: planName ?? "Workers' compensation", copayCents: 0, coinsurancePercent: 0, deductibleCents: 0, outOfPocketMaxCents: null };
    case "COMMERCIAL":
      return {
        planName,
        copayCents: emergency ? 25_000 : 4_000,
        coinsurancePercent: choose([20, 30]),
        deductibleCents: choose([150_000, 300_000, 500_000]),
        outOfPocketMaxCents: choose([600_000, 800_000, 920_000]),
      };
  }
}

export function mockEligibilityResponse(request: EligibilityRequest): EligibilityResponse {
  const reject = (code: "72" | "75", message: string): EligibilityResponse => ({
    status: "NOT_FOUND",
    rejectReasonCode: code,
    message,
    ...NO_BENEFITS,
  });

  if (request.payerType === "MEDICARE" && !isValidMbi(request.memberId)) {
    return reject("72", "The member ID is not a valid Medicare Beneficiary Identifier (MBI).");
  }
  if (request.memberId.endsWith("000")) {
    return reject("75", "The payer has no subscriber with this member ID.");
  }
  if (!request.coverageActive || !isWithinDates(request.serviceDate, request.effectiveFrom, request.effectiveTo)) {
    return {
      status: "INACTIVE",
      rejectReasonCode: null,
      message: "Coverage is not active on the date of service.",
      ...NO_BENEFITS,
    };
  }

  // Same member + same year → same numbers. How much of the deductible is met varies by member.
  const hash = stableHash(`${request.memberId}:${request.serviceDate.getUTCFullYear()}`);
  const shareMet = (hash % 1000) / 1000;
  const design = planDesign(request.payerType, hash, request.serviceTypeCode === "86", request.planName);

  const deductibleMetCents = design.deductibleCents === null ? null : wholeDollars(design.deductibleCents * shareMet);
  const outOfPocketMetCents =
    design.outOfPocketMaxCents === null
      ? null
      : Math.min(design.outOfPocketMaxCents, (deductibleMetCents ?? 0) + wholeDollars(((hash >>> 10) % 60) * 1_000));

  return {
    status: "ACTIVE",
    rejectReasonCode: null,
    message:
      request.payerType === "WORKERS_COMP"
        ? "Active. Work-related injuries only: no patient cost share."
        : "Coverage is active on the date of service.",
    ...design,
    deductibleMetCents,
    outOfPocketMetCents,
  };
}
