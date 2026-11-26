import {
  allPassed,
  canCaptureCharges,
  canEditDiagnoses,
  codingChecklist,
  isExternalCauseCode,
  normalizeIcd10,
  parseModifiers,
  summarizeByRevenueCode,
} from "./coding";
import { chargeSchema, diagnosisListSchema, priceChangeSchema } from "./validation/coding";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe("ICD-10-CM helpers", () => {
  it("normalizes typed codes to the stored form", () => {
    expect(normalizeIcd10(" r07.9 ")).toBe("R079");
    expect(normalizeIcd10("S93.401A")).toBe("S93401A");
  });

  it("recognizes external cause codes (V00–Y99)", () => {
    expect(isExternalCauseCode("W19XXXA")).toBe(true);
    expect(isExternalCauseCode("V4352XA")).toBe(true);
    expect(isExternalCauseCode("S93401A")).toBe(false);
    expect(isExternalCauseCode("R079")).toBe(false);
  });
});

describe("parseModifiers", () => {
  it("accepts up to 4 two-character modifiers in any separator", () => {
    expect(parseModifiers("25, 59 lt")).toEqual({ ok: true, modifiers: ["25", "59", "LT"] });
    expect(parseModifiers("")).toEqual({ ok: true, modifiers: [] });
  });

  it("rejects bad, duplicate or too many modifiers", () => {
    expect(parseModifiers("255").ok).toBe(false);
    expect(parseModifiers("25 25").ok).toBe(false);
    expect(parseModifiers("25 59 LT RT 76").ok).toBe(false);
  });
});

describe("workflow locks", () => {
  it("allows charges until coding is done, and diagnoses only after discharge", () => {
    expect(canCaptureCharges("ARRIVED")).toBe(true);
    expect(canCaptureCharges("DISCHARGED")).toBe(true);
    expect(canCaptureCharges("CODED")).toBe(false);
    expect(canEditDiagnoses("ARRIVED")).toBe(false);
    expect(canEditDiagnoses("DISCHARGED")).toBe(true);
    expect(canEditDiagnoses("BILLED")).toBe(false);
  });
});

describe("summarizeByRevenueCode", () => {
  it("adds lines per revenue code and drops codes that a reversal cancelled out", () => {
    const summary = summarizeByRevenueCode([
      { revenueCode: "0450", quantity: 1, totalCents: 115_000 },
      { revenueCode: "0301", quantity: 1, totalCents: 16_000 },
      { revenueCode: "0301", quantity: 1, totalCents: 14_000 },
      { revenueCode: "0320", quantity: 1, totalCents: 42_000 },
      { revenueCode: "0320", quantity: -1, totalCents: -42_000 }, // reversal
    ]);
    expect(summary).toEqual([
      { revenueCode: "0301", units: 2, totalCents: 30_000 },
      { revenueCode: "0450", units: 1, totalCents: 115_000 },
    ]);
  });
});

describe("codingChecklist", () => {
  const window = { from: day("2026-11-20"), to: day("2026-11-21") };
  const charge = { totalCents: 115_000, serviceDate: day("2026-11-20") };

  it("passes a complete encounter", () => {
    const checks = codingChecklist({ diagnosisCodes: ["S93401A", "W010XXA"], charges: [charge], serviceWindow: window });
    expect(allPassed(checks)).toBe(true);
  });

  it("fails without a principal diagnosis or charges", () => {
    const checks = codingChecklist({ diagnosisCodes: [], charges: [], serviceWindow: window });
    expect(checks.filter((c) => !c.passed).length).toBeGreaterThanOrEqual(3);
  });

  it("fails when an external cause code is listed first", () => {
    const checks = codingChecklist({ diagnosisCodes: ["W19XXXA", "S0990XA"], charges: [charge], serviceWindow: window });
    expect(checks.find((c) => c.label.includes("external cause"))?.passed).toBe(false);
  });

  it("fails when every charge has been reversed (total $0)", () => {
    const reversal = { totalCents: -115_000, serviceDate: charge.serviceDate };
    const checks = codingChecklist({ diagnosisCodes: ["R079"], charges: [charge, reversal], serviceWindow: window });
    expect(allPassed(checks)).toBe(false);
  });

  it("fails when a service date is outside the visit", () => {
    const late = { totalCents: 9_500, serviceDate: day("2026-11-25") };
    const checks = codingChecklist({ diagnosisCodes: ["R079"], charges: [charge, late], serviceWindow: window });
    expect(checks.find((c) => c.label.includes("service date"))?.passed).toBe(false);
  });
});

describe("coding schemas", () => {
  it("parses a charge line", () => {
    expect(
      chargeSchema.parse({ chargeCode: "ED-LVL3", quantity: "2", serviceDate: "2026-11-20", modifiers: "25", renderingProviderId: "" }),
    ).toEqual({
      chargeCode: "ED-LVL3",
      quantity: 2,
      serviceDate: day("2026-11-20"),
      modifiers: ["25"],
      renderingProviderId: null,
    });
  });

  it("rejects zero or fractional units and bad modifiers", () => {
    const base = { chargeCode: "ED-LVL3", serviceDate: "2026-11-20", modifiers: "" };
    expect(chargeSchema.safeParse({ ...base, quantity: "0" }).success).toBe(false);
    expect(chargeSchema.safeParse({ ...base, quantity: "1.5" }).success).toBe(false);
    expect(chargeSchema.safeParse({ ...base, quantity: "1", modifiers: "ABC" }).success).toBe(false);
  });

  it("normalizes a diagnosis list and refuses duplicates or more than 25", () => {
    expect(diagnosisListSchema.parse(["r07.9", "I10"])).toEqual(["R079", "I10"]);
    expect(diagnosisListSchema.safeParse(["R079", "R07.9"]).success).toBe(false);
    expect(diagnosisListSchema.safeParse(Array.from({ length: 26 }, (_, i) => `Z${String(i).padStart(2, "0")}`)).success).toBe(false);
    expect(diagnosisListSchema.safeParse(["not-a-code"]).success).toBe(false);
  });

  it("turns a typed price into cents and refuses $0", () => {
    expect(priceChangeSchema.parse({ newPrice: "$1,250.50", effectiveFrom: "2026-12-01" }).newPrice).toBe(125_050);
    expect(priceChangeSchema.safeParse({ newPrice: "0", effectiveFrom: "2026-12-01" }).success).toBe(false);
    expect(priceChangeSchema.safeParse({ newPrice: "ten", effectiveFrom: "2026-12-01" }).success).toBe(false);
  });
});
