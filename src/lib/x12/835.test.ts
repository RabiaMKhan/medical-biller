import { day, NPI } from "../claims/fixtures";
import { balanceProblems, build835, envelopeProblems, parse835, parseAmount, readRemittance, type RemitClaim } from "./835";

const remitClaim = (overrides: Partial<RemitClaim> = {}): RemitClaim => ({
  patientControlNumber: "CLM000000042",
  statusCode: "1",
  chargeCents: 151_000,
  paidCents: 52_000,
  patientResponsibilityCents: 25_000,
  filingIndicator: "CI",
  payerClaimControlNumber: "2633000000004201",
  facilityCode: "13",
  frequencyCode: "1",
  patient: { lastName: "O'Neil-López", firstName: "Maria", memberId: "LKV482913377" },
  statementFrom: day("2026-11-20"),
  statementTo: day("2026-11-20"),
  adjustments: [],
  remarkCodes: [],
  lines: [
    {
      procedureCode: "99283",
      modifiers: ["25"],
      revenueCode: "0450",
      chargeCents: 115_000,
      paidCents: 34_800,
      units: 1,
      serviceDate: day("2026-11-20"),
      lineItemControl: "1",
      allowedCents: 59_800,
      adjustments: [
        { groupCode: "CO", reasonCode: "45", amountCents: 55_200 },
        { groupCode: "PR", reasonCode: "3", amountCents: 25_000 },
      ],
      remarkCodes: [],
    },
    {
      procedureCode: "73610",
      modifiers: [],
      revenueCode: "0320",
      chargeCents: 36_000,
      paidCents: 17_200,
      units: 1,
      serviceDate: day("2026-11-20"),
      lineItemControl: "2",
      allowedCents: 17_200,
      adjustments: [{ groupCode: "CO", reasonCode: "45", amountCents: 18_800 }],
      remarkCodes: [],
    },
  ],
  ...overrides,
});

const input = (claims: RemitClaim[]) => ({
  interchangeControlNumber: 7,
  createdAt: new Date("2026-11-26T15:30:00Z"),
  payer: { name: "Lakeview Health Plan", ediPayerId: "DMO10", address: { line1: "PO Box 12345", line2: null, city: "Chicago", state: "IL", zip: "60601" } },
  payee: { name: "Maple Ridge General Hospital", npi: NPI.hospital, taxId: "00-0000001" },
  receiverId: "MAPLERIDGE01",
  traceNumber: "CHK0000042",
  payerIdentifier: "1990000010",
  paymentDate: day("2026-11-26"),
  claims,
});

describe("parseAmount", () => {
  it("reads X12 decimals as whole cents", () => {
    expect(parseAmount("1150", "x")).toBe(115_000);
    expect(parseAmount("123.4", "x")).toBe(12_340);
    expect(parseAmount("-5.05", "x")).toBe(-505);
    expect(parseAmount(".5", "x")).toBe(50);
    expect(parseAmount("", "x")).toBe(0);
    expect(() => parseAmount("1.234", "x")).toThrow();
    expect(() => parseAmount("12a", "x")).toThrow();
  });
});

describe("835 round trip", () => {
  const file = build835(input([remitClaim()]));

  it("writes a valid, balanced file", () => {
    expect(envelopeProblems(file)).toEqual([]);
    expect(file).toContain("BPR*I*520*C*CHK************20261126~");
    expect(file).toContain("CLP*CLM000000042*1*1510*520*250*CI*2633000000004201*13*1~");
    expect(file).toContain("SVC*HC:99283:25*1150*348*0450*1~");
    expect(file).toContain("CAS*CO*45*552~");
    expect(file).toContain("CAS*PR*3*250~");
  });

  it("reads back what was written", () => {
    const remittance = parse835(file);
    expect(remittance.payment).toEqual({ handlingCode: "I", amountCents: 52_000, method: "CHK", date: day("2026-11-26") });
    expect(remittance.traceNumber).toBe("CHK0000042");
    expect(remittance.payer).toEqual({ name: "LAKEVIEW HEALTH PLAN", id: "DMO10" });
    expect(remittance.payee.npi).toBe(NPI.hospital);
    const [claim] = remittance.claims;
    expect(claim.patientControlNumber).toBe("CLM000000042");
    expect(claim.patient).toEqual({ lastName: "O'NEIL-LOPEZ", firstName: "MARIA", memberId: "LKV482913377" });
    expect(claim.lines[0]).toMatchObject({ procedureCode: "99283", modifiers: ["25"], revenueCode: "0450", lineItemControl: "1", allowedCents: 59_800 });
    expect(claim.lines[1].adjustments).toEqual([{ groupCode: "CO", reasonCode: "45", amountCents: 18_800 }]);
    expect(readRemittance(file)).toMatchObject({ ok: true });
  });

  it("reads files that use other separators", () => {
    const other = file.replaceAll("*", "|").replaceAll(":", ">").replaceAll("~\n", "\r\n").replace(/\r\n$/, "");
    // ISA declares the segment terminator at position 106; here it becomes \r (CR LF pairs).
    const remittance = parse835(other);
    expect(remittance.claims[0].lines[0].modifiers).toEqual(["25"]);
    expect(remittance.payment.amountCents).toBe(52_000);
  });

  it("refuses a file whose numbers don't add up", () => {
    const broken = file.replace("CAS*CO*45*552~", "CAS*CO*45*500~");
    const result = readRemittance(broken);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems.join(" ")).toMatch(/adjustments add up/);
  });

  it("checks the payment against the claims", () => {
    const remittance = parse835(file);
    expect(balanceProblems({ ...remittance, payment: { ...remittance.payment, amountCents: 1 } })).toContainEqual(expect.stringContaining("BPR02"));
  });

  it("refuses files that aren't 835s", () => {
    expect(readRemittance("hello")).toEqual({ ok: false, problems: [expect.stringContaining("ISA")] });
    expect(readRemittance(file.replace("ST*835", "ST*837"))).toMatchObject({ ok: false });
  });
});
