import { z } from "zod";
import { ADMISSION_TYPES, CANCEL_REASONS, codesOf, DISCHARGE_STATUS, ENCOUNTER_TYPE_CODES, POINT_OF_ORIGIN } from "../codes";
import { hospitalDateTime, recordId, requiredText } from "./fields";

/** Clocks on registration PCs drift a little, so allow 5 minutes. */
const CLOCK_SKEW_MS = 5 * 60_000;
const LATE_REGISTRATION_LIMIT_MS = 30 * 24 * 60 * 60_000;

const notInFuture = (date: Date) => date.getTime() <= Date.now() + CLOCK_SKEW_MS;

export const encounterSchema = z.object({
  type: z.enum(ENCOUNTER_TYPE_CODES, { error: "Choose the visit type" }),
  departmentId: recordId("Choose the department"),
  attendingProviderId: recordId("Choose the attending provider"),
  arrivedAt: hospitalDateTime("the arrival time")
    .refine(notInFuture, "Arrival time can't be in the future")
    .refine(
      (date) => date.getTime() >= Date.now() - LATE_REGISTRATION_LIMIT_MS,
      "Arrival was more than 30 days ago. Late registrations go through a supervisor.",
    ),
  chiefComplaint: requiredText("the reason for the visit", 200),
  admissionTypeCode: z.enum(codesOf(ADMISSION_TYPES), { error: "Choose the admission type" }),
  pointOfOriginCode: z.enum(codesOf(POINT_OF_ORIGIN), { error: "Choose the point of origin" }),
});
export type EncounterInput = z.input<typeof encounterSchema>;
export type EncounterValues = z.output<typeof encounterSchema>;

export const dischargeSchema = z.object({
  dischargedAt: hospitalDateTime("the discharge time").refine(notInFuture, "Discharge time can't be in the future"),
  dischargeStatusCode: z.enum(codesOf(DISCHARGE_STATUS), { error: "Choose the discharge status" }),
});
export type DischargeInput = z.input<typeof dischargeSchema>;

export const cancelEncounterSchema = z.object({
  reason: z.enum(codesOf(CANCEL_REASONS), { error: "Choose a reason" }),
});
export type CancelEncounterInput = z.input<typeof cancelEncounterSchema>;
