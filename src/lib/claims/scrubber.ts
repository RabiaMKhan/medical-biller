// Claim scrubber: the checks a billing office runs before a claim leaves the building.
// ERROR blocks submission; WARNING asks the biller to look but doesn't block.
// Pure function, so every rule has a unit test.
import type { AdministrativeSex, ClaimType, EditSeverity, PayerType } from "@/generated/prisma/enums";
import { ICD10_PATTERN, isExternalCauseCode } from "../coding";
import { addDays, isWithinDates } from "../dates";
import { formatDateOnly } from "../format";
import { isValidMbi, isValidNpi } from "../identifiers";
import { MAX_PROFESSIONAL_LINES } from "./build";

export type ScrubLine = {
  lineNumber: number;
  revenueCode: string | null;
  procedureCode: string | null;
  modifiers: string[];
  serviceDate: Date;
  units: number;
  chargeCents: number;
};

export type ScrubInput = {
  today: Date; // hospital date
  claim: {
    type: ClaimType;
    totalChargeCents: number;
    diagnosisCodes: string[];
    statementFrom: Date;
    statementTo: Date;
    priorAuthNumber: string | null;
    lines: ScrubLine[];
    frequencyCode?: string; // 7 = replacement
    originalReference?: string | null; // payer's claim number of the claim being replaced
  };
  admissionTypeCode: string; // UB-04 FL 14: 1 = emergency
  patient: {
    firstName: string;
    lastName: string;
    dateOfBirth: Date | null;
    sex: AdministrativeSex;
    addressLine1: string;
    city: string;
    state: string;
    zip: string;
  };
  coverage: { memberId: string; effectiveFrom: Date; effectiveTo: Date | null };
  payer: { type: PayerType; requiresPriorAuth: boolean; timelyFilingDays: number };
  billingNpi: string;
  attendingNpi: string;
  renderingNpi: string | null;
};

export type ScrubFinding = { rule: string; severity: EditSeverity; message: string; lineNumber?: number };

const DAY_MS = 24 * 60 * 60 * 1000;
export const TIMELY_FILING_WARNING_DAYS = 15;

const cpt = (code: string | null) => (code && /^\d{5}$/.test(code) ? Number(code) : null);
const isEvaluationAndManagement = (code: string | null) => {
  const n = cpt(code);
  return n !== null && ((n >= 99281 && n <= 99285) || (n >= 99202 && n <= 99215));
};
/** Blood draws sit in the surgery range but have no global period, so they don't need modifier 25 on the visit. */
const NO_GLOBAL_PERIOD = new Set(["36410", "36415", "36416"]);
const isSurgicalProcedure = (code: string | null) => {
  const n = cpt(code);
  return n !== null && n >= 10000 && n <= 69999 && !NO_GLOBAL_PERIOD.has(code ?? "");
};
const isRadiology = (code: string | null) => {
  const n = cpt(code);
  return n !== null && n >= 70010 && n <= 79999;
};
/** CT (revenue code 035x) and MRI (061x) often need prior auth with commercial plans. */
const isAdvancedImaging = (line: ScrubLine) =>
  /^035\d$|^061\d$/.test(line.revenueCode ?? "") || ["70450", "74177", "70551", "72148"].includes(line.procedureCode ?? "");

