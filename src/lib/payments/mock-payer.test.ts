import { day } from "../claims/fixtures";
import { balanceProblems, type Remittance835 } from "../x12/835";
import { adjudicate, appealDecision, payerClaimNumber, randomDenial, reversalOf, type MockPayerClaim } from "./mock-payer";

const paymentDate = day("2026-11-26");

function mockClaim(overrides: Partial<MockPayerClaim> = {}): MockPayerClaim {
  return {
    claimNumber: "CLM000000001",
    type: "INSTITUTIONAL",
    frequencyCode: "1",
    encounterType: "EMERGENCY",
    billTypeCode: "0131",
    placeOfServiceCode: null,
    statementFrom: day("2026-11-20"),
    statementTo: day("2026-11-20"),
    payer: { type: "COMMERCIAL", ediPayerId: "DMO10" },
    coverage: { memberId: "LKV482913377", planName: "PPO Gold", effectiveFrom: day("2026-01-01"), effectiveTo: null },
    patient: { firstName: "Maria", lastName: "Lopez" },
    lines: [
      { lineNumber: 1, revenueCode: "0450", procedureCode: "99283", modifiers: ["25"], serviceDate: day("2026-11-20"), units: 1, chargeCents: 115_000 },
      { lineNumber: 2, revenueCode: "0450", procedureCode: "12002", modifiers: [], serviceDate: day("2026-11-20"), units: 1, chargeCents: 78_000 },
    ],
    adjudicationCount: 0,
    ...overrides,
  };
}

/** Wrap claims in a minimal remittance so the 835 balancing rules can check them. */
const balanced = (claims: Remittance835["claims"]) =>
  balanceProblems({
    interchangeControlNumber: "1",
    senderId: "",
    receiverId: "",
    payment: { handlingCode: "I", amountCents: claims.reduce((s, c) => s + c.paidCents, 0), method: "CHK", date: paymentDate },
    traceNumber: "T",
    payerIdentifier: "1",
    payer: { name: "P", id: null },
    payee: { name: "H", npi: null },
    productionDate: null,
    claims,
    providerAdjustments: [],
  });

describe("mock payer adjudication", () => {
  it("pays the contract rate and the numbers balance like a real 835", () => {
    const claim = adjudicate(mockClaim(), { paymentDate, allowRandomDenials: false });
    expect(claim.statusCode).toBe("1");
    expect(balanced([claim])).toEqual([]);
    const contractual = claim.lines.flatMap((l) => l.adjustments).filter((a) => a.reasonCode === "45");
    expect(contractual.length).toBe(2);
    expect(claim.patientResponsibilityCents).toBeGreaterThan(0); // copay/deductible/coinsurance
    expect(claim.lines.every((l) => l.lineItemControl !== null)).toBe(true);
  });

  it("denies a line with CARC 4 when modifier 25 is missing, and pays it once fixed", () => {
    const missing = mockClaim({ lines: mockClaim().lines.map((l) => ({ ...l, modifiers: [] })) });
    const denied = adjudicate(missing, { paymentDate, allowRandomDenials: false });
    expect(denied.lines[0].adjustments).toEqual([{ groupCode: "CO", reasonCode: "4", amountCents: 115_000 }]);
    expect(denied.lines[1].paidCents).toBeGreaterThan(0);
    expect(denied.statusCode).toBe("1"); // partly paid
    expect(balanced([denied])).toEqual([]);

    const fixed = adjudicate(mockClaim({ frequencyCode: "7", adjudicationCount: 1 }), { paymentDate, allowRandomDenials: false });
    expect(fixed.lines[0].paidCents).toBeGreaterThan(0);
  });

  it("takes 2% sequestration on Medicare payments", () => {
    const medicare = adjudicate(
      mockClaim({ payer: { type: "MEDICARE", ediPayerId: "DMO01" }, coverage: { ...mockClaim().coverage, memberId: "1EG4TE5MK73" } }),
      { paymentDate, allowRandomDenials: false },
    );
    expect(medicare.lines.flatMap((l) => l.adjustments).some((a) => a.reasonCode === "253")).toBe(true);
    expect(balanced([medicare])).toEqual([]);
  });

  it("denies a Medicare clinic visit billed as 99213 with CO-16 / M51, and pays G0463", () => {
    const medicare = { payer: { type: "MEDICARE" as const, ediPayerId: "DMO01" }, coverage: { ...mockClaim().coverage, memberId: "1EG4TE5MK73" } };
    const line = { lineNumber: 1, revenueCode: "0510", procedureCode: "99213", modifiers: [], serviceDate: day("2026-11-20"), units: 1, chargeCents: 21_000 };
    const wrong = adjudicate(mockClaim({ ...medicare, encounterType: "OUTPATIENT", lines: [line] }), { paymentDate, allowRandomDenials: false });
    expect(wrong.statusCode).toBe("4");
    expect(wrong.lines[0].adjustments[0]).toMatchObject({ groupCode: "CO", reasonCode: "16" });
    expect(wrong.lines[0].remarkCodes).toEqual(["M51"]);
    const fixed = adjudicate(mockClaim({ ...medicare, encounterType: "OUTPATIENT", lines: [{ ...line, procedureCode: "G0463" }] }), { paymentDate, allowRandomDenials: false });
    expect(fixed.statusCode).toBe("1");
  });

  it("denies the whole claim when the payer can't find the member", () => {
    const unknown = adjudicate(mockClaim({ coverage: { ...mockClaim().coverage, memberId: "LKV111000" } }), { paymentDate, allowRandomDenials: false });
    expect(unknown.statusCode).toBe("4");
    expect(unknown.paidCents).toBe(0);
    expect(unknown.lines.every((l) => l.adjustments[0].reasonCode === "31")).toBe(true);
  });

  it("gives about 15% of first-time claims a typical denial, always the same one", () => {
    const claims = Array.from({ length: 400 }, (_, i) => mockClaim({ claimNumber: `CLM${String(i).padStart(9, "0")}` }));
    const denied = claims.filter((c) => randomDenial(c) !== null);
    expect(denied.length / claims.length).toBeGreaterThan(0.08);
    expect(denied.length / claims.length).toBeLessThan(0.2);
    expect(randomDenial(denied[0])).toEqual(randomDenial(denied[0]));
  });

  it("reverses an earlier decision with every amount negated", () => {
    const paid = adjudicate(mockClaim(), { paymentDate, allowRandomDenials: false });
    const reversal = reversalOf(paid, "CLM000000001");
    expect(reversal.statusCode).toBe("22");
    expect(reversal.paidCents).toBe(-paid.paidCents);
    expect(reversal.payerClaimControlNumber).toBe(paid.payerClaimControlNumber);
    expect(balanced([reversal, paid])).toEqual([]);
  });

  it("overturns medical-necessity appeals sometimes, never coding denials", () => {
    expect(appealDecision("CLM000000001", ["4"]).overturned).toEqual([]);
    const outcomes = Array.from({ length: 30 }, (_, i) => appealDecision(`CLM${i}`, ["50"]).overturned.length);
    expect(outcomes.filter((n) => n === 1).length).toBeGreaterThan(10);
    expect(outcomes.filter((n) => n === 0).length).toBeGreaterThan(3);
  });

  it("numbers payer claims by date, claim and attempt", () => {
    // 2026, day 032, claim 000000042, second attempt
    expect(payerClaimNumber("CLM000000042", 2, day("2026-02-01"))).toBe("2603200000004202");
  });
});
