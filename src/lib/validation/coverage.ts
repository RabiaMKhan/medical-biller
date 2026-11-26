import { z } from "zod";
import type { PayerType } from "@/generated/prisma/enums";
import { codesOf, PRIORITY_CODES, RELATIONSHIP_CODES, SERVICE_TYPES } from "../codes";
import { hospitalToday } from "../dates";
import { isValidMbi } from "../identifiers";
import { optionalDate, optionalPersonName, optionalText, recordId, requiredDate } from "./fields";

export const coverageSchema = z
  .object({
    payerId: recordId("Choose the insurance payer"),
    priority: z.enum(PRIORITY_CODES, { error: "Choose the billing order" }),
    memberId: z
      .string()
      .trim()
      .toUpperCase()
      .min(2, "Enter the member ID from the insurance card")
      .max(30, "Use 30 characters or fewer")
      .regex(/^[A-Z0-9-]+$/, "Use letters, numbers and dashes only"),
    groupNumber: optionalText(30),
    planName: optionalText(60),
    subscriberRelationship: z.enum(RELATIONSHIP_CODES, { error: "Choose the patient's relationship" }),
    // Needed only when someone else (a parent or spouse) holds the policy.
    subscriberFirstName: optionalPersonName,
    subscriberLastName: optionalPersonName,
    subscriberDateOfBirth: optionalDate,
    effectiveFrom: requiredDate("the start date"),
    effectiveTo: optionalDate,
  })
  .superRefine((value, ctx) => {
    if (value.subscriberRelationship !== "SELF") {
      if (!value.subscriberFirstName) {
        ctx.addIssue({ code: "custom", path: ["subscriberFirstName"], message: "Enter the subscriber's first name" });
      }
      if (!value.subscriberLastName) {
        ctx.addIssue({ code: "custom", path: ["subscriberLastName"], message: "Enter the subscriber's last name" });
      }
      if (!value.subscriberDateOfBirth) {
        ctx.addIssue({ code: "custom", path: ["subscriberDateOfBirth"], message: "Enter the subscriber's date of birth" });
      } else if (value.subscriberDateOfBirth > hospitalToday()) {
        ctx.addIssue({ code: "custom", path: ["subscriberDateOfBirth"], message: "Date of birth can't be in the future" });
      }
    }
    if (value.effectiveTo && value.effectiveTo < value.effectiveFrom) {
      ctx.addIssue({ code: "custom", path: ["effectiveTo"], message: "End date must be on or after the start date" });
    }
  });

export type CoverageInput = z.input<typeof coverageSchema>;
export type CoverageValues = z.output<typeof coverageSchema>;

export const endCoverageSchema = z.object({ effectiveTo: requiredDate("the last day of coverage") });
export type EndCoverageInput = z.input<typeof endCoverageSchema>;

export const eligibilitySchema = z.object({
  serviceDate: requiredDate("the date of service"),
  serviceTypeCode: z.enum(codesOf(SERVICE_TYPES), { error: "Choose the service type" }),
});
export type EligibilityInput = z.input<typeof eligibilitySchema>;

/** Payer-specific member ID rules. Returns an error message, or null when the ID looks right. */
export function memberIdProblem(payerType: PayerType, memberId: string): string | null {
  if (payerType === "MEDICARE" && !isValidMbi(memberId)) {
    return "Medicare member IDs are 11-character MBIs, for example 1EG4-TE5-MK73";
  }
  return null;
}
