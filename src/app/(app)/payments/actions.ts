"use server";
import { refresh } from "next/cache";
import { z } from "zod";
import { actionError, type ActionResult } from "@/lib/action-result";
import {
  importRemittance,
  matchRemittanceClaim,
  MAX_835_BYTES,
  resolveRemittanceClaim,
  runMockPayer,
  type ImportSummary,
  type MockPayerSummary,
} from "@/lib/payments/service";
import { requirePermission } from "@/lib/session";
import { recordId } from "@/lib/validation/fields";

/** UC-12: a biller uploads an 835 file from a payer or the clearinghouse. */
export async function importRemittanceAction(formData: FormData): Promise<ActionResult<ImportSummary>> {
  const user = await requirePermission({ payment: ["post"] });
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return actionError("Choose an 835 file.");
  if (file.size > MAX_835_BYTES) return actionError("The file is too large (900 KB at most).");
  const content = await file.text();
  if (content.includes("\u0000")) return actionError("This isn't a text file. An 835 is plain X12 text.");
  const result = await importRemittance(user, { fileName: file.name, content, source: "UPLOAD" });
  if (!result.ok) return actionError(result.error);
  refresh();
  return { ok: true, data: result.value };
}

/** Demo only: the payer acknowledges new claims and sends 835s for processed ones. */
export async function runMockPayerAction(): Promise<ActionResult<MockPayerSummary>> {
  const user = await requirePermission({ payment: ["post"] });
  const result = await runMockPayer(user);
  if (!result.ok) return actionError(result.error);
  refresh();
  return { ok: true, data: result.value };
}

const claimNumberSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^CLM\d{9}$/, "Enter a claim number like CLM000000042");

/** UC-13: match an 835 claim the system couldn't match, then post it. */
export async function matchRemittanceClaimAction(remittanceClaimId: unknown, claimNumber: unknown): Promise<ActionResult<{ result: string }>> {
  const user = await requirePermission({ payment: ["post"] });
  const id = recordId("Not found").safeParse(remittanceClaimId);
  if (!id.success) return actionError("Remittance line not found.");
  const number = claimNumberSchema.safeParse(claimNumber);
  if (!number.success) return actionError(number.error.issues[0]?.message ?? "Check the claim number.");
  const result = await matchRemittanceClaim(user, id.data, number.data);
  if (!result.ok) return actionError(result.error);
  refresh();
  return { ok: true, data: { result: result.value } };
}

/** Close an 835 line without posting it (duplicate, not our claim). The reason is kept. */
export async function resolveRemittanceClaimAction(remittanceClaimId: unknown, note: unknown): Promise<ActionResult> {
  const user = await requirePermission({ payment: ["post"] });
  const parsed = z
    .object({ id: recordId("Not found"), note: z.string().trim().min(5, "Say why (5 characters or more)").max(500) })
    .safeParse({ id: remittanceClaimId, note });
  if (!parsed.success) return actionError(parsed.error.issues[0]?.message ?? "Check the reason.");
  const result = await resolveRemittanceClaim(user, parsed.data.id, parsed.data.note);
  if (!result.ok) return actionError(result.error);
  refresh();
  return { ok: true, data: null };
}
