// Test fixtures for claims (fictional data). Used only by *.test.ts files.
import { npiFromBase } from "../identifiers";
import type { ClaimDocument } from "./document";
import type { ScrubInput } from "./scrubber";

export const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** Luhn-valid NPIs: the CMS example 1234567893, plus two built with the check-digit helper. */
export const NPI = { hospital: "1234567893", doctor: npiFromBase("124531959"), radiologist: npiFromBase("167957672") };

export function claimDocument(overrides: Partial<ClaimDocument> = {}): ClaimDocument {
  return {
    claimNumber: "CLM000000042",
    type: "INSTITUTIONAL",
    encounterType: "EMERGENCY",
    accountNumber: "4000000123",
    frequencyCode: "1",
    originalReference: null,
    billTypeCode: "0131",
    placeOfServiceCode: null,
    statementFrom: day("2026-11-20"),
    statementTo: day("2026-11-20"),
    arrivedAt: new Date("2026-11-20T15:05:00Z"),
    admissionTypeCode: "1",
    pointOfOriginCode: "1",
    dischargeStatusCode: "01",
    totalChargeCents: 190_000,
    diagnosisCodes: ["S93401A", "W010XXA"],
    priorAuthNumber: null,
    facility: {
      name: "Maple Ridge General Hospital",
      npi: NPI.hospital,
      taxId: "00-0000001",
      taxonomyCode: "282N00000X",
      phone: "(217) 555-0100",
      address: { line1: "800 Hospital Drive", line2: null, city: "Springfield", state: "IL", zip: "62701" },
    },
    patient: {
      mrn: "M1000042",
      firstName: "Maria",
      middleName: "Ann",
      lastName: "O'Neil-López",
      dateOfBirth: day("1980-03-14"),
      sex: "F",
      address: { line1: "12 Main St", line2: "Apt 4", city: "Springfield", state: "IL", zip: "62704" },
    },
    subscriber: {
      relationship: "SELF",
      firstName: "Maria",
      lastName: "O'Neil-López",
      dateOfBirth: day("1980-03-14"),
      memberId: "LKV482913377",
      groupNumber: "G204417",
      planName: "PPO Gold",
    },
    payer: {
      name: "Lakeview Health Plan",
      ediPayerId: "DMO10",
      type: "COMMERCIAL",
      address: { line1: "PO Box 12345", line2: null, city: "Chicago", state: "IL", zip: "60601" },
    },
    attending: { firstName: "Drake", lastName: "Von", credential: "MD", npi: NPI.doctor },
    rendering: null,
    lines: [
      { lineNumber: 1, revenueCode: "0320", description: "Ankle X-ray, 3 or more views", procedureCode: "73610", modifiers: [], serviceDate: day("2026-11-20"), units: 1, chargeCents: 36_000, diagnosisPointers: [] },
      { lineNumber: 2, revenueCode: "0450", description: "ED visit, level 3", procedureCode: "99283", modifiers: ["25"], serviceDate: day("2026-11-20"), units: 1, chargeCents: 115_000, diagnosisPointers: [] },
      { lineNumber: 3, revenueCode: "0450", description: "Short leg splint", procedureCode: "29515", modifiers: [], serviceDate: day("2026-11-20"), units: 1, chargeCents: 39_000, diagnosisPointers: [] },
    ],
    ...overrides,
  };
}

export function scrubInput(overrides: Partial<ScrubInput> = {}): ScrubInput {
  return {
    today: day("2026-11-26"),
    claim: {
      type: "INSTITUTIONAL",
      totalChargeCents: 115_000,
      diagnosisCodes: ["R079", "I10"],
      statementFrom: day("2026-11-20"),
      statementTo: day("2026-11-20"),
      priorAuthNumber: null,
      lines: [{ lineNumber: 1, revenueCode: "0450", procedureCode: "99283", modifiers: [], serviceDate: day("2026-11-20"), units: 1, chargeCents: 115_000 }],
    },
    admissionTypeCode: "1",
    patient: { firstName: "Maria", lastName: "Lopez", dateOfBirth: day("1980-03-14"), sex: "F", addressLine1: "12 Main St", city: "Springfield", state: "IL", zip: "62704" },
    coverage: { memberId: "LKV482913377", effectiveFrom: day("2026-01-01"), effectiveTo: null },
    payer: { type: "COMMERCIAL", requiresPriorAuth: false, timelyFilingDays: 180 },
    billingNpi: NPI.hospital,
    attendingNpi: NPI.doctor,
    renderingNpi: null,
    ...overrides,
  };
}
