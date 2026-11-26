// X12 837 claim files (HIPAA 5010):
//   837I institutional  005010X223A2  (hospital facility claim, UB-04 equivalent)
//   837P professional   005010X222A1  (doctor's claim, CMS-1500 equivalent)
//
// File layout:  ISA (interchange) > GS (functional group) > ST (transaction) >
//   1000A submitter, 1000B receiver > 2000A billing provider HL >
//   2000B subscriber HL (> 2000C patient HL when the patient isn't the subscriber) >
//   2300 claim (CLM) > 2400 service lines (LX).
// Separators: * between elements, : inside composites, ^ repetition, ~ ends a segment.
import type { ClaimType, PayerType, SubscriberRelationship } from "@/generated/prisma/enums";
import type { Address, ClaimDocument } from "../claims/document";
import { toHospitalDateTimeInput } from "../dates";

export const IMPLEMENTATION_GUIDE: Record<ClaimType, string> = {
  INSTITUTIONAL: "005010X223A2",
  PROFESSIONAL: "005010X222A1",
};

/** SBR09 claim filing indicator. Hospital outpatient claims to Medicare go to Part A (MA). */
export function filingIndicator(payerType: PayerType, claimType: ClaimType): string {
  switch (payerType) {
    case "MEDICARE":
      return claimType === "INSTITUTIONAL" ? "MA" : "MB";
    case "MEDICARE_ADVANTAGE":
      return "16"; // HMO Medicare risk
    case "MEDICAID":
      return "MC";
    case "TRICARE":
      return "CH";
    case "WORKERS_COMP":
      return "WC";
    case "COMMERCIAL":
      return "CI";
  }
}

/** PAT01 individual relationship code (patient's relationship to the subscriber). */
const PATIENT_RELATIONSHIP: Record<Exclude<SubscriberRelationship, "SELF">, string> = {
  SPOUSE: "01",
  CHILD: "19",
  OTHER: "G8",
};

// ── formatting ──────────────────────────────────────

/** Upper-case ASCII without any separator characters, cut to the element's max length. */
export function clean(value: string | null | undefined, max = 60): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[*~:^]/g, " ")
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase()
    .slice(0, max);
}

/** Cents → X12 decimal: 115000 → "1150", 12345 → "123.45", 12340 → "123.4". */
export function amount(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const rest = abs % 100;
  if (rest === 0) return `${sign}${dollars}`;
  return `${sign}${dollars}.${String(rest).padStart(2, "0").replace(/0$/, "")}`;
}

/** Date-only value → CCYYMMDD. */
export const d8 = (date: Date) => date.toISOString().slice(0, 10).replaceAll("-", "");

const digits = (value: string) => value.replace(/\D/g, "");

export type Interchange = {
  type: ClaimType;
  interchangeControlNumber: number;
  createdAt: Date;
  senderId: string;
  receiverId: string;
  receiverName: string;
  claims: ClaimDocument[];
};

