// X12 835 Health Care Claim Payment/Advice, HIPAA 5010 (005010X221A1).
// The payer's electronic remittance advice (ERA): for each claim and each service line,
// what was paid and why the rest wasn't (CAS adjustments with CARC reason codes).
//
// File layout:  ISA > GS (HP) > ST 835 > BPR payment > TRN trace number > N1*PR payer >
//   N1*PE payee > LX > CLP claim (NM1*QC patient, MOA remarks, DTM, CAS) >
//   SVC service line (DTM*472, CAS, REF*6R, AMT*B6 allowed, LQ*HE remarks) > PLB > SE.
//
// Separators are read from the ISA segment (it has a fixed width), so files from any
// clearinghouse parse, not only files that use * : ~.
import { formatCents } from "../money";
import type { Address } from "../claims/document";
import { toHospitalDateTimeInput } from "../dates";
import { amount, clean, d8 } from "./837";

export const IMPLEMENTATION_GUIDE_835 = "005010X221A1";

export type CasAdjustment = { groupCode: string; reasonCode: string; amountCents: number };

export type RemitLine = {
  procedureCode: string | null;
  modifiers: string[];
  revenueCode: string | null;
  chargeCents: number;
  paidCents: number;
  units: number | null;
  serviceDate: Date | null;
  lineItemControl: string | null; // REF*6R: the line number we sent on the 837
  allowedCents: number | null; // AMT*B6
  adjustments: CasAdjustment[];
  remarkCodes: string[];
};

export type RemitClaim = {
  patientControlNumber: string; // CLP01: our claim number
  statusCode: string; // CLP02
  chargeCents: number;
  paidCents: number;
  patientResponsibilityCents: number;
  filingIndicator: string | null; // CLP06
  payerClaimControlNumber: string | null; // CLP07
  facilityCode: string | null; // CLP08
  frequencyCode: string | null; // CLP09
  patient: { lastName: string; firstName: string; memberId: string | null } | null;
  statementFrom: Date | null;
  statementTo: Date | null;
  adjustments: CasAdjustment[]; // claim-level CAS
  remarkCodes: string[]; // MOA / MIA
  lines: RemitLine[];
};

export type ProviderAdjustment = { reasonCode: string; reference: string | null; amountCents: number };

export type Remittance835 = {
  interchangeControlNumber: string;
  senderId: string;
  receiverId: string;
  payment: { handlingCode: string; amountCents: number; method: string; date: Date };
  traceNumber: string; // TRN02
  payerIdentifier: string; // TRN03
  payer: { name: string; id: string | null }; // N1*PR + REF*2U
  payee: { name: string; npi: string | null }; // N1*PE
  productionDate: Date | null;
  claims: RemitClaim[];
  providerAdjustments: ProviderAdjustment[];
};

export class X12ParseError extends Error {}

// ── reading ─────────────────────────────────────────

/** X12 "R" decimal → integer cents, without float math. Empty = 0. */
export function parseAmount(value: string | undefined, what: string): number {
  const text = (value ?? "").trim();
  if (text === "") return 0;
  const match = /^(-)?(\d*)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match || (match[2] === "" && match[3] === undefined)) throw new X12ParseError(`${what}: "${text}" isn't a dollar amount`);
  const cents = Number(match[2] || "0") * 100 + Number((match[3] ?? "").padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) throw new X12ParseError(`${what}: amount is too large`);
  return match[1] && cents !== 0 ? -cents : cents;
}

/** CCYYMMDD → UTC midnight. */
export function parseD8(value: string | undefined, what: string): Date {
  const text = (value ?? "").trim();
  const match = /^(\d{4})(\d{2})(\d{2})$/.exec(text);
  const date = match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) : null;
  if (!date || d8(date) !== text) throw new X12ParseError(`${what}: "${text}" isn't a CCYYMMDD date`);
  return date;
}

export type Separators = { element: string; component: string; repetition: string; segment: string };

