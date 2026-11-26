// Reference data for the demo hospital. Everything here is fictional except
// public code sets: ICD-10-CM (public domain), HCPCS Level II and UB-04 revenue codes.
// CPT codes use our own short labels, because official CPT descriptors are AMA-copyrighted.
import type { PayerType } from "../src/generated/prisma/enums";

export const FACILITY = {
  name: "Maple Ridge General Hospital",
  taxId: "00-0000001", // obviously fake EIN
  taxonomyCode: "282N00000X", // General Acute Care Hospital
  addressLine1: "1200 Ridge Parkway",
  city: "Springfield",
  state: "IL",
  zip: "62704",
  phone: "(217) 555-0100",
};

export const DEPARTMENTS = [
  { code: "ED", name: "Emergency Department" },
  { code: "CLIN", name: "Outpatient Clinic" },
  { code: "LAB", name: "Laboratory" },
  { code: "RAD", name: "Radiology" },
  { code: "CARD", name: "Cardiology" },
  { code: "INF", name: "Infusion" },
  { code: "PHARM", name: "Pharmacy" },
] as const;

export const REVENUE_CODES: [string, string][] = [
  ["0250", "Pharmacy, general"],
  ["0255", "Pharmacy, drugs incident to radiology"],
  ["0258", "Pharmacy, IV solutions"],
  ["0260", "IV therapy, general"],
  ["0300", "Laboratory, general"],
  ["0301", "Laboratory, chemistry"],
  ["0305", "Laboratory, hematology"],
  ["0306", "Laboratory, bacteriology and microbiology"],
  ["0320", "Diagnostic X-ray, general"],
  ["0350", "CT scan, general"],
  ["0450", "Emergency room, general"],
  ["0510", "Clinic, general"],
  ["0636", "Drugs requiring detailed coding"],
  ["0730", "EKG/ECG, general"],
  ["0761", "Treatment room"],
];

type ChargeSeed = {
  chargeCode: string;
  department: (typeof DEPARTMENTS)[number]["code"];
  revenueCode: string;
  code: string;
  system: "CPT" | "HCPCS";
  label: string;
  priceDollars: number;
};

/**
 * Codes billers may need on a corrected claim that no CDM item uses yet.
 * G0463: Medicare pays hospital outpatient clinic visits under this HCPCS, not 99202–99215.
 */
export const EXTRA_PROCEDURE_CODES = [{ code: "G0463", system: "HCPCS" as const, label: "Hospital outpatient clinic visit (Medicare)" }];