export function build837(interchange: Interchange): string {
  const { type, claims } = interchange;
  if (claims.length === 0) throw new Error("An 837 needs at least one claim");
  if (claims.some((c) => c.type !== type)) throw new Error("All claims in one 837 must be the same type");
  const institutional = type === "INSTITUTIONAL";
  const guide = IMPLEMENTATION_GUIDE[type];
  const facility = claims[0].facility;

  // Interchange time on the hospital clock: "2026-11-26T09:30" → 261126 / 20261126 / 0930
  const stamp = toHospitalDateTimeInput(interchange.createdAt);
  const ccyymmdd = stamp.slice(0, 10).replaceAll("-", "");
  const hhmm = stamp.slice(11).replace(":", "");
  const control = String(interchange.interchangeControlNumber).padStart(9, "0");

  const segments: string[] = [];
  const seg = (...elements: (string | number | null | undefined)[]) => {
    // Drop empty elements at the end; X12 doesn't allow trailing separators.
    const values = elements.map((e) => (e === null || e === undefined ? "" : String(e)));
    while (values.length > 1 && values[values.length - 1] === "") values.pop();
    segments.push(values.join("*"));
  };
  const address = (a: Address) => {
    seg("N3", clean(a.line1, 55), a.line2 ? clean(a.line2, 55) : null);
    seg("N4", clean(a.city, 30), a.state, digits(a.zip));
  };

  // ── Transaction header ──
  seg("ST", "837", "0001", guide);
  seg("BHT", "0019", "00", control, ccyymmdd, hhmm, "CH");
  seg("NM1", "41", "2", clean(facility.name, 60), null, null, null, null, "46", interchange.senderId);
  seg("PER", "IC", "BILLING OFFICE", "TE", digits(facility.phone));
  seg("NM1", "40", "2", clean(interchange.receiverName, 60), null, null, null, null, "46", interchange.receiverId);

  // ── 2000A billing provider ──
  let hl = 1;
  seg("HL", hl, null, "20", "1");
  seg("PRV", "BI", "PXC", facility.taxonomyCode);
  seg("NM1", "85", "2", clean(facility.name, 60), null, null, null, null, "XX", facility.npi);
  address(facility.address);
  seg("REF", "EI", digits(facility.taxId));
  const billingHl = hl;

  for (const claim of claims) {
    const self = claim.subscriber.relationship === "SELF";

    // ── 2000B subscriber ──
    hl += 1;
    const subscriberHl = hl;
    seg("HL", hl, billingHl, "22", self ? "0" : "1");
    seg(
      "SBR",
      "P",
      self ? "18" : null,
      claim.subscriber.groupNumber ? clean(claim.subscriber.groupNumber, 50) : null,
      claim.subscriber.planName ? clean(claim.subscriber.planName, 60) : null,
      null,
      null,
      null,
      null,
      filingIndicator(claim.payer.type, type),
    );
    seg("NM1", "IL", "1", clean(claim.subscriber.lastName, 60), clean(claim.subscriber.firstName, 35), null, null, null, "MI", clean(claim.subscriber.memberId, 80));
    if (self) {
      address(claim.patient.address);
      seg("DMG", "D8", d8(claim.patient.dateOfBirth), claim.patient.sex);
    }
    seg("NM1", "PR", "2", clean(claim.payer.name, 60), null, null, null, null, "PI", claim.payer.ediPayerId);

    // ── 2000C patient (only when someone else holds the policy) ──
    if (!self) {
      hl += 1;
      seg("HL", hl, subscriberHl, "23", "0");
      seg("PAT", PATIENT_RELATIONSHIP[claim.subscriber.relationship as Exclude<SubscriberRelationship, "SELF">]);
      seg("NM1", "QC", "1", clean(claim.patient.lastName, 60), clean(claim.patient.firstName, 35));
      address(claim.patient.address);
      seg("DMG", "D8", d8(claim.patient.dateOfBirth), claim.patient.sex);
    }

    // ── 2300 claim ──
    const frequency = claim.frequencyCode;
    if (institutional) {
      // CLM05: facility type "13" (from bill type 0131) : A (UB-04 bill type) : frequency
      const facilityCode = (claim.billTypeCode ?? "0131").slice(1, 3);
      seg("CLM", claim.claimNumber, amount(claim.totalChargeCents), null, null, `${facilityCode}:A:${frequency}`, null, "A", "Y", "Y");
      seg("DTP", "434", "RD8", `${d8(claim.statementFrom)}-${d8(claim.statementTo)}`);
      seg("CL1", claim.admissionTypeCode, claim.pointOfOriginCode, claim.dischargeStatusCode ?? "01");
    } else {
      seg("CLM", claim.claimNumber, amount(claim.totalChargeCents), null, null, `${claim.placeOfServiceCode}:B:${frequency}`, "Y", "A", "Y", "Y");
    }
    // A replacement (frequency 7) names the payer's claim number of the claim it replaces.
    if (claim.originalReference) seg("REF", "F8", clean(claim.originalReference, 50));
    if (claim.priorAuthNumber) seg("REF", "G1", clean(claim.priorAuthNumber, 50));

    // Diagnoses: ABK principal, ABF others (12 per HI segment).
    const [principal, ...others] = claim.diagnosisCodes;
    if (institutional) {
      seg("HI", `ABK:${principal}`);
      // UB-04 FL 70: patient's reason for an unscheduled (ED) visit.
      if (claim.encounterType === "EMERGENCY") seg("HI", `APR:${principal}`);
      for (let i = 0; i < others.length; i += 12) seg("HI", ...others.slice(i, i + 12).map((code) => `ABF:${code}`));
    } else {
      seg("HI", `ABK:${principal}`, ...others.slice(0, 11).map((code) => `ABF:${code}`));
    }

    if (institutional) {
      // 2310A attending provider
      seg("NM1", "71", "1", clean(claim.attending.lastName, 60), clean(claim.attending.firstName, 35), null, null, null, "XX", claim.attending.npi);
    } else if (claim.rendering) {
      // 2310B rendering provider, 2310C service facility (the hospital)
      seg("NM1", "82", "1", clean(claim.rendering.lastName, 60), clean(claim.rendering.firstName, 35), null, null, null, "XX", claim.rendering.npi);
      seg("PRV", "PE", "PXC", claim.rendering.taxonomyCode);
      seg("NM1", "77", "2", clean(facility.name, 60), null, null, null, null, "XX", facility.npi);
      address(facility.address);
    }

    // ── 2400 service lines ──
    for (const line of claim.lines) {
      seg("LX", line.lineNumber);
      const procedure = line.procedureCode ? ["HC", line.procedureCode, ...line.modifiers].join(":") : null;
      if (institutional) {
        seg("SV2", line.revenueCode, procedure, amount(line.chargeCents), "UN", line.units);
      } else {
        seg("SV1", procedure, amount(line.chargeCents), "UN", line.units, null, null, line.diagnosisPointers.join(":"));
      }
      seg("DTP", "472", "D8", d8(line.serviceDate));
      // Line item control number: the payer returns it in the 835, so payments map to our lines.
      seg("REF", "6R", line.lineNumber);
    }
  }

  seg("SE", segments.length + 1, "0001");

  const pad = (value: string, length: number) => value.padEnd(length).slice(0, length);
  const isa = [
    "ISA", "00", pad("", 10), "00", pad("", 10),
    "ZZ", pad(interchange.senderId, 15), "ZZ", pad(interchange.receiverId, 15),
    ccyymmdd.slice(2), hhmm, "^", "00501", control, "0", "T", ":",
  ].join("*");
  const gs = ["GS", "HC", interchange.senderId, interchange.receiverId, ccyymmdd, hhmm, interchange.interchangeControlNumber, "X", guide].join("*");
  const trailer = [`GE*1*${interchange.interchangeControlNumber}`, `IEA*1*${control}`];

  return [isa, gs, ...segments, ...trailer].map((s) => `${s}~`).join("\n") + "\n";
}