/** Split an interchange into segments of elements, using the separators declared in ISA. */
export function splitX12(text: string): { separators: Separators; segments: string[][] } {
  const body = text.replace(/^﻿/, "").trimStart();
  if (!body.startsWith("ISA") || body.length < 106) throw new X12ParseError("Not an X12 file: it must start with a 106-character ISA segment");
  const separators: Separators = { element: body[3], repetition: body[82], component: body[104], segment: body[105] };
  const all = Object.values(separators);
  if (new Set(all).size !== all.length || all.some((s) => /[A-Za-z0-9 ]/.test(s))) {
    throw new X12ParseError("The ISA segment declares invalid separators");
  }
  const segments = body
    .split(separators.segment)
    .map((segment) => segment.replace(/[\r\n]/g, ""))
    .filter((segment) => segment.trim() !== "")
    .map((segment) => segment.split(separators.element));
  return { separators, segments };
}

/** Parse an 835. Throws X12ParseError when the file can't be read at all. */
export function parse835(text: string): Remittance835 {
  const { separators, segments } = splitX12(text);
  const at = (index: number) => `segment ${index + 1}`;
  const components = (value: string | undefined) => (value ?? "").split(separators.component);

  const transactions = segments.filter((s) => s[0] === "ST");
  if (transactions.length === 0 || transactions.some((s) => s[1] !== "835")) {
    throw new X12ParseError(`Not an 835 remittance (ST01 is ${transactions[0]?.[1] ?? "missing"})`);
  }
  if (transactions.length > 1) throw new X12ParseError(`The file has ${transactions.length} payments (ST segments). Import one 835 transaction per file.`);

  const isa = segments[0];
  let payment: Remittance835["payment"] | null = null;
  let traceNumber = "";
  let payerIdentifier = "";
  let productionDate: Date | null = null;
  const payer = { name: "", id: null as string | null };
  const payee = { name: "", npi: null as string | null };
  const claims: RemitClaim[] = [];
  const providerAdjustments: ProviderAdjustment[] = [];

  let party: "PR" | "PE" | null = null;
  let claim: RemitClaim | null = null;
  let line: RemitLine | null = null;

  const readCas = (s: string[], index: number): CasAdjustment[] => {
    const adjustments: CasAdjustment[] = [];
    for (let i = 2; i < s.length; i += 3) {
      if (!s[i]) continue;
      adjustments.push({ groupCode: s[1], reasonCode: s[i], amountCents: parseAmount(s[i + 1], `${at(index)} CAS amount`) });
    }
    if (!["CO", "PR", "OA", "PI"].includes(s[1])) throw new X12ParseError(`${at(index)}: unknown CAS group code "${s[1]}"`);
    return adjustments;
  };

  segments.forEach((s, index) => {
    switch (s[0]) {
      case "GS":
        if (s[1] !== "HP") throw new X12ParseError(`${at(index)}: functional group is ${s[1]}, an 835 uses HP`);
        break;
      case "BPR":
        payment = {
          handlingCode: s[1] ?? "",
          amountCents: parseAmount(s[2], `${at(index)} BPR02`),
          method: s[4] ?? "",
          date: parseD8(s[16], `${at(index)} BPR16`),
        };
        break;
      case "TRN":
        traceNumber = s[2] ?? "";
        payerIdentifier = s[3] ?? "";
        break;
      case "DTM":
        if (line) {
          if (s[1] === "472" || s[1] === "150") line.serviceDate = parseD8(s[2], `${at(index)} DTM`);
        } else if (claim) {
          if (s[1] === "232") claim.statementFrom = parseD8(s[2], `${at(index)} DTM`);
          if (s[1] === "233") claim.statementTo = parseD8(s[2], `${at(index)} DTM`);
        } else if (s[1] === "405") {
          productionDate = parseD8(s[2], `${at(index)} DTM`);
        }
        break;
      case "N1":
        party = s[1] === "PR" || s[1] === "PE" ? s[1] : null;
        if (party === "PR") payer.name = s[2] ?? "";
        if (party === "PE") {
          payee.name = s[2] ?? "";
          if (s[3] === "XX") payee.npi = s[4] ?? null;
        }
        break;
      case "REF":
        if (line && s[1] === "6R") line.lineItemControl = s[2] ?? null;
        else if (!claim && party === "PR" && s[1] === "2U") payer.id = s[2] ?? null;
        break;
      case "CLP":
        line = null;
        claim = {
          patientControlNumber: s[1] ?? "",
          statusCode: s[2] ?? "",
          chargeCents: parseAmount(s[3], `${at(index)} CLP03`),
          paidCents: parseAmount(s[4], `${at(index)} CLP04`),
          patientResponsibilityCents: parseAmount(s[5], `${at(index)} CLP05`),
          filingIndicator: s[6] || null,
          payerClaimControlNumber: s[7] || null,
          facilityCode: s[8] || null,
          frequencyCode: s[9] || null,
          patient: null,
          statementFrom: null,
          statementTo: null,
          adjustments: [],
          remarkCodes: [],
          lines: [],
        };
        if (!claim.patientControlNumber) throw new X12ParseError(`${at(index)}: CLP01 (patient control number) is empty`);
        claims.push(claim);
        break;
      case "NM1":
        if (claim && !line && s[1] === "QC") claim.patient = { lastName: s[3] ?? "", firstName: s[4] ?? "", memberId: s[9] || null };
        break;
      case "MOA":
        if (claim) claim.remarkCodes.push(...s.slice(3, 8).filter(Boolean));
        break;
      case "MIA":
        if (claim) claim.remarkCodes.push(...[s[5], ...s.slice(20, 24)].filter((code): code is string => Boolean(code)));
        break;
      case "CAS":
        if (line) line.adjustments.push(...readCas(s, index));
        else if (claim) claim.adjustments.push(...readCas(s, index));
        else throw new X12ParseError(`${at(index)}: CAS outside a claim`);
        break;
      case "SVC": {
        if (!claim) throw new X12ParseError(`${at(index)}: SVC outside a claim`);
        const [qualifier, code, ...modifiers] = components(s[1]);
        const nubc = qualifier === "NU";
        line = {
          procedureCode: nubc ? null : code || null,
          modifiers: nubc ? [] : modifiers.filter(Boolean),
          revenueCode: nubc ? code || null : s[4] || null,
          chargeCents: parseAmount(s[2], `${at(index)} SVC02`),
          paidCents: parseAmount(s[3], `${at(index)} SVC03`),
          units: s[5] ? Number.parseInt(s[5], 10) : null,
          serviceDate: null,
          lineItemControl: null,
          allowedCents: null,
          adjustments: [],
          remarkCodes: [],
        };
        claim.lines.push(line);
        break;
      }
      case "AMT":
        if (line && s[1] === "B6") line.allowedCents = parseAmount(s[2], `${at(index)} AMT02`);
        break;
      case "LQ":
        if (line && s[1] === "HE" && s[2]) line.remarkCodes.push(s[2]);
        break;
      case "PLB":
        claim = null;
        line = null;
        for (let i = 3; i < s.length; i += 2) {
          if (!s[i]) continue;
          const [reasonCode, reference] = components(s[i]);
          providerAdjustments.push({ reasonCode, reference: reference || null, amountCents: parseAmount(s[i + 1], `${at(index)} PLB amount`) });
        }
        break;
      case "SE":
        claim = null;
        line = null;
        break;
    }
  });

  if (!payment) throw new X12ParseError("The 835 has no BPR (payment) segment");
  if (!traceNumber) throw new X12ParseError("The 835 has no TRN (trace number) segment");
  if (!payer.name) throw new X12ParseError("The 835 has no N1*PR (payer) loop");

  return {
    interchangeControlNumber: (isa[13] ?? "").trim(),
    senderId: (isa[6] ?? "").trim(),
    receiverId: (isa[8] ?? "").trim(),
    payment,
    traceNumber,
    payerIdentifier,
    payer,
    payee,
    productionDate,
    claims,
    providerAdjustments,
  };
}

