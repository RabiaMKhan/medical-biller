import { day, NPI, scrubInput } from "./fixtures";
import { hasErrors, scrubClaim, type ScrubInput } from "./scrubber";

const rules = (input: ScrubInput) => scrubClaim(input).map((f) => `${f.severity}:${f.rule}`);
const base = scrubInput();
const withLines = (lines: ScrubInput["claim"]["lines"], extra: Partial<ScrubInput["claim"]> = {}) => ({
  ...base.claim,
  lines,
  totalChargeCents: lines.reduce((sum, l) => sum + l.chargeCents, 0),
  ...extra,
});
const line = (overrides: Partial<ScrubInput["claim"]["lines"][number]>) => ({ ...base.claim.lines[0], ...overrides });

describe("scrubClaim", () => {
  it("passes a clean claim", () => {
    expect(scrubClaim(base)).toEqual([]);
  });

  it("blocks claims when coverage wasn't in force or the member ID is wrong", () => {
    expect(rules(scrubInput({ coverage: { ...base.coverage, effectiveTo: day("2026-10-31") } }))).toContain("ERROR:COVERAGE_NOT_ACTIVE");
    expect(rules(scrubInput({ payer: { ...base.payer, type: "MEDICARE" } }))).toContain("ERROR:MEDICARE_MBI_INVALID");
    expect(rules(scrubInput({ coverage: { ...base.coverage, memberId: " " } }))).toContain("ERROR:MEMBER_ID_MISSING");
  });

  it("checks diagnoses and NPIs", () => {
    expect(rules(scrubInput({ claim: { ...base.claim, diagnosisCodes: [] } }))).toContain("ERROR:PRINCIPAL_DX_MISSING");
    expect(rules(scrubInput({ claim: { ...base.claim, diagnosisCodes: ["W19XXXA"] } }))).toContain("ERROR:PRINCIPAL_DX_EXTERNAL_CAUSE");
    expect(rules(scrubInput({ attendingNpi: "1234567890" }))).toContain("ERROR:ATTENDING_NPI_INVALID");
    const professional = scrubInput({ claim: { ...base.claim, type: "PROFESSIONAL" }, renderingNpi: null });
    expect(rules(professional)).toContain("ERROR:RENDERING_NPI_INVALID");
  });

  it("checks totals and service dates", () => {
    expect(rules(scrubInput({ claim: { ...base.claim, totalChargeCents: 1 } }))).toContain("ERROR:TOTAL_MISMATCH");
    expect(rules(scrubInput({ claim: withLines([line({ serviceDate: day("2026-11-22") })]) }))).toContain("ERROR:SERVICE_DATE_OUTSIDE_VISIT");
    expect(rules(scrubInput({ today: day("2026-11-19") }))).toContain("ERROR:SERVICE_DATE_FUTURE");
  });

  it("enforces timely filing: error when expired, warning in the last 15 days", () => {
    expect(rules(scrubInput({ payer: { ...base.payer, timelyFilingDays: 3 } }))).toContain("ERROR:TIMELY_FILING_EXPIRED");
    expect(rules(scrubInput({ payer: { ...base.payer, timelyFilingDays: 10 } }))).toContain("WARNING:TIMELY_FILING_SOON");
  });

  it("asks for prior auth on scheduled advanced imaging, but never for emergencies", () => {
    const ct = withLines([line({ revenueCode: "0350", procedureCode: "70450", chargeCents: 245_000 })]);
    const scheduled = scrubInput({ claim: ct, admissionTypeCode: "3", payer: { ...base.payer, requiresPriorAuth: true } });
    expect(rules(scheduled)).toContain("ERROR:PRIOR_AUTH_MISSING");
    expect(rules({ ...scheduled, admissionTypeCode: "1" })).not.toContain("ERROR:PRIOR_AUTH_MISSING");
    expect(rules({ ...scheduled, claim: { ...ct, priorAuthNumber: "PA123" } })).not.toContain("ERROR:PRIOR_AUTH_MISSING");
  });

  it("warns about modifier 25 on an E/M billed with a procedure", () => {
    const lines = [line({}), line({ lineNumber: 2, procedureCode: "12002", chargeCents: 78_000 })];
    expect(rules(scrubInput({ claim: withLines(lines) }))).toContain("WARNING:MODIFIER_25_MISSING");
    const fixed = [line({ modifiers: ["25"] }), lines[1]];
    expect(rules(scrubInput({ claim: withLines(fixed) }))).not.toContain("WARNING:MODIFIER_25_MISSING");
  });

  it("doesn't ask for modifier 25 when the only other service is a blood draw", () => {
    const lines = [line({}), line({ lineNumber: 2, revenueCode: "0300", procedureCode: "36415", chargeCents: 3_500 })];
    expect(rules(scrubInput({ claim: withLines(lines) }))).not.toContain("WARNING:MODIFIER_25_MISSING");
  });

  it("warns about a doctor's imaging read without modifier 26", () => {
    const read = withLines([line({ revenueCode: null, procedureCode: "71046", chargeCents: 6_500 })], { type: "PROFESSIONAL" });
    expect(rules(scrubInput({ claim: read, renderingNpi: NPI.radiologist }))).toContain("WARNING:MODIFIER_26_MISSING");
  });

  it("applies Medicare-only warnings: JZ/JW on drugs and G0463 for clinic visits", () => {
    const medicare = {
      payer: { ...base.payer, type: "MEDICARE" as const },
      coverage: { ...base.coverage, memberId: "1EG4TE5MK73" },
    };
    const drug = withLines([line({ revenueCode: "0636", procedureCode: "J2405", units: 4, chargeCents: 4_800 })]);
    expect(rules(scrubInput({ ...medicare, claim: drug }))).toContain("WARNING:MEDICARE_JZ_JW");
    const clinic = withLines([line({ revenueCode: "0510", procedureCode: "99213", chargeCents: 21_000 })]);
    expect(rules(scrubInput({ ...medicare, claim: clinic }))).toContain("WARNING:MEDICARE_USE_G0463");
  });

  it("treats warnings as non-blocking", () => {
    const findings = scrubClaim(scrubInput({ patient: { ...base.patient, sex: "U" } }));
    expect(findings.map((f) => f.rule)).toEqual(["PATIENT_SEX_UNKNOWN"]);
    expect(hasErrors(findings)).toBe(false);
  });
});
