// Registration staff search the way they ask a patient at the desk:
// "M1000123", "smith 03/14/1980", "Maria Lopez", or a hospital account number.
// Every term must match, so adding a DOB narrows a common last name.
import { parseDateOnly } from "./dates";

export type PatientSearchCriteria = {
  mrn: string | null;
  accountNumber: string | null;
  dateOfBirth: Date | null;
  /** Each name term must match the start of the first or the last name. */
  names: string[];
};

export type ParsedSearch = { ok: true; criteria: PatientSearchCriteria } | { ok: false; message: string };

const MRN = /^m?\d{7}$/i;
const ACCOUNT_NUMBER = /^\d{10}$/;
const US_DATE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const NAME = /^\p{L}[\p{L}\p{M}'-]*$/u;
const MAX_TERMS = 4;

const HOW_TO_SEARCH = "Search by MRN (M1000001), account number, name, or date of birth (MM/DD/YYYY).";

export function parsePatientSearch(query: string): ParsedSearch {
  const terms = query.split(/[\s,]+/).filter(Boolean);
  if (terms.length === 0) return { ok: false, message: HOW_TO_SEARCH };
  if (terms.length > MAX_TERMS) return { ok: false, message: `Use ${MAX_TERMS} search terms or fewer.` };

  const criteria: PatientSearchCriteria = { mrn: null, accountNumber: null, dateOfBirth: null, names: [] };

  for (const term of terms) {
    if (MRN.test(term)) {
      criteria.mrn = `M${term.replace(/^m/i, "")}`;
      continue;
    }
    if (ACCOUNT_NUMBER.test(term)) {
      criteria.accountNumber = term;
      continue;
    }
    const usDate = US_DATE.exec(term);
    if (usDate || ISO_DATE.test(term)) {
      const iso = usDate ? `${usDate[3]}-${usDate[1].padStart(2, "0")}-${usDate[2].padStart(2, "0")}` : term;
      const date = parseDateOnly(iso);
      if (!date) return { ok: false, message: "That date doesn't exist. Use MM/DD/YYYY." };
      criteria.dateOfBirth = date;
      continue;
    }
    if (NAME.test(term)) {
      criteria.names.push(term);
      continue;
    }
    return { ok: false, message: HOW_TO_SEARCH };
  }

  // A single letter would list half the hospital: ask for more unless an ID or DOB narrows it.
  const hasIdentifier = criteria.mrn || criteria.accountNumber || criteria.dateOfBirth;
  if (!hasIdentifier && !criteria.names.some((name) => name.length >= 2)) {
    return { ok: false, message: "Enter at least 2 letters of a name." };
  }
  return { ok: true, criteria };
}