/** ISA/IEA, GS/GE and ST/SE control numbers and counts. */
export function envelopeProblems(text: string): string[] {
  const { segments } = splitX12(text);
  const problems: string[] = [];
  const find = (id: string) => segments.filter((s) => s[0] === id);
  const [isa] = find("ISA");
  const [iea] = find("IEA");
  const [gs] = find("GS");
  const [ge] = find("GE");
  if (!iea) return ["Missing IEA (interchange trailer)"];
  if ((isa[13] ?? "").trim() !== (iea[2] ?? "").trim()) problems.push("ISA13 and IEA02 control numbers differ");
  if (iea[1] !== String(find("GS").length)) problems.push("IEA01 doesn't match the number of GS groups");
  if (!gs || !ge || gs[6] !== ge[2]) problems.push("GS06 and GE02 control numbers differ");
  if (ge && ge[1] !== String(find("ST").length)) problems.push("GE01 doesn't match the number of transactions");
  const st = segments.findIndex((s) => s[0] === "ST");
  const se = segments.findIndex((s) => s[0] === "SE");
  if (st < 0 || se < 0) return [...problems, "Missing ST or SE"];
  if (segments[se][1] !== String(se - st + 1)) problems.push(`SE01 says ${segments[se][1]} segments, counted ${se - st + 1}`);
  if (segments[st][2] !== segments[se][2]) problems.push("ST02 and SE02 control numbers differ");
  return problems;
}

