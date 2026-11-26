"use server";
import { refresh } from "next/cache";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { actionError, invalidInput, type ActionResult } from "@/lib/action-result";
import { auditUserAction } from "@/lib/audit";
import {
  allPassed,
  canCaptureCharges,
  canEditDiagnoses,
  codingChecklist,
  isExternalCauseCode,
  MAX_LINE_TOTAL_CENTS,
} from "@/lib/coding";
import { searchDiagnosisCodes, serviceWindow } from "@/lib/data/coding";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/session";
import { chargeSchema, diagnosisListSchema } from "@/lib/validation/coding";
import { recordId } from "@/lib/validation/fields";

const encounterIdSchema = recordId("Encounter not found");
const CHANGED_MESSAGE = "This encounter was changed by someone else. Reload the page and check it.";

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

/** ICD-10-CM lookup for the diagnosis picker. Code sets aren't PHI, so no audit row. */
export async function searchDiagnosesAction(
  query: unknown,
): Promise<ActionResult<{ code: string; description: string }[]>> {
  await requirePermission({ coding: ["read"] });
  const text = z.string().trim().min(2).max(60).safeParse(query);
  if (!text.success) return { ok: true, data: [] };
  return { ok: true, data: await searchDiagnosisCodes(text.data) };
}

/** UC-07: post a charge from the CDM. Price and codes come from the CDM row in effect on the service date. */
export async function addChargeAction(encounterId: unknown, input: unknown): Promise<ActionResult> {
  const user = await requirePermission({ charge: ["create"] });
  const id = encounterIdSchema.safeParse(encounterId);
  if (!id.success) return actionError("Encounter not found.");
  const parsed = chargeSchema.safeParse(input);
  if (!parsed.success) return invalidInput(parsed.error);
  const { chargeCode, quantity, serviceDate, modifiers, renderingProviderId } = parsed.data;

  const encounter = await db.encounter.findUnique({
    where: { id: id.data },
    select: { status: true, patientId: true, arrivedAt: true, dischargedAt: true },
  });
  if (!encounter) return actionError("Encounter not found.");
  if (!canCaptureCharges(encounter.status)) {
    return actionError("Charges can only be added before coding is complete. Reopen coding first.");
  }
  const window = serviceWindow(encounter.arrivedAt, encounter.dischargedAt);
  if (serviceDate < window.from || serviceDate > window.to) {
    return actionError("Check the highlighted fields.", { serviceDate: ["The service date must fall within the visit"] });
  }

  // The price in effect on the service date, not today's price.
  const item = await db.chargeMasterItem.findFirst({
    where: {
      chargeCode,
      effectiveFrom: { lte: serviceDate },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: serviceDate } }],
    },
    select: { id: true, chargeType: true, unitPriceCents: true, revenueCode: true, procedureCode: { select: { code: true } } },
  });
  if (!item) {
    return actionError("Check the highlighted fields.", { chargeCode: ["This charge has no price on the service date"] });
  }
  // A doctor's charge must say which doctor did the work (837P rendering provider).
  const professional = item.chargeType === "PROFESSIONAL";
  if (professional) {
    const provider = renderingProviderId
      ? await db.provider.findUnique({ where: { id: renderingProviderId }, select: { active: true } })
      : null;
    if (!provider?.active) {
      return actionError("Check the highlighted fields.", { renderingProviderId: ["Choose the doctor who did the service"] });
    }
  }
  const totalCents = quantity * item.unitPriceCents;
  if (totalCents > MAX_LINE_TOTAL_CENTS) return actionError("Check the highlighted fields.", { quantity: ["The line total is too large"] });

  await db.$transaction(async (tx) => {
    const charge = await tx.charge.create({
      data: {
        encounterId: id.data,
        chargeMasterItemId: item.id,
        serviceDate,
        quantity,
        unitPriceCents: item.unitPriceCents,
        totalCents,
        chargeType: item.chargeType,
        revenueCode: professional ? null : item.revenueCode,
        renderingProviderId: professional ? renderingProviderId : null,
        procedureCode: item.procedureCode?.code ?? null,
        modifiers,
        source: "MANUAL",
        postedById: user.id,
      },
      select: { id: true },
    });
    await auditUserAction(
      user,
      { action: "CREATE", entityType: "Charge", entityId: charge.id, patientId: encounter.patientId, details: { encounterId: id.data } },
      tx,
    );
  });
  refresh();
  return { ok: true, data: null };
}

