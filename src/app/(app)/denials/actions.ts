"use server";
import { refresh } from "next/cache";
import { z } from "zod";
import { actionError, type ActionResult } from "@/lib/action-result";
import { parseModifiers } from "@/lib/coding";
import {
  addClaimNote,
  appealClaim,
  createReplacementClaim,
  decideWriteOff,
  discardReplacement,
  requestWriteOff,
  setLineCodes,
} from "@/lib/denials/service";
import { dollarsToCents } from "@/lib/money";
import { WRITE_OFF_REASON_CODES } from "@/lib/payments/codes";
import { requirePermission } from "@/lib/session";
import { recordId } from "@/lib/validation/fields";

const claimId = recordId("Claim not found");
const firstIssue = (error: z.ZodError) => error.issues[0]?.message ?? "Check the form.";
const text = (label: string, min: number, max: number) =>
  z.string().trim().min(min, `${label} needs at least ${min} characters`).max(max, `${label} can be ${max} characters at most`);

/** UC-14: send an appeal to the payer (the note is the appeal reason). */
export async function appealClaimAction(id: unknown, reason: unknown): Promise<ActionResult> {
  const user = await requirePermission({ denial: ["work"] });
  const parsed = z.object({ id: claimId, reason: text("The appeal reason", 20, 2000) }).safeParse({ id, reason });
  if (!parsed.success) return actionError(firstIssue(parsed.error));
  const result = await appealClaim(user, parsed.data.id, parsed.data.reason);
  if (!result.ok) return actionError(result.error);
  refresh();
  return { ok: true, data: null };
}

/** UC-14: start a corrected (replacement, frequency 7) claim. */
export async function createReplacementAction(id: unknown): Promise<ActionResult<{ claimId: string }>> {
  const user = await requirePermission({ claim: ["create"] });
  const parsed = claimId.safeParse(id);
  if (!parsed.success) return actionError("Claim not found.");
  const result = await createReplacementClaim(user, parsed.data);
  if (!result.ok) return actionError(result.error);
  return { ok: true, data: { claimId: result.value } };
}

export async function discardReplacementAction(id: unknown): Promise<ActionResult<{ originalId: string }>> {
  const user = await requirePermission({ claim: ["update"] });
  const parsed = claimId.safeParse(id);
  if (!parsed.success) return actionError("Claim not found.");
  const result = await discardReplacement(user, parsed.data);
  if (!result.ok) return actionError(result.error);
  return { ok: true, data: { originalId: result.value } };
}

/** Replacement claims: correct a line's CPT/HCPCS code and modifiers. */
export async function setLineCodesAction(id: unknown, lineNumber: unknown, procedureCode: unknown, modifiers: unknown): Promise<ActionResult> {
  const user = await requirePermission({ claim: ["update"] });
  const parsed = z
    .object({
      id: claimId,
      lineNumber: z.number().int().min(1).max(999),
      procedureCode: z.string().trim().toUpperCase().regex(/^([A-Z0-9]{5})?$/, "A CPT/HCPCS code has 5 characters"),
      modifiers: z.string().max(40),
    })
    .safeParse({ id, lineNumber, procedureCode, modifiers });
  if (!parsed.success) return actionError(firstIssue(parsed.error));
  const codes = parseModifiers(parsed.data.modifiers);
  if (!codes.ok) return actionError(codes.message);
  const result = await setLineCodes(user, parsed.data.id, parsed.data.lineNumber, { procedureCode: parsed.data.procedureCode || null, modifiers: codes.modifiers });
  if (!result.ok) return actionError(result.error);
  refresh();
  return { ok: true, data: null };
}

const writeOffSchema = z.object({
  claimId,
  amount: z
    .string()
    .trim()
    .transform((value, ctx) => {
      try {
        const cents = dollarsToCents(value);
        if (cents > 0) return cents;
      } catch {}
      ctx.addIssue({ code: "custom", message: "Enter an amount above $0, like 95.00" });
      return z.NEVER;
    }),
  reasonCode: z.enum(WRITE_OFF_REASON_CODES, "Choose a reason"),
  note: text("The note", 5, 500),
});

/** UC-15: write off an open denial (posts now within the limit, else waits for a manager). */
export async function requestWriteOffAction(input: unknown): Promise<ActionResult<{ status: "APPROVED" | "PENDING" }>> {
  const user = await requirePermission({ adjustment: ["create"] });
  const parsed = writeOffSchema.safeParse(input);
  if (!parsed.success) return actionError(firstIssue(parsed.error));
  const result = await requestWriteOff(user, { claimId: parsed.data.claimId, amountCents: parsed.data.amount, reasonCode: parsed.data.reasonCode, note: parsed.data.note });
  if (!result.ok) return actionError(result.error);
  refresh();
  return { ok: true, data: { status: result.value } };
}

/** UC-15: a Revenue Cycle Manager approves or rejects a write-off. */
export async function decideWriteOffAction(requestId: unknown, approve: unknown, note: unknown): Promise<ActionResult> {
  const user = await requirePermission({ adjustment: ["approve"] });
  const parsed = z
    .object({ requestId: recordId("Request not found"), approve: z.boolean(), note: z.string().trim().max(500) })
    .safeParse({ requestId, approve, note });
  if (!parsed.success) return actionError("Check the decision.");
  if (!parsed.data.approve && parsed.data.note.length < 5) return actionError("Say why the write-off is rejected (5 characters or more).");
  const result = await decideWriteOff(user, parsed.data.requestId, parsed.data.approve, parsed.data.note);
  if (!result.ok) return actionError(result.error);
  refresh();
  return { ok: true, data: null };
}

/** A follow-up note on a claim (call with the payer, next step). */
export async function addClaimNoteAction(id: unknown, note: unknown): Promise<ActionResult> {
  const user = await requirePermission({ denial: ["work"] });
  const parsed = z.object({ id: claimId, note: text("The note", 3, 2000) }).safeParse({ id, note });
  if (!parsed.success) return actionError(firstIssue(parsed.error));
  const result = await addClaimNote(user, parsed.data.id, parsed.data.note);
  if (!result.ok) return actionError(result.error);
  refresh();
  return { ok: true, data: null };
}
