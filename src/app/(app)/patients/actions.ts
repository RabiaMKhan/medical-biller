"use server";
// Server actions are public HTTP endpoints. Each one checks the role, validates
// every argument with Zod and writes the change plus its audit row in one transaction.
import { z } from "zod";
import { actionError, invalidInput, type ActionError, type ActionResult } from "@/lib/action-result";
import { auditUserAction } from "@/lib/audit";
import { findPossibleDuplicates, searchPatients, type PatientSearchRow } from "@/lib/data/patients";
import { db } from "@/lib/db";
import { parsePatientSearch } from "@/lib/patient-search";
import { requirePermission } from "@/lib/session";
import { recordId } from "@/lib/validation/fields";
import { patientSchema, type PatientValues } from "@/lib/validation/patient";

export async function searchPatientsAction(
  query: unknown,
): Promise<ActionResult<{ patients: PatientSearchRow[]; hasMore: boolean }>> {
  const user = await requirePermission({ patient: ["read"] });
  const text = z.string().max(100).safeParse(query);
  if (!text.success) return actionError("The search text is too long.");

  const parsed = parsePatientSearch(text.data);
  if (!parsed.ok) return actionError(parsed.message);
  return { ok: true, data: await searchPatients(user, parsed.criteria) };
}

export type DuplicateMatch = Awaited<ReturnType<typeof findPossibleDuplicates>>[number];
export type RegisterPatientError = ActionError & { duplicates?: DuplicateMatch[] };

/**
 * Returns the new patient's ID and the form navigates to the chart. A redirect()
 * here would render the chart twice (in the action response and again on the
 * client), which logs two VIEW rows for one look at the record.
 */
export async function registerPatientAction(
  input: unknown,
  options?: { notADuplicate?: boolean },
): Promise<ActionResult<{ id: string }> | RegisterPatientError> {
  const user = await requirePermission({ patient: ["create"] });
  const parsed = patientSchema.safeParse(input);
  if (!parsed.success) return invalidInput(parsed.error);
  const values = parsed.data;
  const overridden = options?.notADuplicate === true;

  // UC-02: warn before creating a second chart for the same person.
  if (!overridden) {
    const duplicates = await findPossibleDuplicates(user, values);
    if (duplicates.length > 0) {
      return { ok: false, error: "This patient may already be registered.", duplicates };
    }
  }

  const patient = await db.$transaction(async (tx) => {
    const created = await tx.patient.create({ data: values, select: { id: true } });
    await auditUserAction(
      user,
      {
        action: "CREATE",
        entityType: "Patient",
        entityId: created.id,
        patientId: created.id,
        details: { duplicateWarningOverridden: overridden },
      },
      tx,
    );
    return created;
  });
  return { ok: true, data: { id: patient.id } };
}

const sameValue = (a: unknown, b: unknown) =>
  a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b;

export async function updatePatientAction(patientId: unknown, input: unknown): Promise<ActionResult<{ id: string }>> {
  const user = await requirePermission({ patient: ["update"] });
  const id = recordId("Patient not found").safeParse(patientId);
  if (!id.success) return actionError("Patient not found.");
  const parsed = patientSchema.safeParse(input);
  if (!parsed.success) return invalidInput(parsed.error);
  const values = parsed.data;

  const outcome = await db.$transaction(async (tx) => {
    const before = await tx.patient.findUnique({ where: { id: id.data } });
    if (!before) return "not_found" as const;

    // The audit row lists which fields changed, never the old or new values (PHI).
    const changedFields = (Object.keys(values) as (keyof PatientValues)[]).filter(
      (field) => !sameValue(before[field], values[field]),
    );
    if (changedFields.length === 0) return "unchanged" as const;

    await tx.patient.update({ where: { id: id.data }, data: values });
    await auditUserAction(
      user,
      { action: "UPDATE", entityType: "Patient", entityId: id.data, patientId: id.data, details: { changedFields } },
      tx,
    );
    return "updated" as const;
  });

  if (outcome === "not_found") return actionError("Patient not found.");
  return { ok: true, data: { id: id.data } };
}