// ── structure check (used by tests and before saving a file) ──

export function checkEnvelope(file: string): string[] {
  const problems: string[] = [];
  const segments = file.split("~").map((s) => s.trim()).filter(Boolean).map((s) => s.split("*"));
  const find = (id: string) => segments.filter((s) => s[0] === id);

  const isaText = file.slice(0, file.indexOf("~"));
  if (isaText.length !== 105) problems.push(`ISA must be 106 characters with its terminator, got ${isaText.length + 1}`);
  const [isa] = find("ISA");
  const [iea] = find("IEA");
  if (!isa || !iea) return [...problems, "Missing ISA or IEA"];
  if (isa[13] !== iea[2]) problems.push("ISA13 and IEA02 control numbers differ");
  if (iea[1] !== String(find("GS").length)) problems.push("IEA01 doesn't match the number of GS groups");

  const [gs] = find("GS");
  const [ge] = find("GE");
  if (!gs || !ge || gs[6] !== ge[2]) problems.push("GS06 and GE02 control numbers differ");
  if (ge && ge[1] !== String(find("ST").length)) problems.push("GE01 doesn't match the number of ST transactions");

  const st = segments.findIndex((s) => s[0] === "ST");
  const se = segments.findIndex((s) => s[0] === "SE");
  if (st < 0 || se < 0) return [...problems, "Missing ST or SE"];
  if (segments[se][1] !== String(se - st + 1)) problems.push(`SE01 says ${segments[se][1]} segments, counted ${se - st + 1}`);
  if (segments[st][2] !== segments[se][2]) problems.push("ST02 and SE02 control numbers differ");

  // HL numbers run 1, 2, 3… and every parent exists earlier.
  const seen = new Set<string>();
  find("HL").forEach((hl, index) => {
    if (hl[1] !== String(index + 1)) problems.push(`HL ${hl[1]} is out of sequence`);
    if (hl[2] && !seen.has(hl[2])) problems.push(`HL ${hl[1]} points at missing parent ${hl[2]}`);
    seen.add(hl[1]);
  });
  if (find("CLM").length === 0) problems.push("No CLM (claim) segments");
  return problems;
}
