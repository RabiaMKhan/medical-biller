import { claimDocument, day, NPI } from "../claims/fixtures";
import { amount, build837, checkEnvelope, clean } from "./837";

const createdAt = new Date("2026-11-26T15:30:00Z"); // 09:30 in Chicago
const envelope = { interchangeControlNumber: 42, createdAt, senderId: "MAPLERIDGE01", receiverId: "DEMOCLRHOUSE", receiverName: "Demo Clearinghouse" };
const segments = (file: string) => file.split("~").map((s) => s.trim()).filter(Boolean);

describe("X12 helpers", () => {
  it("formats amounts without extra zeros", () => {
    expect(amount(115_000)).toBe("1150");
    expect(amount(12_345)).toBe("123.45");
    expect(amount(12_340)).toBe("123.4");
    expect(amount(5)).toBe("0.05");
  });

  it("strips separators and accents so data can't break the file", () => {
    expect(clean("O'Neil-López*~:^")).toBe("O'NEIL-LOPEZ");
  });
});

describe("837I (hospital claim)", () => {
  const file = build837({ ...envelope, type: "INSTITUTIONAL", claims: [claimDocument()] });
  const segs = segments(file);

  it("has a valid envelope", () => {
    expect(checkEnvelope(file)).toEqual([]);
    expect(segs[0]).toMatch(/^ISA\*00\* {10}\*00\* {10}\*ZZ\*MAPLERIDGE01 {3}\*ZZ\*DEMOCLRHOUSE {3}\*261126\*0930\*\^\*00501\*000000042\*0\*T\*:$/);
    expect(segs).toContain("GS*HC*MAPLERIDGE01*DEMOCLRHOUSE*20261126*0930*42*X*005010X223A2");
  });

  it("carries the UB-04 data", () => {
    expect(segs).toContain("CLM*CLM000000042*1900***13:A:1**A*Y*Y"); // bill type 0131 → 13:A:1
    expect(segs).toContain("DTP*434*RD8*20261120-20261120");
    expect(segs).toContain("CL1*1*1*01");
    expect(segs).toContain("HI*ABK:S93401A");
    expect(segs).toContain("HI*APR:S93401A"); // ED: patient's reason for visit
    expect(segs).toContain("HI*ABF:W010XXA");
    expect(segs).toContain(`NM1*71*1*VON*DRAKE****XX*${NPI.doctor}`);
    expect(segs).toContain("SV2*0450*HC:99283:25*1150*UN*1");
    expect(segs).toContain("DTP*472*D8*20261120");
    expect(segs).toContain("NM1*IL*1*O'NEIL-LOPEZ*MARIA****MI*LKV482913377");
  });
});

describe("837P (doctor's claim)", () => {
  const claim = claimDocument({
    type: "PROFESSIONAL",
    billTypeCode: null,
    placeOfServiceCode: "23",
    totalChargeCents: 42_000,
    rendering: { firstName: "Drake", lastName: "Von", credential: "MD", npi: NPI.doctor, taxonomyCode: "207P00000X" },
    subscriber: { relationship: "CHILD", firstName: "Robert", lastName: "Lopez", dateOfBirth: day("1975-06-01"), memberId: "LKV111", groupNumber: null, planName: null },
    lines: [{ lineNumber: 1, revenueCode: null, description: "ED physician visit", procedureCode: "99284", modifiers: [], serviceDate: day("2026-11-20"), units: 1, chargeCents: 42_000, diagnosisPointers: [1, 2] }],
  });
  const file = build837({ ...envelope, type: "PROFESSIONAL", claims: [claim] });
  const segs = segments(file);

  it("has a valid envelope and adds a patient loop when the patient isn't the subscriber", () => {
    expect(checkEnvelope(file)).toEqual([]);
    expect(segs).toContain("HL*2*1*22*1");
    expect(segs).toContain("HL*3*2*23*0");
    expect(segs).toContain("PAT*19"); // child
  });

  it("carries the CMS-1500 data", () => {
    expect(segs).toContain("CLM*CLM000000042*420***23:B:1*Y*A*Y*Y");
    expect(segs).toContain("HI*ABK:S93401A*ABF:W010XXA");
    expect(segs).toContain(`NM1*82*1*VON*DRAKE****XX*${NPI.doctor}`);
    expect(segs).toContain("SV1*HC:99284*420*UN*1***1:2");
  });
});

describe("checkEnvelope", () => {
  it("catches a wrong segment count", () => {
    const file = build837({ ...envelope, type: "INSTITUTIONAL", claims: [claimDocument()] });
    const broken = file.replace(/^SE\*\d+\*/m, "SE*3*");
    expect(checkEnvelope(broken)).toContainEqual(expect.stringContaining("SE01"));
  });

  it("refuses to mix claim types in one file", () => {
    expect(() => build837({ ...envelope, type: "PROFESSIONAL", claims: [claimDocument()] })).toThrow();
  });
});
