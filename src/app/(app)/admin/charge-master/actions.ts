"use server";
import { refresh } from "next/cache";
import { z } from "zod";
import { actionError, invalidInput, type ActionResult } from "@/lib/action-result";
import { auditUserAction } from "@/lib/audit";
import { addDays, hospitalToday, toDateInput } from "@/lib/dates";
import { db } from "@/lib/db";
import { formatDateOnly } from "@/lib/format";
import { requirePermission } from "@/lib/session";
import { priceChangeSchema } from "@/lib/validation/coding";

/**
 * UC-20: a price change never overwrites a price. The open row is closed the day
 * before the new price starts, and a new row is added. Charges keep the price that
 * was in effect on their service date.
 */
export async function changePriceAction(chargeCode: unknown, input: unknown): Promise<ActionResult> {
  const user = await requirePermission({ chargeMaster: ["update"] });
  const code = z.string().regex(/^[A-Z0-9-]{1,20}$/).safeParse(chargeCode);
  if (!code.success) return actionError("Charge not found.");
  const parsed = priceChangeSchema.safeParse(input);
  if (!parsed.success) return invalidInput(parsed.error);
  const { newPrice, effectiveFrom } = parsed.data;

  // Starting tomorrow at the earliest keeps every service date on one price.
  const tomorrow = addDays(hospitalToday(), 1);
  if (effectiveFrom < tomorrow) {
    return actionError("Check the highlighted fields.", { effectiveFrom: ["Price changes start tomorrow at the earliest"] });
  }

  const outcome = await db.$transaction(async (tx) => {
    const open = await tx.chargeMasterItem.findFirst({ where: { chargeCode: code.data, effectiveTo: null } });
    if (!open) return { error: "This charge has no open price to change." };
    if (effectiveFrom <= open.effectiveFrom) {
      return { error: `A price already starts on ${formatDateOnly(open.effectiveFrom)}. Pick a later date.` };
    }
    if (newPrice === open.unitPriceCents) return { error: "That's the same as the current price." };

    await tx.chargeMasterItem.update({ where: { id: open.id }, data: { effectiveTo: addDays(effectiveFrom, -1) } });
    const created = await tx.chargeMasterItem.create({
      data: {
        chargeCode: open.chargeCode,
        description: open.description,
        departmentId: open.departmentId,
        revenueCode: open.revenueCode,
        procedureCodeId: open.procedureCodeId,
        unitPriceCents: newPrice,
        effectiveFrom,
      },
      select: { id: true },
    });
    // Prices aren't PHI, so the audit row can say exactly what changed.
    await auditUserAction(
      user,
      {
        action: "UPDATE",
        entityType: "ChargeMasterItem",
        entityId: created.id,
        details: {
          chargeCode: open.chargeCode,
          fromCents: open.unitPriceCents,
          toCents: newPrice,
          effectiveFrom: toDateInput(effectiveFrom),
        },
      },
      tx,
    );
    return { error: null };
  });

  if (outcome.error) return actionError(outcome.error);
  refresh();
  return { ok: true, data: null };
}