/** Charges are never edited or deleted: a mistake is cancelled with a reversal line. */
export async function reverseChargeAction(encounterId: unknown, chargeId: unknown): Promise<ActionResult> {
  const user = await requirePermission({ charge: ["create"] });
  const eid = encounterIdSchema.safeParse(encounterId);
  const cid = recordId("Charge not found").safeParse(chargeId);
  if (!eid.success || !cid.success) return actionError("Charge not found.");

  const original = await db.charge.findFirst({
    where: { id: cid.data, encounterId: eid.data },
    include: { encounter: { select: { status: true, patientId: true } }, reversedBy: { select: { id: true } } },
  });
  if (!original) return actionError("Charge not found.");
  if (!canCaptureCharges(original.encounter.status)) {
    return actionError("Charges can only be reversed before coding is complete. Reopen coding first.");
  }
  if (original.reversesChargeId) return actionError("A reversal line can't be reversed. Post the charge again instead.");
  if (original.reversedBy) return actionError("This charge has already been reversed.");

  try {
    await db.$transaction(async (tx) => {
      const reversal = await tx.charge.create({
        data: {
          encounterId: eid.data,
          chargeMasterItemId: original.chargeMasterItemId,
          serviceDate: original.serviceDate,
          quantity: -original.quantity,
          unitPriceCents: original.unitPriceCents,
          totalCents: -original.totalCents,
          chargeType: original.chargeType,
          revenueCode: original.revenueCode,
          renderingProviderId: original.renderingProviderId,
          procedureCode: original.procedureCode,
          modifiers: original.modifiers,
          source: "MANUAL",
          reversesChargeId: original.id,
          postedById: user.id,
        },
        select: { id: true },
      });
      await auditUserAction(
        user,
        {
          action: "CREATE",
          entityType: "Charge",
          entityId: reversal.id,
          patientId: original.encounter.patientId,
          details: { encounterId: eid.data, reverses: original.id },
        },
        tx,
      );
    });
  } catch (error) {
    // Two people reversed the same line at once: the unique index let only one through.
    if (isUniqueViolation(error)) return actionError("This charge has already been reversed.");
    throw error;
  }
  refresh();
  return { ok: true, data: null };
}

/** UC-08: replace the encounter's ordered diagnosis list. The first code is the principal. */
export async function saveDiagnosesAction(encounterId: unknown, codes: unknown): Promise<ActionResult> {
  const user = await requirePermission({ coding: ["update"] });
  const id = encounterIdSchema.safeParse(encounterId);
  if (!id.success) return actionError("Encounter not found.");
  const parsed = diagnosisListSchema.safeParse(codes);
  if (!parsed.success) return actionError(parsed.error.issues[0]?.message ?? "Check the diagnosis codes.");
  const list = parsed.data;

  if (list[0] && isExternalCauseCode(list[0])) {
    return actionError("An external cause code (V00–Y99) can't be the principal diagnosis. List the injury first.");
  }
  const found = await db.diagnosisCode.findMany({ where: { code: { in: list }, active: true }, select: { id: true, code: true } });
  const idFor = new Map(found.map((d) => [d.code, d.id]));
  const unknown = list.filter((code) => !idFor.has(code));
  if (unknown.length > 0) return actionError(`Not an active ICD-10-CM code: ${unknown.join(", ")}`);

  try {
    const outcome = await db.$transaction(async (tx) => {
      const encounter = await tx.encounter.findUnique({ where: { id: id.data }, select: { status: true, patientId: true } });
      if (!encounter) return "not_found" as const;
      if (!canEditDiagnoses(encounter.status)) return "locked" as const;

      await tx.encounterDiagnosis.deleteMany({ where: { encounterId: id.data } });
      await tx.encounterDiagnosis.createMany({
        data: list.map((code, index) => ({
          encounterId: id.data,
          diagnosisCodeId: idFor.get(code)!,
          sequence: index + 1,
          addedById: user.id,
        })),
      });
      // Diagnoses are PHI, so the audit row records how many, not which.
      await auditUserAction(
        user,
        { action: "UPDATE", entityType: "EncounterCoding", entityId: id.data, patientId: encounter.patientId, details: { diagnosisCount: list.length } },
        tx,
      );
      return "saved" as const;
    });
    if (outcome === "not_found") return actionError("Encounter not found.");
    if (outcome === "locked") return actionError("Diagnoses can only be changed after discharge and before coding is complete.");
  } catch (error) {
    if (isUniqueViolation(error)) return actionError(CHANGED_MESSAGE);
    throw error;
  }
  refresh();
  return { ok: true, data: null };
}