const sum = (adjustments: readonly CasAdjustment[]) => adjustments.reduce((total, a) => total + a.amountCents, 0);

/** Every claim and line must balance, and the payment must equal the claims minus PLB. */
export function balanceProblems(remittance: Remittance835): string[] {
  const problems: string[] = [];
  for (const claim of remittance.claims) {
    const label = `Claim ${claim.patientControlNumber}`;
    const lineAdjustments = claim.lines.flatMap((line) => line.adjustments);
    const adjusted = sum(claim.adjustments) + sum(lineAdjustments);
    if (claim.chargeCents - claim.paidCents !== adjusted) {
      problems.push(`${label}: billed minus paid is ${formatCents(claim.chargeCents - claim.paidCents)}, adjustments add up to ${formatCents(adjusted)}`);
    }
    claim.lines.forEach((line, index) => {
      const lineAdjusted = sum(line.adjustments);
      if (line.chargeCents - line.paidCents !== lineAdjusted) {
        problems.push(`${label} line ${index + 1}: billed minus paid is ${formatCents(line.chargeCents - line.paidCents)}, adjustments add up to ${formatCents(lineAdjusted)}`);
      }
    });
    const patientShare = sum([...claim.adjustments, ...lineAdjustments].filter((a) => a.groupCode === "PR"));
    if (patientShare !== claim.patientResponsibilityCents) {
      problems.push(`${label}: patient responsibility is ${formatCents(claim.patientResponsibilityCents)}, PR adjustments add up to ${formatCents(patientShare)}`);
    }
  }
  const expected = remittance.claims.reduce((total, c) => total + c.paidCents, 0) - remittance.providerAdjustments.reduce((total, p) => total + p.amountCents, 0);
  if (expected !== remittance.payment.amountCents) {
    problems.push(`The payment (BPR02) is ${formatCents(remittance.payment.amountCents)}, but claim payments minus provider adjustments are ${formatCents(expected)}`);
  }
  return problems;
}

export type ReadResult = { ok: true; remittance: Remittance835 } | { ok: false; problems: string[] };

/** Parse and check an 835 the way a payment poster must before trusting it. */
export function readRemittance(text: string): ReadResult {
  try {
    const remittance = parse835(text);
    const problems = [...envelopeProblems(text), ...balanceProblems(remittance)];
    return problems.length > 0 ? { ok: false, problems } : { ok: true, remittance };
  } catch (error) {
    if (error instanceof X12ParseError) return { ok: false, problems: [error.message] };
    throw error;
  }
}

// ── writing (used by the demo payer) ────────────────

export type Build835Input = {
  interchangeControlNumber: number;
  createdAt: Date;
  payer: { name: string; ediPayerId: string; address: Address };
  payee: { name: string; npi: string; taxId: string };
  receiverId: string;
  traceNumber: string;
  payerIdentifier: string; // TRN03: "1" + the payer's 9-digit tax ID
  paymentDate: Date;
  claims: RemitClaim[];
};