export function scrubClaim(input: ScrubInput): ScrubFinding[] {
  const findings: ScrubFinding[] = [];
  const error = (rule: string, message: string, lineNumber?: number) =>
    findings.push({ rule, severity: "ERROR", message, lineNumber });
  const warning = (rule: string, message: string, lineNumber?: number) =>
    findings.push({ rule, severity: "WARNING", message, lineNumber });

  const { claim, patient, coverage, payer } = input;
  const institutional = claim.type === "INSTITUTIONAL";
  const medicare = payer.type === "MEDICARE";

  // ── Patient ──
  const missing = [
    !patient.firstName && "first name",
    !patient.lastName && "last name",
    !patient.dateOfBirth && "date of birth",
    !patient.addressLine1 && "street address",
    !patient.city && "city",
    !patient.state && "state",
    !patient.zip && "ZIP code",
  ].filter(Boolean);
  if (missing.length > 0) error("PATIENT_DEMOGRAPHICS", `Patient record is missing: ${missing.join(", ")}.`);
  if (patient.sex === "U") warning("PATIENT_SEX_UNKNOWN", "Patient sex is Unknown. Many payers reject claims without F or M.");

  // ── Coverage ──
  if (!coverage.memberId.trim()) error("MEMBER_ID_MISSING", "The coverage has no member ID.");
  if (!isWithinDates(claim.statementFrom, coverage.effectiveFrom, coverage.effectiveTo)) {
    error("COVERAGE_NOT_ACTIVE", `The coverage isn't in force on the date of service (${formatDateOnly(claim.statementFrom)}).`);
  }
  if (medicare && !isValidMbi(coverage.memberId)) {
    error("MEDICARE_MBI_INVALID", "The Medicare member ID isn't a valid MBI (11 characters, for example 1EG4TE5MK73).");
  }

  // ── Diagnoses ──
  const [principal] = claim.diagnosisCodes;
  if (!principal) error("PRINCIPAL_DX_MISSING", "There is no principal diagnosis.");
  else if (isExternalCauseCode(principal)) {
    error("PRINCIPAL_DX_EXTERNAL_CAUSE", "An external cause code (V00–Y99) can't be the principal diagnosis.");
  }
  for (const code of claim.diagnosisCodes) {
    if (!ICD10_PATTERN.test(code)) error("DX_INVALID", `${code} isn't a valid ICD-10-CM code.`);
  }

  // ── Providers ──
  if (!isValidNpi(input.billingNpi)) error("BILLING_NPI_INVALID", "The billing provider NPI fails the check-digit test.");
  if (institutional && !isValidNpi(input.attendingNpi)) error("ATTENDING_NPI_INVALID", "The attending provider NPI fails the check-digit test.");
  if (!institutional && !(input.renderingNpi && isValidNpi(input.renderingNpi))) {
    error("RENDERING_NPI_INVALID", "The rendering provider NPI is missing or fails the check-digit test.");
  }

  // ── Lines ──
  if (claim.lines.length === 0) error("NO_LINES", "The claim has no service lines.");
  if (!institutional && claim.lines.length > MAX_PROFESSIONAL_LINES) {
    error("TOO_MANY_LINES", `An 837P holds ${MAX_PROFESSIONAL_LINES} lines; this claim has ${claim.lines.length}.`);
  }
  const lineTotal = claim.lines.reduce((sum, line) => sum + line.chargeCents, 0);
  if (lineTotal !== claim.totalChargeCents) error("TOTAL_MISMATCH", "The claim total doesn't equal the sum of its lines.");

  for (const line of claim.lines) {
    const n = line.lineNumber;
    if (institutional && !line.revenueCode) error("LINE_REVENUE_CODE_MISSING", "Facility line has no revenue code.", n);
    if (!institutional && !line.procedureCode) error("LINE_CPT_MISSING", "Professional line has no CPT/HCPCS code.", n);
    if (institutional && !line.procedureCode && !line.revenueCode?.startsWith("025")) {
      warning("LINE_HCPCS_MISSING", "Most outpatient revenue codes need a CPT/HCPCS code.", n);
    }
    if (line.serviceDate > input.today) error("SERVICE_DATE_FUTURE", "Service date is in the future.", n);
    if (!isWithinDates(line.serviceDate, claim.statementFrom, claim.statementTo)) {
      error("SERVICE_DATE_OUTSIDE_VISIT", "Service date is outside the claim's statement period.", n);
    }
  }
  // Coding edits: warnings here, because the coder may be right. Payers deny these lines (CARC 4).
  for (const problem of lineCodingProblems(claim, payer.type)) warning(problem.rule, problem.message, problem.lineNumber);

  // ── Replacement claims ──
  if (claim.frequencyCode === "7" && !claim.originalReference) {
    error("REPLACEMENT_REFERENCE_MISSING", "A replacement claim needs the payer's claim number of the original (REF*F8).");
  }

  // ── Prior authorization (emergencies are exempt) ──
  const emergency = input.admissionTypeCode === "1";
  if (payer.requiresPriorAuth && !emergency && !claim.priorAuthNumber && claim.lines.some(isAdvancedImaging)) {
    error("PRIOR_AUTH_MISSING", "This payer needs a prior authorization number for advanced imaging.");
  }

  // ── Timely filing ──
  const deadline = addDays(claim.statementFrom, payer.timelyFilingDays);
  const daysLeft = Math.round((deadline.getTime() - input.today.getTime()) / DAY_MS);
  if (daysLeft < 0) {
    error("TIMELY_FILING_EXPIRED", `Past the payer's ${payer.timelyFilingDays}-day filing limit (deadline was ${formatDateOnly(deadline)}).`);
  } else if (daysLeft < TIMELY_FILING_WARNING_DAYS) {
    warning("TIMELY_FILING_SOON", `Only ${daysLeft} days left to file (deadline ${formatDateOnly(deadline)}).`);
  }

  return findings;
}

export const hasErrors = (findings: readonly ScrubFinding[]) => findings.some((f) => f.severity === "ERROR");

export type CodingProblem = { rule: string; message: string; lineNumber: number };

/**
 * Modifier and code edits on service lines. The scrubber shows them as warnings;
 * the demo payer denies the line with CARC 4 when they are still there.
 */
export function lineCodingProblems(
  claim: { type: ClaimType; lines: readonly Pick<ScrubLine, "lineNumber" | "procedureCode" | "modifiers">[] },
  payerType: PayerType,
): CodingProblem[] {
  const problems: CodingProblem[] = [];
  const institutional = claim.type === "INSTITUTIONAL";
  const medicare = payerType === "MEDICARE";
  const hasProcedure = claim.lines.some((line) => isSurgicalProcedure(line.procedureCode));
  for (const line of claim.lines) {
    const add = (rule: string, message: string) => problems.push({ rule, message, lineNumber: line.lineNumber });
    if (isEvaluationAndManagement(line.procedureCode) && hasProcedure && !line.modifiers.includes("25")) {
      add("MODIFIER_25_MISSING", "E/M billed with a procedure on the same claim usually needs modifier 25.");
    }
    if (!institutional && isRadiology(line.procedureCode) && !line.modifiers.includes("26") && !line.modifiers.includes("TC")) {
      add("MODIFIER_26_MISSING", "A doctor's imaging read needs modifier 26 when the hospital bills the technical part.");
    }
    if (medicare && /^J\d{4}$/.test(line.procedureCode ?? "") && !line.modifiers.some((m) => m === "JZ" || m === "JW")) {
      add("MEDICARE_JZ_JW", "Medicare requires JZ (no waste) or JW (waste) on drugs from single-dose containers.");
    }
    if (medicare && institutional && /^992(0[2-5]|1[1-5])$/.test(line.procedureCode ?? "")) {
      add("MEDICARE_USE_G0463", "Medicare pays hospital outpatient clinic visits under HCPCS G0463, not 99202–99215.");
    }
  }
  return problems;
}

/** E/M visit codes (ED and office/clinic, plus Medicare's G0463 clinic visit). */
export const isVisitCode = (code: string | null) => isEvaluationAndManagement(code) || code === "G0463";
