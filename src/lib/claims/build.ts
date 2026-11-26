// Turns a coded encounter into claim drafts. Pure function: no database, easy to test.
//
//   Hospital (facility) lines     → one 837I / UB-04
//   Doctor (professional) lines   → one 837P / CMS-1500 per rendering doctor
import type { ChargeType, ClaimType, EncounterType } from "@/generated/prisma/enums";
import { MAX_PROFESSIONAL_DIAGNOSES } from "../coding";

/** UB-04 FL 4: 0 + 1 hospital + 3 outpatient + 1 admit-through-discharge claim. */
export const OUTPATIENT_HOSPITAL_BILL_TYPE = "0131";
/** CMS place of service: 23 emergency room (hospital), 22 on-campus outpatient hospital. */
export const PLACE_OF_SERVICE = { EMERGENCY: "23", OUTPATIENT: "22" } as const satisfies Record<EncounterType, string>;
/** An 837P claim holds at most 50 service lines. */
export const MAX_PROFESSIONAL_LINES = 50;

export type BuildCharge = {
  id: string;
  chargeType: ChargeType;
  revenueCode: string | null;
  procedureCode: string | null;
  modifiers: string[];
  serviceDate: Date;
  quantity: number;
  totalCents: number;
  reversesChargeId: string | null;
  renderingProviderId: string | null;
};

export type BuildInput = {
  encounterType: EncounterType;
  serviceWindow: { from: Date; to: Date };
  diagnosisCodes: string[];
  charges: BuildCharge[];
};

export type LineDraft = {
  lineNumber: number;
  chargeId: string;
  revenueCode: string | null;
  procedureCode: string | null;
  modifiers: string[];
  serviceDate: Date;
  units: number;
  chargeCents: number;
  diagnosisPointers: number[];
};

export type ClaimDraft = {
  type: ClaimType;
  billTypeCode: string | null;
  placeOfServiceCode: string | null;
  renderingProviderId: string | null;
  statementFrom: Date;
  statementTo: Date;
  totalChargeCents: number;
  diagnosisCodes: string[];
  lines: LineDraft[];
};

/** Lines that still count: a reversed line and its reversal cancel each other out. */
export function billableCharges(charges: readonly BuildCharge[]): BuildCharge[] {
  const reversed = new Set(charges.map((c) => c.reversesChargeId).filter(Boolean));
  return charges.filter((c) => !c.reversesChargeId && !reversed.has(c.id));
}

const byDate = (a: { serviceDate: Date }, b: { serviceDate: Date }) => a.serviceDate.getTime() - b.serviceDate.getTime();

function toLines(charges: BuildCharge[], pointers: number[]): LineDraft[] {
  return charges.map((c, index) => ({
    lineNumber: index + 1,
    chargeId: c.id,
    revenueCode: c.revenueCode,
    procedureCode: c.procedureCode,
    modifiers: c.modifiers,
    serviceDate: c.serviceDate,
    units: c.quantity,
    chargeCents: c.totalCents,
    diagnosisPointers: pointers,
  }));
}

const total = (lines: LineDraft[]) => lines.reduce((sum, line) => sum + line.chargeCents, 0);

export function buildClaimDrafts(input: BuildInput): ClaimDraft[] {
  const charges = billableCharges(input.charges);
  const drafts: ClaimDraft[] = [];

  // Facility claim. UB-04 lines are listed in revenue code order (FL 42).
  const facility = charges
    .filter((c) => c.chargeType === "FACILITY")
    .sort((a, b) => (a.revenueCode ?? "").localeCompare(b.revenueCode ?? "") || byDate(a, b));
  if (facility.length > 0) {
    const lines = toLines(facility, []);
    drafts.push({
      type: "INSTITUTIONAL",
      billTypeCode: OUTPATIENT_HOSPITAL_BILL_TYPE,
      placeOfServiceCode: null,
      renderingProviderId: null,
      statementFrom: input.serviceWindow.from,
      statementTo: input.serviceWindow.to,
      totalChargeCents: total(lines),
      diagnosisCodes: input.diagnosisCodes,
      lines,
    });
  }

  // Professional claims: one per doctor. The 837P carries 12 diagnoses; each line
  // points at up to 4 of them (principal first).
  const diagnosisCodes = input.diagnosisCodes.slice(0, MAX_PROFESSIONAL_DIAGNOSES);
  const pointers = diagnosisCodes.slice(0, 4).map((_, i) => i + 1);
  const byDoctor = Map.groupBy(
    charges.filter((c) => c.chargeType === "PROFESSIONAL" && c.renderingProviderId),
    (c) => c.renderingProviderId as string,
  );
  for (const [renderingProviderId, doctorCharges] of byDoctor) {
    const lines = toLines(doctorCharges.sort(byDate), pointers);
    drafts.push({
      type: "PROFESSIONAL",
      billTypeCode: null,
      placeOfServiceCode: PLACE_OF_SERVICE[input.encounterType],
      renderingProviderId,
      statementFrom: lines[0].serviceDate,
      statementTo: lines[lines.length - 1].serviceDate,
      totalChargeCents: total(lines),
      diagnosisCodes,
      lines,
    });
  }
  return drafts;
}
