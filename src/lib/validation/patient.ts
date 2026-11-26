import { z } from "zod";
import { SEX_CODES, US_STATES } from "../codes";
import { ageInYears, hospitalToday } from "../dates";
import { optionalPersonName, optionalText, personName, requiredDate, requiredText } from "./fields";

/** Keeps digits, drops a leading US country code 1. */
const phoneDigits = (value: string) => value.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");

export const patientSchema = z.object({
  firstName: personName("the first name"),
  middleName: optionalPersonName,
  lastName: personName("the last name"),
  dateOfBirth: requiredDate("the date of birth")
    .refine((date) => date <= hospitalToday(), "Date of birth can't be in the future")
    .refine((date) => ageInYears(date) <= 125, "Check the year"),
  sex: z.enum(SEX_CODES, { error: "Choose the patient's sex" }),
  // Only the last 4 digits of an SSN are ever collected or stored.
  ssnLast4: z
    .string()
    .trim()
    .regex(/^(\d{4})?$/, "Enter exactly 4 digits, or leave it empty")
    .transform((value) => value || null),
  phone: z
    .string()
    .transform(phoneDigits)
    .refine((digits) => /^[2-9]\d{2}[2-9]\d{6}$/.test(digits), "Enter a 10-digit US phone number")
    .transform((d) => `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .refine((value) => value === "" || z.email().safeParse(value).success, "Enter a valid email address")
    .transform((value) => value || null),
  addressLine1: requiredText("the street address", 100),
  addressLine2: optionalText(100),
  city: requiredText("the city", 60),
  state: z.enum(US_STATES, { error: "Choose a state" }),
  zip: z.string().trim().regex(/^\d{5}(-\d{4})?$/, "Enter a 5-digit ZIP code (or ZIP+4)"),
});

/** What the form holds (strings). */
export type PatientInput = z.input<typeof patientSchema>;
/** What the server saves (Dates, nulls, formatted phone). */
export type PatientValues = z.output<typeof patientSchema>;