// Charge description master (CDM): hospital price list.
export const CHARGES: ChargeSeed[] = [
  { chargeCode: "ED-LVL1", department: "ED", revenueCode: "0450", code: "99281", system: "CPT", label: "ED visit, level 1", priceDollars: 350 },
  { chargeCode: "ED-LVL2", department: "ED", revenueCode: "0450", code: "99282", system: "CPT", label: "ED visit, level 2", priceDollars: 650 },
  { chargeCode: "ED-LVL3", department: "ED", revenueCode: "0450", code: "99283", system: "CPT", label: "ED visit, level 3", priceDollars: 1150 },
  { chargeCode: "ED-LVL4", department: "ED", revenueCode: "0450", code: "99284", system: "CPT", label: "ED visit, level 4", priceDollars: 1950 },
  { chargeCode: "ED-LVL5", department: "ED", revenueCode: "0450", code: "99285", system: "CPT", label: "ED visit, level 5", priceDollars: 3100 },
  { chargeCode: "ED-REPAIR", department: "ED", revenueCode: "0450", code: "12002", system: "CPT", label: "Simple wound repair, 2.6 to 7.5 cm", priceDollars: 780 },
  { chargeCode: "ED-SPLINT", department: "ED", revenueCode: "0450", code: "29515", system: "CPT", label: "Short leg splint", priceDollars: 390 },
  { chargeCode: "CLN-NEW3", department: "CLIN", revenueCode: "0510", code: "99203", system: "CPT", label: "Clinic visit, new patient, level 3", priceDollars: 280 },
  { chargeCode: "CLN-NEW4", department: "CLIN", revenueCode: "0510", code: "99204", system: "CPT", label: "Clinic visit, new patient, level 4", priceDollars: 420 },
  { chargeCode: "CLN-EST3", department: "CLIN", revenueCode: "0510", code: "99213", system: "CPT", label: "Clinic visit, established patient, level 3", priceDollars: 210 },
  { chargeCode: "CLN-EST4", department: "CLIN", revenueCode: "0510", code: "99214", system: "CPT", label: "Clinic visit, established patient, level 4", priceDollars: 320 },
  { chargeCode: "LAB-VENI", department: "LAB", revenueCode: "0300", code: "36415", system: "CPT", label: "Blood draw (venipuncture)", priceDollars: 35 },
  { chargeCode: "LAB-CBC", department: "LAB", revenueCode: "0305", code: "85025", system: "CPT", label: "Complete blood count with differential", priceDollars: 95 },
  { chargeCode: "LAB-CMP", department: "LAB", revenueCode: "0301", code: "80053", system: "CPT", label: "Comprehensive metabolic panel", priceDollars: 185 },
  { chargeCode: "LAB-BMP", department: "LAB", revenueCode: "0301", code: "80048", system: "CPT", label: "Basic metabolic panel", priceDollars: 140 },
  { chargeCode: "LAB-TROP", department: "LAB", revenueCode: "0301", code: "84484", system: "CPT", label: "Troponin, quantitative", priceDollars: 160 },
  { chargeCode: "LAB-UA", department: "LAB", revenueCode: "0300", code: "81003", system: "CPT", label: "Urinalysis, automated", priceDollars: 60 },
  { chargeCode: "LAB-STREP", department: "LAB", revenueCode: "0306", code: "87880", system: "CPT", label: "Rapid strep A test", priceDollars: 75 },
  { chargeCode: "LAB-COVID", department: "LAB", revenueCode: "0306", code: "87635", system: "CPT", label: "COVID-19 PCR test", priceDollars: 210 },
  { chargeCode: "RAD-CXR2", department: "RAD", revenueCode: "0320", code: "71046", system: "CPT", label: "Chest X-ray, 2 views", priceDollars: 420 },
  { chargeCode: "RAD-ANK3", department: "RAD", revenueCode: "0320", code: "73610", system: "CPT", label: "Ankle X-ray, 3 or more views", priceDollars: 360 },
  { chargeCode: "RAD-HND3", department: "RAD", revenueCode: "0320", code: "73130", system: "CPT", label: "Hand X-ray, 3 or more views", priceDollars: 340 },
  { chargeCode: "CT-HEAD", department: "RAD", revenueCode: "0350", code: "70450", system: "CPT", label: "CT head, without contrast", priceDollars: 2450 },
  { chargeCode: "CT-ABDP", department: "RAD", revenueCode: "0350", code: "74177", system: "CPT", label: "CT abdomen and pelvis, with contrast", priceDollars: 4800 },
  { chargeCode: "CARD-ECG", department: "CARD", revenueCode: "0730", code: "93005", system: "CPT", label: "ECG, tracing only", priceDollars: 240 },
  { chargeCode: "INF-PUSH", department: "INF", revenueCode: "0260", code: "96374", system: "CPT", label: "IV push, first drug", priceDollars: 310 },
  { chargeCode: "INF-HYD", department: "INF", revenueCode: "0260", code: "96360", system: "CPT", label: "IV hydration, first hour", priceDollars: 420 },
  { chargeCode: "PHM-KETO", department: "PHARM", revenueCode: "0636", code: "J1885", system: "HCPCS", label: "Ketorolac injection, per 15 mg", priceDollars: 65 },
  { chargeCode: "PHM-ONDAN", department: "PHARM", revenueCode: "0636", code: "J2405", system: "HCPCS", label: "Ondansetron injection, per 1 mg", priceDollars: 12 },
  { chargeCode: "PHM-DEXA", department: "PHARM", revenueCode: "0636", code: "J1100", system: "HCPCS", label: "Dexamethasone injection, per 1 mg", priceDollars: 8 },
  { chargeCode: "PHM-NS1000", department: "PHARM", revenueCode: "0258", code: "J7030", system: "HCPCS", label: "Normal saline, 1000 cc", priceDollars: 95 },
  { chargeCode: "PHM-CONTR", department: "PHARM", revenueCode: "0255", code: "Q9967", system: "HCPCS", label: "Low-osmolar contrast, per ml", priceDollars: 3 },
];

