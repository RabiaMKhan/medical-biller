"use server";
import { z } from "zod";
import { actionError, type ActionResult } from "@/lib/action-result";
import { findPatientIdByMrn } from "@/lib/data/audit-log";
import { requirePermission } from "@/lib/session";

/** The MRN is sent in the POST body and turned into an ID, so it never appears in the URL. */
export async function findPatientByMrnAction(mrn: unknown): Promise<ActionResult<{ patientId: string }>> {
  const user = await requirePermission({ auditLog: ["read"] });
  const parsed = z.string().trim().toUpperCase().regex(/^M\d{4,10}$/, "Enter an MRN like M1000042").safeParse(mrn);
  if (!parsed.success) return actionError(parsed.error.issues[0]?.message ?? "Check the MRN.");
  const patientId = await findPatientIdByMrn(user, parsed.data);
  if (!patientId) return actionError("No patient has that MRN.");
  return { ok: true, data: { patientId } };
}
