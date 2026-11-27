"use server";
import { refresh } from "next/cache";
import { z } from "zod";
import { actionError, type ActionResult } from "@/lib/action-result";
import { auditUserAction } from "@/lib/audit";
import { db } from "@/lib/db";
import { isDemoMode } from "@/lib/demo";
import { requirePermission } from "@/lib/session";
import { recordId } from "@/lib/validation/fields";

const payerSchema = z.object({
  id: recordId("Payer not found"),
  timelyFilingDays: z.coerce.number().int("Whole days only").min(30, "At least 30 days").max(730, "At most 730 days"),
  requiresPriorAuth: z.boolean(),
  active: z.boolean(),
});

/** Change the payer rules the scrubber uses. Old claims keep the deadline they were scrubbed with. */
export async function updatePayerAction(input: unknown): Promise<ActionResult> {
  const user = await requirePermission({ payer: ["update"] });
  const parsed = payerSchema.safeParse(input);
  if (!parsed.success) return actionError(parsed.error.issues[0]?.message ?? "Check the form.");
  const { id, ...data } = parsed.data;
  if (isDemoMode() && !data.active) {
    return actionError("On the public demo, payers can't be deactivated: every visitor would lose them until the nightly reset.");
  }
  const before = await db.payer.findUnique({ where: { id }, select: { timelyFilingDays: true, requiresPriorAuth: true, active: true } });
  if (!before) return actionError("Payer not found.");
  const changed = (Object.keys(data) as (keyof typeof data)[]).filter((key) => before[key] !== data[key]);
  if (changed.length === 0) return { ok: true, data: null };
  await db.$transaction(async (tx) => {
    await tx.payer.update({ where: { id }, data });
    await auditUserAction(user, { action: "UPDATE", entityType: "Payer", entityId: id, details: { changedFields: changed, from: before, to: data } }, tx);
  });
  refresh();
  return { ok: true, data: null };
}