// ICD-10-CM, stored without the dot.
export const DIAGNOSES: [string, string][] = [
  ["R079", "Chest pain, unspecified"],
  ["R0789", "Other chest pain"],
  ["R109", "Unspecified abdominal pain"],
  ["R1031", "Right lower quadrant pain"],
  ["R519", "Headache, unspecified"],
  ["R112", "Nausea with vomiting, unspecified"],
  ["R509", "Fever, unspecified"],
  ["R55", "Syncope and collapse"],
  ["R0602", "Shortness of breath"],
  ["J069", "Acute upper respiratory infection, unspecified"],
  ["J020", "Streptococcal pharyngitis"],
  ["J029", "Acute pharyngitis, unspecified"],
  ["J189", "Pneumonia, unspecified organism"],
  ["J45901", "Unspecified asthma with (acute) exacerbation"],
  ["U071", "COVID-19"],
  ["N390", "Urinary tract infection, site not specified"],
  ["K529", "Noninfective gastroenteritis and colitis, unspecified"],
  ["K3580", "Unspecified acute appendicitis"],
  ["S93401A", "Sprain of unspecified ligament of right ankle, initial encounter"],
  ["S93402A", "Sprain of unspecified ligament of left ankle, initial encounter"],
  ["S61411A", "Laceration without foreign body of right hand, initial encounter"],
  ["S0181XA", "Laceration without foreign body of other part of head, initial encounter"],
  ["S060X0A", "Concussion without loss of consciousness, initial encounter"],
  ["I10", "Essential (primary) hypertension"],
  ["E119", "Type 2 diabetes mellitus without complications"],
  ["E1165", "Type 2 diabetes mellitus with hyperglycemia"],
  ["I4891", "Unspecified atrial fibrillation"],
  ["I214", "Non-ST elevation (NSTEMI) myocardial infarction"],
  ["E860", "Dehydration"],
  ["M5450", "Low back pain, unspecified"],
  ["F419", "Anxiety disorder, unspecified"],
  ["Z0000", "Encounter for general adult medical examination without abnormal findings"],
  ["Z23", "Encounter for immunization"],
  ["W19XXXA", "Unspecified fall, initial encounter"],
  // Added in milestone 3 (seeded again on every run, duplicates skipped)
  ["R42", "Dizziness and giddiness"],
  ["R0600", "Dyspnea, unspecified"],
  ["R1013", "Epigastric pain"],
  ["R1110", "Vomiting, unspecified"],
  ["J111", "Influenza due to unidentified influenza virus with other respiratory manifestations"],
  ["B349", "Viral infection, unspecified"],
  ["S0990XA", "Unspecified injury of head, initial encounter"],
  ["T07XXXA", "Unspecified multiple injuries, initial encounter"],
  ["Z7901", "Long term (current) use of anticoagulants"],
  ["Z87891", "Personal history of nicotine dependence"],
  // External cause codes (V00-Y99): they explain how an injury happened and can
  // never be the first-listed diagnosis.
  ["V4352XA", "Car driver injured in collision with other car in traffic accident, initial encounter"],
  ["W010XXA", "Fall on same level from slipping, tripping and stumbling without subsequent striking against object, initial encounter"],
  ["W260XXA", "Contact with knife, initial encounter"],
];

type PayerSeed = {
  name: string;
  ediPayerId: string;
  type: PayerType;
  timelyFilingDays: number;
  requiresPriorAuth: boolean;
};

