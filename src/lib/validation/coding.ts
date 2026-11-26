import { z } from "zod";
import { ICD10_PATTERN, MAX_FACILITY_DIAGNOSES, MAX_UNITS, normalizeIcd10, parseModifiers } from "../coding";
import { dollarsToCents } from "../money";
import { requiredDate } from "./fields";

export const chargeSchema = z.object({
  chargeCode: z
    .string()
    .trim()
    .min(1, "Choose a charge from the charge master")
    .max(20)
    .regex(/^[A-Z0-9-]+$/, "Choose a charge from the charge master"),
  quantity: z
    .string()
    .trim()
    .regex(/^\d{1,3}$/, `Enter whole units, 1 to ${MAX_UNITS}`)
    .transform(Number)
    .refine((units) => units >= 1, "Enter at least 1 unit"),
  serviceDate: requiredDate("the service date"),
  // Required for professional (doctor) charges; the server checks it against the item type.
  renderingProviderId: z
    .string()
    .trim()
    .refine((value) => value === "" || z.uuid().safeParse(value).success, "Choose the rendering provider")
    .transform((value) => value || null),
  modifiers: z
    .string()
    .superRefine((value, ctx) => {
      const parsed = parseModifiers(value);
      if (!parsed.ok) ctx.addIssue({ code: "custom", message: parsed.message });
    })
    .transform((value) => {
      const parsed = parseModifiers(value);
      return parsed.ok ? parsed.modifiers : [];
    }),
});
export type ChargeInput = z.input<typeof chargeSchema>;

/** The full, ordered diagnosis list for an encounter. The first code is the principal. */
export const diagnosisListSchema = z
  .array(
    z
      .string()
      .transform(normalizeIcd10)
      .pipe(z.string().regex(ICD10_PATTERN, "Not a valid ICD-10-CM code")),
  )
  .max(MAX_FACILITY_DIAGNOSES, `Use ${MAX_FACILITY_DIAGNOSES} diagnoses or fewer`)
  .refine((codes) => new Set(codes).size === codes.length, "Each diagnosis only once");

const MAX_PRICE_CENTS = 10_000_000; // $100,000 per unit

export const priceChangeSchema = z.object({
  newPrice: z
    .string()
    .trim()
    .superRefine((value, ctx) => {
      let cents: number;
      try {
        cents = dollarsToCents(value);
      } catch {
        ctx.addIssue({ code: "custom", message: "Enter a dollar amount, for example 1,250.00" });
        return;
      }
      if (cents <= 0) ctx.addIssue({ code: "custom", message: "The price must be above $0" });
      if (cents > MAX_PRICE_CENTS) ctx.addIssue({ code: "custom", message: "The price can't be above $100,000 per unit" });
    })
    .transform((value) => dollarsToCents(value)),
  effectiveFrom: requiredDate("the date the new price starts"),
});
export type PriceChangeInput = z.input<typeof priceChangeSchema>;
