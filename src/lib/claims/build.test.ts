import { billableCharges, buildClaimDrafts, type BuildCharge } from "./build";
import { day } from "./fixtures";

const charge = (overrides: Partial<BuildCharge>): BuildCharge => ({
  id: "c1",
  chargeType: "FACILITY",
  revenueCode: "0450",
  procedureCode: "99283",
  modifiers: [],
  serviceDate: day("2026-11-20"),
  quantity: 1,
  totalCents: 115_000,
  reversesChargeId: null,
  renderingProviderId: null,
  ...overrides,
});

const window = { from: day("2026-11-20"), to: day("2026-11-21") };

describe("billableCharges", () => {
  it("drops a reversed line together with its reversal", () => {
    const lines = billableCharges([
      charge({ id: "a" }),
      charge({ id: "b", revenueCode: "0305", procedureCode: "85025", totalCents: 9_500 }),
      charge({ id: "b-rev", revenueCode: "0305", procedureCode: "85025", quantity: -1, totalCents: -9_500, reversesChargeId: "b" }),
    ]);
    expect(lines.map((l) => l.id)).toEqual(["a"]);
  });
});

describe("buildClaimDrafts", () => {
  it("puts hospital lines on one 837I with bill type 0131, in revenue code order", () => {
    const [claim] = buildClaimDrafts({
      encounterType: "EMERGENCY",
      serviceWindow: window,
      diagnosisCodes: ["R079"],
      charges: [charge({ id: "ed" }), charge({ id: "lab", revenueCode: "0301", procedureCode: "84484", totalCents: 16_000 })],
    });
    expect(claim).toMatchObject({ type: "INSTITUTIONAL", billTypeCode: "0131", totalChargeCents: 131_000, statementFrom: window.from, statementTo: window.to });
    expect(claim.lines.map((l) => l.revenueCode)).toEqual(["0301", "0450"]);
    expect(claim.lines.map((l) => l.lineNumber)).toEqual([1, 2]);
  });

  it("builds one 837P per doctor, with place of service and diagnosis pointers", () => {
    const pro = { chargeType: "PROFESSIONAL" as const, revenueCode: null };
    const drafts = buildClaimDrafts({
      encounterType: "EMERGENCY",
      serviceWindow: window,
      diagnosisCodes: ["S0990XA", "W19XXXA", "Z7901", "I10", "E119"],
      charges: [
        charge({ id: "fac" }),
        charge({ id: "em", ...pro, procedureCode: "99284", totalCents: 42_000, renderingProviderId: "dr-ed" }),
        charge({ id: "ct", ...pro, procedureCode: "70450", modifiers: ["26"], totalCents: 18_000, renderingProviderId: "dr-rad" }),
      ],
    });
    const professional = drafts.filter((d) => d.type === "PROFESSIONAL");
    expect(professional.map((d) => d.renderingProviderId).sort()).toEqual(["dr-ed", "dr-rad"]);
    expect(professional.every((d) => d.placeOfServiceCode === "23")).toBe(true); // 23 = hospital ED
    expect(professional[0].lines[0].diagnosisPointers).toEqual([1, 2, 3, 4]); // at most 4
  });

  it("uses place of service 22 for hospital outpatient visits and keeps only 12 diagnoses on the 837P", () => {
    const codes = Array.from({ length: 14 }, (_, i) => `R${String(10 + i)}`);
    const [claim] = buildClaimDrafts({
      encounterType: "OUTPATIENT",
      serviceWindow: window,
      diagnosisCodes: codes,
      charges: [charge({ chargeType: "PROFESSIONAL", revenueCode: null, procedureCode: "99213", renderingProviderId: "dr-clinic" })],
    });
    expect(claim.placeOfServiceCode).toBe("22");
    expect(claim.diagnosisCodes).toHaveLength(12);
  });

  it("builds nothing when every charge was reversed", () => {
    const drafts = buildClaimDrafts({
      encounterType: "EMERGENCY",
      serviceWindow: window,
      diagnosisCodes: ["R079"],
      charges: [charge({ id: "a" }), charge({ id: "a-rev", quantity: -1, totalCents: -115_000, reversesChargeId: "a" })],
    });
    expect(drafts).toEqual([]);
  });
});