// Fictional payers. EDI payer IDs are made up.
export const PAYERS: PayerSeed[] = [
  { name: "Medicare Part B (Demo MAC)", ediPayerId: "DMO01", type: "MEDICARE", timelyFilingDays: 365, requiresPriorAuth: false },
  { name: "State Medicaid (Demo)", ediPayerId: "DMO02", type: "MEDICAID", timelyFilingDays: 180, requiresPriorAuth: false },
  { name: "Pioneer Advantage Plan", ediPayerId: "DMO03", type: "MEDICARE_ADVANTAGE", timelyFilingDays: 365, requiresPriorAuth: true },
  { name: "Lakeview Health Plan", ediPayerId: "DMO10", type: "COMMERCIAL", timelyFilingDays: 180, requiresPriorAuth: true },
  { name: "Summit Mutual Insurance", ediPayerId: "DMO11", type: "COMMERCIAL", timelyFilingDays: 90, requiresPriorAuth: false },
  { name: "Evergreen Health Partners", ediPayerId: "DMO12", type: "COMMERCIAL", timelyFilingDays: 120, requiresPriorAuth: true },
  { name: "Keystone Workers' Comp Fund", ediPayerId: "DMO20", type: "WORKERS_COMP", timelyFilingDays: 365, requiresPriorAuth: false },
];

export const PROVIDER_SPECIALTIES = {
  emergency: { specialty: "Emergency Medicine", taxonomyCode: "207P00000X" },
  family: { specialty: "Family Medicine", taxonomyCode: "207Q00000X" },
  internal: { specialty: "Internal Medicine", taxonomyCode: "207R00000X" },
  radiology: { specialty: "Diagnostic Radiology", taxonomyCode: "2085R0202X" },
  nursePractitioner: { specialty: "Nurse Practitioner", taxonomyCode: "363L00000X" },
  physicianAssistant: { specialty: "Physician Assistant", taxonomyCode: "363A00000X" },
} as const;

export const ED_COMPLAINTS = [
  "Chest pain",
  "Abdominal pain",
  "Shortness of breath",
  "Ankle injury",
  "Hand laceration",
  "Fever",
  "Headache",
  "Fall",
  "Nausea and vomiting",
  "Motor vehicle collision",
  "Dizziness",
  "Sore throat",
];

export const CLINIC_COMPLAINTS = [
  "Annual physical",
  "Diabetes follow-up",
  "Blood pressure check",
  "Sore throat",
  "Cough",
  "Low back pain",
  "Medication review",
];

/**
 * Typical charges and diagnoses per reason for visit, used to seed "charge drops"
 * (charges sent by department systems) and finished coding for older visits.
 * Charges are [CDM charge code, quantity, modifiers?]. Diagnosis options are picked
 * at random; the first code of each option is the principal diagnosis.
 */
type CodingProfile = {
  charges: [string, number, string[]?][];
  diagnoses: string[][];
};