/** DISCHARGED → CODED, after the same checklist the coder sees on screen. */
export async function completeCodingAction(encounterId: unknown): Promise<ActionResult> {
  const user = await requirePermission({ coding: ["update"] });
  const id = encounterIdSchema.safeParse(encounterId);
  if (!id.success) return actionError("Encounter not found.");

  const encounter = await db.encounter.findUnique({
    where: { id: id.data },
    select: {
      status: true,
      patientId: true,
      arrivedAt: true,
      dischargedAt: true,
      diagnoses: { orderBy: { sequence: "asc" }, select: { diagnosisCode: { select: { code: true } } } },
      charges: { select: { totalCents: true, serviceDate: true } },
    },
  });
  if (!encounter) return actionError("Encounter not found.");
  if (encounter.status !== "DISCHARGED") return actionError("Only discharged encounters waiting for coding can be completed.");

  const checks = codingChecklist({
    diagnosisCodes: encounter.diagnoses.map((d) => d.diagnosisCode.code),
    charges: encounter.charges,
    serviceWindow: serviceWindow(encounter.arrivedAt, encounter.dischargedAt),
  });
  if (!allPassed(checks)) return actionError("Coding isn't finished. Fix the items marked in the checklist.");

  const updated = await db.$transaction(async (tx) => {
    const { count } = await tx.encounter.updateMany({
      where: { id: id.data, status: "DISCHARGED" },
      data: { status: "CODED", codedAt: new Date(), codedById: user.id },
    });
    if (count === 0) return false;
    await auditUserAction(
      user,
      { action: "UPDATE", entityType: "Encounter", entityId: id.data, patientId: encounter.patientId, details: { status: { from: "DISCHARGED", to: "CODED" } } },
      tx,
    );
    return true;
  });
  if (!updated) return actionError(CHANGED_MESSAGE);
  refresh();
  return { ok: true, data: null };
}

/** CODED → DISCHARGED, to fix codes or charges before a claim is built. */
export async function reopenCodingAction(encounterId: unknown): Promise<ActionResult> {
  const user = await requirePermission({ coding: ["update"] });
  const id = encounterIdSchema.safeParse(encounterId);
  if (!id.success) return actionError("Encounter not found.");

  const encounter = await db.encounter.findUnique({ where: { id: id.data }, select: { status: true, patientId: true } });
  if (!encounter) return actionError("Encounter not found.");
  if (encounter.status !== "CODED") {
    return actionError(
      encounter.status === "BILLED"
        ? "A claim has been built for this visit. Corrections now go through billing."
        : "Only coded encounters can be reopened.",
    );
  }

  const updated = await db.$transaction(async (tx) => {
    const { count } = await tx.encounter.updateMany({
      where: { id: id.data, status: "CODED" },
      data: { status: "DISCHARGED", codedAt: null, codedById: null },
    });
    if (count === 0) return false;
    await auditUserAction(
      user,
      { action: "UPDATE", entityType: "Encounter", entityId: id.data, patientId: encounter.patientId, details: { status: { from: "CODED", to: "DISCHARGED" } } },
      tx,
    );
    return true;
  });
  if (!updated) return actionError(CHANGED_MESSAGE);
  refresh();
  return { ok: true, data: null };
}
