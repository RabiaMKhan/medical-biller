// Coding and charge rules. Pure functions, used by the server actions, the coding
// workspace and the tests (and later by the claim scrubber).
import type { EncounterStatus } from "@/generated/prisma/enums";
import { formatCents } from "./money";

/** The facility claim (837I) holds 25 diagnoses; the professional claim (837P) holds 12. */
export const MAX_FACILITY_DIAGNOSES = 25;
export const MAX_PROFESSIONAL_DIAGNOSES = 12;
export const MAX_MODIFIERS = 4;
export const MAX_UNITS = 999;
/** Charge totals are stored as 32-bit integers (cents): about $21 million per line. */
export const MAX_LINE_TOTAL_CENTS = 2_147_483_647;

// ── ICD-10-CM ───────────────────────────────────────

/** Letter, digit, then 1 to 5 letters or digits, stored without the dot: R079, S93401A. */
export const ICD10_PATTERN = /^[A-Z][0-9][0-9A-Z]{1,5}$/;

/** "r07.9 " → "R079" */
export function normalizeIcd10(input: string): string {
  return input.trim().toUpperCase().replace(".", "");
}

/**
 * External cause codes (chapter 20, V00–Y99) say how an injury happened, for example
 * "fall on same level". They are always secondary and can never be listed first.
 */
export function isExternalCauseCode(code: string): boolean {
  return /^[V-Y]/.test(code.toUpperCase());
}

// ── Modifiers ───────────────────────────────────────

export type ParsedModifiers = { ok: true; modifiers: string[] } | { ok: false; message: string };

/** "25, 59 lt" → ["25", "59", "LT"]. Modifiers are 2 letters or digits, at most 4 per line. */
export function parseModifiers(input: string): ParsedModifiers {
  const modifiers = input
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((m) => m.toUpperCase());
  if (modifiers.some((m) => !/^[A-Z0-9]{2}$/.test(m))) {
    return { ok: false, message: "Modifiers are 2 letters or digits, for example 25 or LT" };
  }
  if (modifiers.length > MAX_MODIFIERS) return { ok: false, message: `Use ${MAX_MODIFIERS} modifiers or fewer` };
  if (new Set(modifiers).size !== modifiers.length) return { ok: false, message: "Each modifier only once" };
  return { ok: true, modifiers };
}

// ── Workflow ────────────────────────────────────────

/** Charges can drop while the patient is still in the department and until coding is done. */
export const canCaptureCharges = (status: EncounterStatus) => status === "ARRIVED" || status === "DISCHARGED";
/** Diagnoses are coded after discharge, from the finished documentation. */
export const canEditDiagnoses = (status: EncounterStatus) => status === "DISCHARGED";

// ── Charges ─────────────────────────────────────────

type LineForTotals = { revenueCode: string | null; quantity: number; totalCents: number };

/** UB-04 style summary of the facility lines: one row per revenue code (FL 42), with units (FL 46) and total (FL 47). */
export function summarizeByRevenueCode(lines: readonly LineForTotals[]) {
  const byCode = new Map<string, { revenueCode: string; units: number; totalCents: number }>();
  for (const line of lines) {
    if (!line.revenueCode) continue; // professional lines have no revenue code
    const row = byCode.get(line.revenueCode) ?? { revenueCode: line.revenueCode, units: 0, totalCents: 0 };
    row.units += line.quantity;
    row.totalCents += line.totalCents;
    byCode.set(line.revenueCode, row);
  }
  return [...byCode.values()].filter((row) => row.units !== 0).sort((a, b) => a.revenueCode.localeCompare(b.revenueCode));
}

// ── Ready to complete coding? ───────────────────────

export type CodingCheck = { label: string; passed: boolean };

/**
 * The checks a coder must pass before an encounter moves to billing. The server runs
 * the same function again when "Complete coding" is clicked.
 */
export function codingChecklist(input: {
  diagnosisCodes: readonly string[];
  charges: readonly { totalCents: number; serviceDate: Date }[];
  serviceWindow: { from: Date; to: Date };
}): CodingCheck[] {
  const [principal] = input.diagnosisCodes;
  const netCents = input.charges.reduce((sum, line) => sum + line.totalCents, 0);
  const { from, to } = input.serviceWindow;
  const datesInVisit = input.charges.every((line) => line.serviceDate >= from && line.serviceDate <= to);

  return [
    { label: "Principal diagnosis entered", passed: Boolean(principal) },
    {
      label: "Principal diagnosis is not an external cause code (V00–Y99)",
      passed: Boolean(principal) && !isExternalCauseCode(principal),
    },
    { label: `No more than ${MAX_FACILITY_DIAGNOSES} diagnoses`, passed: input.diagnosisCodes.length <= MAX_FACILITY_DIAGNOSES },
    {
      label: `Charges posted and the account total is above $0 (now ${formatCents(netCents)})`,
      passed: input.charges.length > 0 && netCents > 0,
    },
    { label: "Every service date falls within the visit", passed: datesInVisit },
  ];
}

export const allPassed = (checks: readonly CodingCheck[]) => checks.every((check) => check.passed);