export const CODING_PROFILES: Record<string, CodingProfile> = {
  // ED
  "Chest pain": {
    charges: [["ED-LVL4", 1], ["LAB-TROP", 1], ["LAB-BMP", 1], ["LAB-CBC", 1], ["CARD-ECG", 1], ["RAD-CXR2", 1]],
    diagnoses: [["R079"], ["R0789", "I10"], ["R079", "Z87891"], ["I214", "I10", "E119"]],
  },
  "Abdominal pain": {
    charges: [["ED-LVL4", 1], ["LAB-CBC", 1], ["LAB-CMP", 1], ["LAB-UA", 1], ["CT-ABDP", 1], ["PHM-CONTR", 100], ["INF-PUSH", 1], ["PHM-ONDAN", 4]],
    diagnoses: [["R109"], ["R1031"], ["R1013"], ["K3580"]],
  },
  "Shortness of breath": {
    charges: [["ED-LVL4", 1], ["RAD-CXR2", 1], ["LAB-CBC", 1], ["LAB-BMP", 1], ["LAB-COVID", 1]],
    diagnoses: [["R0602"], ["J189"], ["J45901"], ["U071"], ["R0600", "Z87891"]],
  },
  "Ankle injury": {
    charges: [["ED-LVL3", 1, ["25"]], ["RAD-ANK3", 1], ["ED-SPLINT", 1]],
    diagnoses: [["S93401A", "W010XXA"], ["S93402A", "W010XXA"]],
  },
  "Hand laceration": {
    charges: [["ED-LVL3", 1, ["25"]], ["ED-REPAIR", 1]],
    diagnoses: [["S61411A", "W260XXA"]],
  },
  Fever: {
    charges: [["ED-LVL3", 1], ["LAB-CBC", 1], ["LAB-UA", 1], ["LAB-COVID", 1]],
    diagnoses: [["R509"], ["N390"], ["J069"], ["J111"], ["B349"]],
  },
  Headache: {
    charges: [["ED-LVL3", 1], ["INF-PUSH", 1], ["PHM-KETO", 2]],
    diagnoses: [["R519"], ["R519", "I10"]],
  },
  Fall: {
    charges: [["ED-LVL4", 1], ["CT-HEAD", 1], ["RAD-CXR2", 1]],
    diagnoses: [["S0990XA", "W19XXXA"], ["S060X0A", "W19XXXA", "Z7901"]],
  },
  "Nausea and vomiting": {
    charges: [["ED-LVL3", 1], ["LAB-BMP", 1], ["INF-HYD", 1], ["PHM-NS1000", 1], ["PHM-ONDAN", 4]],
    diagnoses: [["R112", "E860"], ["K529", "E860"], ["R1110"]],
  },
  "Motor vehicle collision": {
    charges: [["ED-LVL4", 1], ["CT-HEAD", 1], ["RAD-CXR2", 1]],
    diagnoses: [["S060X0A", "V4352XA"], ["T07XXXA", "V4352XA"]],
  },
  Dizziness: {
    charges: [["ED-LVL3", 1], ["CARD-ECG", 1], ["LAB-BMP", 1]],
    diagnoses: [["R42"], ["R55", "I4891"]],
  },
  "Sore throat": {
    charges: [["ED-LVL2", 1], ["LAB-STREP", 1]],
    diagnoses: [["J020"], ["J029"]],
  },
  // Outpatient clinic
  "Annual physical": {
    charges: [["CLN-EST3", 1], ["LAB-VENI", 1], ["LAB-CMP", 1]],
    diagnoses: [["Z0000"], ["Z0000", "I10"]],
  },
  "Diabetes follow-up": {
    charges: [["CLN-EST4", 1], ["LAB-VENI", 1], ["LAB-CMP", 1]],
    diagnoses: [["E119", "I10"], ["E1165"]],
  },
  "Blood pressure check": { charges: [["CLN-EST3", 1]], diagnoses: [["I10"]] },
  Cough: { charges: [["CLN-EST3", 1], ["RAD-CXR2", 1]], diagnoses: [["J069"], ["B349"]] },
  "Low back pain": { charges: [["CLN-EST3", 1]], diagnoses: [["M5450"]] },
  "Medication review": { charges: [["CLN-EST3", 1]], diagnoses: [["I10", "E119"], ["I4891", "Z7901"]] },
};

/** Clinic sore throat visits use the clinic E/M, not the ED level. */
export const CLINIC_PROFILE_OVERRIDES: Record<string, CodingProfile> = {
  "Sore throat": { charges: [["CLN-EST3", 1], ["LAB-STREP", 1]], diagnoses: [["J020"], ["J029"]] },
};