export function build835(input: Build835Input): string {
  const stamp = toHospitalDateTimeInput(input.createdAt);
  const ccyymmdd = stamp.slice(0, 10).replaceAll("-", "");
  const hhmm = stamp.slice(11).replace(":", "");
  const control = String(input.interchangeControlNumber).padStart(9, "0");
  const total = input.claims.reduce((sum, c) => sum + c.paidCents, 0);

  const segments: string[] = [];
  const seg = (...elements: (string | number | null | undefined)[]) => {
    const values = elements.map((e) => (e === null || e === undefined ? "" : String(e)));
    while (values.length > 1 && values[values.length - 1] === "") values.pop();
    segments.push(values.join("*"));
  };
  const cas = (adjustments: readonly CasAdjustment[]) => {
    for (const group of ["CO", "PR", "OA", "PI"]) {
      const inGroup = adjustments.filter((a) => a.groupCode === group);
      for (let i = 0; i < inGroup.length; i += 6) {
        seg("CAS", group, ...inGroup.slice(i, i + 6).flatMap((a, j, all) => [a.reasonCode, amount(a.amountCents), j < all.length - 1 ? "" : null]));
      }
    }
  };

  seg("ST", "835", "0001", IMPLEMENTATION_GUIDE_835);
  // BPR: I = remittance with payment, H = notification only (nothing paid). Paper check.
  seg("BPR", total > 0 ? "I" : "H", amount(total), "C", total > 0 ? "CHK" : "NON", ...Array(11).fill(null), d8(input.paymentDate));
  seg("TRN", "1", clean(input.traceNumber, 50), input.payerIdentifier);
  seg("DTM", "405", d8(input.paymentDate));
  seg("N1", "PR", clean(input.payer.name, 60));
  seg("N3", clean(input.payer.address.line1, 55));
  seg("N4", clean(input.payer.address.city, 30), input.payer.address.state, input.payer.address.zip.replace(/\D/g, ""));
  seg("REF", "2U", input.payer.ediPayerId);
  seg("N1", "PE", clean(input.payee.name, 60), "XX", input.payee.npi);
  seg("REF", "TJ", input.payee.taxId.replace(/\D/g, ""));

  if (input.claims.length > 0) seg("LX", "1");
  for (const claim of input.claims) {
    seg(
      "CLP",
      clean(claim.patientControlNumber, 38),
      claim.statusCode,
      amount(claim.chargeCents),
      amount(claim.paidCents),
      claim.patientResponsibilityCents === 0 ? null : amount(claim.patientResponsibilityCents),
      claim.filingIndicator,
      claim.payerClaimControlNumber,
      claim.facilityCode,
      claim.frequencyCode,
    );
    cas(claim.adjustments);
    if (claim.patient) {
      seg("NM1", "QC", "1", clean(claim.patient.lastName, 60), clean(claim.patient.firstName, 35), null, null, null, claim.patient.memberId ? "MI" : null, claim.patient.memberId ? clean(claim.patient.memberId, 80) : null);
    }
    if (claim.remarkCodes.length > 0) seg("MOA", null, null, ...claim.remarkCodes.slice(0, 5));
    if (claim.statementFrom) seg("DTM", "232", d8(claim.statementFrom));
    if (claim.statementTo) seg("DTM", "233", d8(claim.statementTo));
    for (const line of claim.lines) {
      const composite = line.procedureCode ? ["HC", line.procedureCode, ...line.modifiers].join(":") : `NU:${line.revenueCode}`;
      seg("SVC", composite, amount(line.chargeCents), amount(line.paidCents), line.procedureCode ? line.revenueCode : null, line.units);
      if (line.serviceDate) seg("DTM", "472", d8(line.serviceDate));
      cas(line.adjustments);
      if (line.lineItemControl) seg("REF", "6R", line.lineItemControl);
      if (line.allowedCents !== null) seg("AMT", "B6", amount(line.allowedCents));
      for (const remark of line.remarkCodes) seg("LQ", "HE", remark);
    }
  }
  seg("SE", segments.length + 1, "0001");

  const pad = (value: string, length: number) => value.padEnd(length).slice(0, length);
  const sender = input.payer.ediPayerId;
  const isa = [
    "ISA", "00", pad("", 10), "00", pad("", 10),
    "ZZ", pad(sender, 15), "ZZ", pad(input.receiverId, 15),
    ccyymmdd.slice(2), hhmm, "^", "00501", control, "0", "T", ":",
  ].join("*");
  const gs = ["GS", "HP", sender, input.receiverId, ccyymmdd, hhmm, input.interchangeControlNumber, "X", IMPLEMENTATION_GUIDE_835].join("*");
  return [isa, gs, ...segments, `GE*1*${input.interchangeControlNumber}`, `IEA*1*${control}`].map((s) => `${s}~`).join("\n") + "\n";
}
