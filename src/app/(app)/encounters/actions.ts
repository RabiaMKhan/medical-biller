"use server";
import { refresh } from "next/cache";
import { actionError, invalidInput, type ActionResult } from "@/lib/action-result";
import { auditUserAction } from "@/lib/audit";
import { REGISTRATION_DEPARTMENTS } from "@/lib/codes";
import { findOpenEdVisit } from "@/lib/data/encounters";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/session";
import { cancelEncounterSchema, dischargeSchema, encounterSchema } from "@/lib/validation/encounter";
import { recordId } from "@/lib/validation/fields";

const encounterIdSchema = recordId("Encounter not found");

/** UC-05: register an ED or outpatient visit. The account number comes from a sequence. */
export async function createEncounterAction(patientId: unknown, input: unknown): Promise<ActionResult<{ id: string }>> {
  const user = await requirePermission({ encounter: ["create"] });
  const pid = recordId("Patient not found").safeParse(patientId);
  if (!pid.success) return actionError("Patient not found.");
  const parsed = encounterSchema.safeParse(input);
  if (!parsed.success) return invalidInput(parsed.error);
  const values = parsed.data;

  const [patient, department, provider] = await Promise.all([
    db.patient.findUnique({ where: { id: pid.data }, select: { id: true } }),
    db.department.findUnique({ where: { id: values.departmentId }, select: { code: true, active: true, facilityId: true } }),
    db.provider.findUnique({ where: { id: values.attendingProviderId }, select: { active: true } }),
  ]);
  if (!patient) return actionError("Patient not found.");
  if (!department?.active || !REGISTRATION_DEPARTMENTS[values.type].includes(department.code)) {
    return actionError("Check the highlighted fields.", { departmentId: ["This department doesn't take this visit type"] });
  }
  if (!provider?.active) {
    return actionError("Check the highlighted fields.", { attendingProviderId: ["Choose an active provider"] });
  }
  if (values.type === "EMERGENCY") {
    const open = await findOpenEdVisit(pid.data);
    if (open) {
      return actionError(`This patient is already in the ED on account ${open.accountNumber}. Discharge or cancel that visit first.`);
    }
  }

  const encounter = await db.$transaction(async (tx) => {
    const created = await tx.encounter.create({
      data: {
        patientId: pid.data,
        facilityId: department.facilityId,
        departmentId: values.departmentId,
        attendingProviderId: values.attendingProviderId,
        type: values.type,
        arrivedAt: values.arrivedAt,
        chiefComplaint: values.chiefComplaint,
        admissionTypeCode: values.admissionTypeCode,
        pointOfOriginCode: values.pointOfOriginCode,
      },
      select: { id: true },
    });
    await auditUserAction(
      user,
      { action: "CREATE", entityType: "Encounter", entityId: created.id, patientId: pid.data, details: { type: values.type } },
      tx,
    );
    return created;
  });
  return { ok: true, data: { id: encounter.id } };
}

/**
 * Status changes use updateMany with the expected current status in the WHERE.
 * If two people act on the same visit at once, only the first update matches;
 * the second gets count 0 and a clear message instead of overwriting.
 */
const CHANGED_MESSAGE = "This encounter was changed by someone else. Reload the page and check it.";

/** UC-06: discharge moves the visit to the coding queue. */
export async function dischargeEncounterAction(encounterId: unknown, input: unknown): Promise<ActionResult> {
  const user = await requirePermission({ encounter: ["update"] });
  const id = encounterIdSchema.safeParse(encounterId);
  if (!id.success) return actionError("Encounter not found.");
  const parsed = dischargeSchema.safeParse(input);
  if (!parsed.success) return invalidInput(parsed.error);
  const { dischargedAt, dischargeStatusCode } = parsed.data;

  const encounter = await db.encounter.findUnique({ where: { id: id.data }, select: { arrivedAt: true, patientId: true, status: true } });
  if (!encounter) return actionError("Encounter not found.");
  if (encounter.status !== "ARRIVED") return actionError("Only patients still in the department can be discharged.");
  // The form has minute precision, so compare against the arrival minute.
  const arrivalMinute = Math.floor(encounter.arrivedAt.getTime() / 60_000) * 60_000;
  if (dischargedAt.getTime() < arrivalMinute) {
    return actionError("Check the highlighted fields.", { dischargedAt: ["Discharge can't be before arrival"] });
  }

  const updated = await db.$transaction(async (tx) => {
    const { count } = await tx.encounter.updateMany({
      where: { id: id.data, status: "ARRIVED" },
      data: { status: "DISCHARGED", dischargedAt, dischargeStatusCode },
    });
    if (count === 0) return false;
    await auditUserAction(
      user,
      { action: "UPDATE", entityType: "Encounter", entityId: id.data, patientId: encounter.patientId, details: { status: { from: "ARRIVED", to: "DISCHARGED" } } },
      tx,
    );
    return true;
  });
  if (!updated) return actionError(CHANGED_MESSAGE);
  refresh();
  return { ok: true, data: null };
}

/** A visit registered by mistake is cancelled, never deleted, so the trail stays complete. */
export async function cancelEncounterAction(encounterId: unknown, input: unknown): Promise<ActionResult> {
  const user = await requirePermission({ encounter: ["update"] });
  const id = encounterIdSchema.safeParse(encounterId);
  if (!id.success) return actionError("Encounter not found.");
  const parsed = cancelEncounterSchema.safeParse(input);
  if (!parsed.success) return invalidInput(parsed.error);

  const encounter = await db.encounter.findUnique({ where: { id: id.data }, select: { patientId: true, status: true } });
  if (!encounter) return actionError("Encounter not found.");
  if (encounter.status !== "ARRIVED") {
    return actionError("Only visits still in the department can be cancelled. Discharged visits are corrected in billing.");
  }

  const updated = await db.$transaction(async (tx) => {
    const { count } = await tx.encounter.updateMany({
      where: { id: id.data, status: "ARRIVED" },
      data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: parsed.data.reason },
    });
    if (count === 0) return false;
    await auditUserAction(
      user,
      {
        action: "UPDATE",
        entityType: "Encounter",
        entityId: id.data,
        patientId: encounter.patientId,
        details: { status: { from: "ARRIVED", to: "CANCELLED" }, reason: parsed.data.reason },
      },
      tx,
    );
    return true;
  });
  if (!updated) return actionError(CHANGED_MESSAGE);
  refresh();
  return { ok: true, data: null };
}
