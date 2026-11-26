"use server";
import { refresh } from "next/cache";
import { z } from "zod";
import { actionError, type ActionResult } from "@/lib/action-result";
import { auditUserAction } from "@/lib/audit";
import { buildClaimsForEncounter, returnEncounterToCoding, scrubAndSave, submitClaims } from "@/lib/claims/service";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/session";
import { recordId } from "@/lib/validation/fields";

const claimIdSchema = recordId("Claim not found");
const encounterIdSchema = recordId("Encounter not found");

/** UC-09: build the facility and professional claims for one coded encounter (then scrub them). */
export async function buildClaimsAction(encounterId: unknown): Promise<ActionResult<{ claimIds: string[] }>> {
  const user = await requirePermission({ claim: ["create"] });
  const id = encounterIdSchema.safeParse(encounterId);
  if (!id.success) return actionError("Encounter not found.");
  const result = await buildClaimsForEncounter(user, id.data);
  if (!result.ok) return actionError(result.error);
  refresh();
  return { ok: true, data: { claimIds: result.value } };
}

/** UC-10: run the scrubber again (after fixing the patient, coverage or prior auth). */
export async function scrubClaimAction(claimId: unknown): Promise<ActionResult<{ errors: number; warnings: number }>> {
  const user = await requirePermission({ claim: ["update"] });
  const id = claimIdSchema.safeParse(claimId);
  if (!id.success) return actionError("Claim not found.");
  const result = await scrubAndSave(user, id.data);
  if (!result.ok) return actionError(result.error);
  refresh();
  return { ok: true, data: result.value };
}

const priorAuthSchema = z
  .string()
  .trim()
  .max(30, "Use 30 characters or fewer")
  .regex(/^[A-Za-z0-9-]*$/, "Use letters, numbers and dashes only")
  .transform((value) => value.toUpperCase() || null);

/** Add or change the prior authorization number, then scrub again. */
export async function setPriorAuthAction(claimId: unknown, value: unknown): Promise<ActionResult<{ errors: number; warnings: number }>> {
  const user = await requirePermission({ claim: ["update"] });
  const id = claimIdSchema.safeParse(claimId);
  if (!id.success) return actionError("Claim not found.");
  const parsed = priorAuthSchema.safeParse(value);
  if (!parsed.success) return actionError(parsed.error.issues[0]?.message ?? "Check the authorization number.");

  const updated = await db.$transaction(async (tx) => {
    const claim = await tx.claim.findUnique({ where: { id: id.data }, select: { status: true, encounter: { select: { patientId: true } } } });
    if (!claim || (claim.status !== "DRAFT" && claim.status !== "SCRUBBED")) return false;
    await tx.claim.update({ where: { id: id.data }, data: { priorAuthNumber: parsed.data, status: "DRAFT" } });
    await auditUserAction(
      user,
      { action: "UPDATE", entityType: "Claim", entityId: id.data, patientId: claim.encounter.patientId, details: { changedFields: ["priorAuthNumber"] } },
      tx,
    );
    return true;
  });
  if (!updated) return actionError("Only claims that haven't been submitted can be changed.");

  const scrub = await scrubAndSave(user, id.data);
  if (!scrub.ok) return actionError(scrub.error);
  refresh();
  return { ok: true, data: scrub.value };
}

/** UC-11: send scrubbed claims in X12 837 files. */
export async function submitClaimsAction(claimIds: unknown): Promise<ActionResult<{ files: number; claims: number }>> {
  const user = await requirePermission({ claim: ["submit"] });
  const ids = z.array(claimIdSchema).min(1).max(200).safeParse(claimIds);
  if (!ids.success) return actionError("Choose the claims to submit.");
  const result = await submitClaims(user, [...new Set(ids.data)]);
  if (!result.ok) return actionError(result.error);
  refresh();
  return { ok: true, data: result.value };
}

/** Submit every claim that is ready (up to 200 at a time). */
export async function submitAllReadyAction(): Promise<ActionResult<{ files: number; claims: number }>> {
  const user = await requirePermission({ claim: ["submit"] });
  const ready = await db.claim.findMany({ where: { status: "SCRUBBED" }, select: { id: true }, orderBy: { statementFrom: "asc" }, take: 200 });
  if (ready.length === 0) return actionError("No claims are ready to submit.");
  const result = await submitClaims(user, ready.map((c) => c.id));
  if (!result.ok) return actionError(result.error);
  refresh();
  return { ok: true, data: result.value };
}

/** A coding problem found while billing: remove the unsubmitted claims and reopen coding. */
export async function returnToCodingAction(encounterId: unknown): Promise<ActionResult> {
  const user = await requirePermission({ claim: ["update"] });
  const id = encounterIdSchema.safeParse(encounterId);
  if (!id.success) return actionError("Encounter not found.");
  const result = await returnEncounterToCoding(user, id.data);
  if (!result.ok) return actionError(result.error);
  return { ok: true, data: null };
}
