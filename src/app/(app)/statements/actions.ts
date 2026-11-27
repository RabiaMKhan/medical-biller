"use server";
import { refresh } from "next/cache";
import { z } from "zod";
import { actionError, type ActionResult } from "@/lib/action-result";
import { hospitalToday, parseDateOnly } from "@/lib/dates";
import { dollarsToCents } from "@/lib/money";
import { looksLikeCardNumber } from "@/lib/patient-billing/rules";
import { billSelfPay, createPatientStatement, postPatientPayment, runStatementCycle } from "@/lib/patient-billing/service";
import { requirePermission } from "@/lib/session";
import { recordId } from "@/lib/validation/fields";

/** UC-16: one statement for one patient. */
export async function createStatementAction(patientId: unknown): Promise<ActionResult<{ statementId: string }>> {
  const user = await requirePermission({ payment: ["post"] });
  const id = recordId("Patient not found").safeParse(patientId);
  if (!id.success) return actionError("Patient not found.");
  const result = await createPatientStatement(user, id.data);
  if (!result.ok) return actionError(result.error);
  refresh();
  return { ok: true, data: { statementId: result.value } };
}

/** The statement run: every patient who owes money and hasn't had a statement this cycle. */
export async function runStatementCycleAction(): Promise<ActionResult<{ created: number }>> {
  const user = await requirePermission({ payment: ["post"] });
  const result = await runStatementCycle(user);
  if (!result.ok) return actionError(result.error);
  refresh();
  return { ok: true, data: result.value };
}

const paymentSchema = z.object({
  patientId: recordId("Patient not found"),
  amount: z
    .string()
    .trim()
    .transform((value, ctx) => {
      try {
        const cents = dollarsToCents(value);
        if (cents > 0) return cents;
      } catch {}
      ctx.addIssue({ code: "custom", message: "Enter an amount above $0, like 25.00" });
      return z.NEVER;
    }),
  method: z.enum(["CASH", "CHECK", "CARD", "ONLINE"], "Choose how the patient paid"),
  reference: z
    .string()
    .trim()
    .max(40, "Use 40 characters or fewer")
    .refine((value) => !looksLikeCardNumber(value), "Never type a card number. Use the authorization code or the last 4 digits only.")
    .transform((value) => value || null),
  receivedOn: z
    .string()
    .transform((value, ctx) => {
      const date = parseDateOnly(value);
      if (date && date <= hospitalToday()) return date;
      ctx.addIssue({ code: "custom", message: "Enter the date the payment arrived (not in the future)" });
      return z.NEVER;
    }),
});

/** A patient pays at the desk, by mail or online. */
export async function postPatientPaymentAction(input: unknown): Promise<ActionResult<{ receiptNumber: string; visits: number }>> {
  const user = await requirePermission({ payment: ["post"] });
  const parsed = paymentSchema.safeParse(input);
  if (!parsed.success) return actionError(parsed.error.issues[0]?.message ?? "Check the payment.");
  if (parsed.data.method === "CHECK" && !parsed.data.reference) return actionError("Enter the check number.");
  const result = await postPatientPayment(user, {
    patientId: parsed.data.patientId,
    amountCents: parsed.data.amount,
    method: parsed.data.method,
    reference: parsed.data.reference,
    receivedOn: parsed.data.receivedOn,
  });
  if (!result.ok) return actionError(result.error);
  refresh();
  return { ok: true, data: result.value };
}

/** A coded visit with no insurance: bill the patient directly. */
export async function billSelfPayAction(encounterId: unknown): Promise<ActionResult> {
  const user = await requirePermission({ claim: ["create"] });
  const id = recordId("Encounter not found").safeParse(encounterId);
  if (!id.success) return actionError("Encounter not found.");
  const result = await billSelfPay(user, id.data);
  if (!result.ok) return actionError(result.error);
  refresh();
  return { ok: true, data: null };
}
