// Code sets and labels used at registration: UB-04 form locators, X12 values and
// display labels for database enums. Safe to import in client components.
import type {
  AdministrativeSex,
  ClaimStatus,
  ClaimType,
  CoveragePriority,
  EligibilityStatus,
  EncounterStatus,
  EncounterType,
  PayerType,
  SubscriberRelationship,
} from "@/generated/prisma/enums";

/** Keys of a code table as a non-empty tuple, for z.enum(). */
export function codesOf<T extends Record<string, string>>(table: T) {
  return Object.keys(table) as [keyof T & string, ...(keyof T & string)[]];
}

// ── UB-04 ───────────────────────────────────────────

/** FL14 Priority (type) of admission or visit. 4 (newborn) is inpatient only. */
export const ADMISSION_TYPES = {
  "1": "Emergency",
  "2": "Urgent",
  "3": "Elective",
  "5": "Trauma center",
  "9": "Information not available",
} as const;

/** FL15 Point of origin for admission or visit. */
export const POINT_OF_ORIGIN = {
  "1": "Non-health care facility (home, workplace, scene)",
  "2": "Clinic or physician's office",
  "4": "Transfer from a hospital",
  "5": "Transfer from a SNF or assisted living facility",
  "6": "Transfer from another health care facility",
  "8": "Court or law enforcement",
  "9": "Information not available",
  E: "Transfer from an ambulatory surgery center",
  F: "Transfer from a hospice",
} as const;

/** FL17 Patient discharge status. */
export const DISCHARGE_STATUS = {
  "01": "Home or self care",
  "02": "Transferred to a short-term general hospital",
  "03": "Skilled nursing facility (SNF)",
  "06": "Home with home health care",
  "07": "Left against medical advice",
  "09": "Admitted as an inpatient to this hospital",
  "20": "Expired",
  "21": "Court or law enforcement",
  "50": "Hospice, home",
  "51": "Hospice, medical facility",
  "65": "Psychiatric hospital",
} as const;

// ── X12 eligibility (270/271) ───────────────────────

/** Service type codes (EQ01) this app asks about. */
export const SERVICE_TYPES = {
  "30": "Health benefit plan coverage",
  "50": "Hospital, outpatient",
  "86": "Emergency services",
} as const;

/** 271 AAA03 reject reasons the mock payer returns. */
export const ELIGIBILITY_REJECT_REASONS = {
  "72": "Invalid or missing member ID",
  "75": "Subscriber not found",
} as const;

// ── Encounters ──────────────────────────────────────

/** Departments (by code) where each visit type can be registered. */
export const REGISTRATION_DEPARTMENTS: Record<EncounterType, readonly string[]> = {
  EMERGENCY: ["ED"],
  OUTPATIENT: ["CLIN", "LAB", "RAD", "CARD", "INF"],
};

export const CANCEL_REASONS = {
  REGISTERED_IN_ERROR: "Registered in error",
  DUPLICATE: "Duplicate registration",
  WRONG_PATIENT: "Registered to the wrong patient",
} as const;

// ── Enum labels ─────────────────────────────────────

export const SEX_LABELS: Record<AdministrativeSex, string> = { F: "Female", M: "Male", U: "Unknown" };

export const PRIORITY_LABELS: Record<CoveragePriority, string> = {
  PRIMARY: "Primary",
  SECONDARY: "Secondary",
  TERTIARY: "Tertiary",
};

export const RELATIONSHIP_LABELS: Record<SubscriberRelationship, string> = {
  SELF: "Self",
  SPOUSE: "Spouse",
  CHILD: "Child",
  OTHER: "Other",
};

export const PAYER_TYPE_LABELS: Record<PayerType, string> = {
  MEDICARE: "Medicare",
  MEDICARE_ADVANTAGE: "Medicare Advantage",
  MEDICAID: "Medicaid",
  COMMERCIAL: "Commercial",
  TRICARE: "TRICARE",
  WORKERS_COMP: "Workers' comp",
};

export const ENCOUNTER_TYPE_LABELS: Record<EncounterType, string> = {
  EMERGENCY: "Emergency",
  OUTPATIENT: "Outpatient",
};

export const ENCOUNTER_STATUS_LABELS: Record<EncounterStatus, string> = {
  ARRIVED: "In department",
  DISCHARGED: "Awaiting coding",
  CODED: "Ready to bill",
  BILLED: "Billed",
  CANCELLED: "Cancelled",
};

export const ELIGIBILITY_STATUS_LABELS: Record<EligibilityStatus, string> = {
  ACTIVE: "Active",
  INACTIVE: "Inactive",
  NOT_FOUND: "Not found",
};

// Enum values as tuples for z.enum() (kept next to their labels so they can't drift).
export const SEX_CODES = codesOf(SEX_LABELS);
export const PRIORITY_CODES = codesOf(PRIORITY_LABELS);
export const RELATIONSHIP_CODES = codesOf(RELATIONSHIP_LABELS);
export const ENCOUNTER_TYPE_CODES = codesOf(ENCOUNTER_TYPE_LABELS);

/** US states, DC and territories (USPS codes). */
export const US_STATES = [
  "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "DC", "FL", "GA", "HI", "ID", "IL", "IN", "IA",
  "KS", "KY", "LA", "ME", "MD", "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ", "NM",
  "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC", "SD", "TN", "TX", "UT", "VT", "VA", "WA",
  "WV", "WI", "WY", "AS", "GU", "MP", "PR", "VI",
] as const;

// ── Claims ──────────────────────────────────────────

export const CLAIM_TYPE_LABELS: Record<ClaimType, string> = {
  INSTITUTIONAL: "UB-04 · 837I",
  PROFESSIONAL: "CMS-1500 · 837P",
};

export const CLAIM_STATUS_LABELS: Record<ClaimStatus, string> = {
  DRAFT: "Needs attention",
  SCRUBBED: "Ready to submit",
  SUBMITTED: "Submitted",
  ACCEPTED: "Accepted",
  REJECTED: "Rejected",
  PAID: "Paid",
  PARTIALLY_PAID: "Partially paid",
  DENIED: "Denied",
  APPEALED: "Appealed",
  CLOSED: "Closed",
};

export const CLAIM_TYPE_CODES = codesOf(CLAIM_TYPE_LABELS);