// ── Professional fee schedule (milestone 4) ──────────
// The doctors' price list: billed on the CMS-1500 / 837P, no revenue codes.
// Imaging reads carry modifier 26 (professional component); the hospital bills
// the technical side on its UB-04.
export const PROFESSIONAL_CHARGES: Omit<ChargeSeed, "revenueCode">[] = [
  { chargeCode: "PRO-ED1", department: "ED", code: "99281", system: "CPT", label: "ED physician visit, level 1", priceDollars: 95 },
  { chargeCode: "PRO-ED2", department: "ED", code: "99282", system: "CPT", label: "ED physician visit, level 2", priceDollars: 160 },
  { chargeCode: "PRO-ED3", department: "ED", code: "99283", system: "CPT", label: "ED physician visit, level 3", priceDollars: 260 },
  { chargeCode: "PRO-ED4", department: "ED", code: "99284", system: "CPT", label: "ED physician visit, level 4", priceDollars: 420 },
  { chargeCode: "PRO-ED5", department: "ED", code: "99285", system: "CPT", label: "ED physician visit, level 5", priceDollars: 610 },
  { chargeCode: "PRO-REPAIR", department: "ED", code: "12002", system: "CPT", label: "Simple wound repair, physician", priceDollars: 310 },
  { chargeCode: "PRO-SPLINT", department: "ED", code: "29515", system: "CPT", label: "Short leg splint, physician", priceDollars: 140 },
  { chargeCode: "PRO-CLN-NEW3", department: "CLIN", code: "99203", system: "CPT", label: "Office visit, new patient, level 3", priceDollars: 190 },
  { chargeCode: "PRO-CLN-NEW4", department: "CLIN", code: "99204", system: "CPT", label: "Office visit, new patient, level 4", priceDollars: 290 },
  { chargeCode: "PRO-CLN-EST3", department: "CLIN", code: "99213", system: "CPT", label: "Office visit, established patient, level 3", priceDollars: 150 },
  { chargeCode: "PRO-CLN-EST4", department: "CLIN", code: "99214", system: "CPT", label: "Office visit, established patient, level 4", priceDollars: 220 },
  { chargeCode: "PRO-CXR2", department: "RAD", code: "71046", system: "CPT", label: "Chest X-ray read, 2 views", priceDollars: 65 },
  { chargeCode: "PRO-ANK3", department: "RAD", code: "73610", system: "CPT", label: "Ankle X-ray read", priceDollars: 45 },
  { chargeCode: "PRO-HND3", department: "RAD", code: "73130", system: "CPT", label: "Hand X-ray read", priceDollars: 45 },
  { chargeCode: "PRO-CTHEAD", department: "RAD", code: "70450", system: "CPT", label: "CT head read", priceDollars: 180 },
  { chargeCode: "PRO-CTABDP", department: "RAD", code: "74177", system: "CPT", label: "CT abdomen and pelvis read", priceDollars: 320 },
  { chargeCode: "PRO-ECG", department: "CARD", code: "93010", system: "CPT", label: "ECG interpretation and report", priceDollars: 35 },
];

/** Procedure codes used only by the professional fee schedule. */
export const PROFESSIONAL_ONLY_CODES: { code: string; system: "CPT"; label: string }[] = [
  { code: "93010", system: "CPT", label: "ECG interpretation and report only" },
];

/** Facility charge → the doctor's charge for the same service, and who does the work. */
export const PROFESSIONAL_FOR_FACILITY: Record<string, { chargeCode: string; renderedBy: "attending" | "radiologist"; modifiers?: string[] }> = {
  "ED-LVL1": { chargeCode: "PRO-ED1", renderedBy: "attending" },
  "ED-LVL2": { chargeCode: "PRO-ED2", renderedBy: "attending" },
  "ED-LVL3": { chargeCode: "PRO-ED3", renderedBy: "attending" },
  "ED-LVL4": { chargeCode: "PRO-ED4", renderedBy: "attending" },
  "ED-LVL5": { chargeCode: "PRO-ED5", renderedBy: "attending" },
  "ED-REPAIR": { chargeCode: "PRO-REPAIR", renderedBy: "attending" },
  "ED-SPLINT": { chargeCode: "PRO-SPLINT", renderedBy: "attending" },
  "CLN-NEW3": { chargeCode: "PRO-CLN-NEW3", renderedBy: "attending" },
  "CLN-NEW4": { chargeCode: "PRO-CLN-NEW4", renderedBy: "attending" },
  "CLN-EST3": { chargeCode: "PRO-CLN-EST3", renderedBy: "attending" },
  "CLN-EST4": { chargeCode: "PRO-CLN-EST4", renderedBy: "attending" },
  "RAD-CXR2": { chargeCode: "PRO-CXR2", renderedBy: "radiologist", modifiers: ["26"] },
  "RAD-ANK3": { chargeCode: "PRO-ANK3", renderedBy: "radiologist", modifiers: ["26"] },
  "RAD-HND3": { chargeCode: "PRO-HND3", renderedBy: "radiologist", modifiers: ["26"] },
  "CT-HEAD": { chargeCode: "PRO-CTHEAD", renderedBy: "radiologist", modifiers: ["26"] },
  "CT-ABDP": { chargeCode: "PRO-CTABDP", renderedBy: "radiologist", modifiers: ["26"] },
  "CARD-ECG": { chargeCode: "PRO-ECG", renderedBy: "attending" },
};
