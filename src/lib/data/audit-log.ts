// Audit log screen (UC-18). Reading the log is itself logged: auditors are audited too.
import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { auditUserAction } from "../audit";
import { addDays, hospitalToday, parseDateOnly, parseHospitalDateTime, toDateInput } from "../dates";
import { db } from "../db";
import { assertCan, type CurrentUser } from "../session";

export const AUDIT_ACTIONS = ["LOGIN", "LOGIN_FAILED", "LOGOUT", "VIEW", "CREATE", "UPDATE", "EXPORT", "USER_ADMIN"] as const;
export const AUDIT_PAGE_SIZE = 50;
export const AUDIT_EXPORT_LIMIT = 10_000;

/** Filters come from the URL: IDs and dates only, never names or MRNs (no PHI in URLs). */
export const auditFiltersSchema = z.object({
  user: z.uuid().nullable().catch(null),
  patient: z.uuid().nullable().catch(null),
  action: z.enum(AUDIT_ACTIONS).nullable().catch(null),
  from: z.string().nullable().catch(null),
  to: z.string().nullable().catch(null),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});
export type AuditFilters = z.infer<typeof auditFiltersSchema>;

export function parseAuditFilters(raw: Record<string, string | string[] | undefined>): AuditFilters {
  const one = (key: string) => (typeof raw[key] === "string" && raw[key] !== "" ? raw[key] : null);
  return auditFiltersSchema.parse({ user: one("user"), patient: one("patient"), action: one("action"), from: one("from"), to: one("to"), page: one("page") ?? 1 });
}

function whereFor(filters: AuditFilters): Prisma.AuditLogWhereInput {
  const today = hospitalToday();
  const from = (filters.from && parseDateOnly(filters.from)) || addDays(today, -30);
  const to = (filters.to && parseDateOnly(filters.to)) || today;
  const start = (day: Date) => parseHospitalDateTime(`${toDateInput(day)}T00:00`) ?? day;
  return {
    occurredAt: { gte: start(from), lt: start(addDays(to, 1)) },
    ...(filters.user ? { userId: filters.user } : {}),
    ...(filters.patient ? { patientId: filters.patient } : {}),
    ...(filters.action ? { action: filters.action } : {}),
  };
}

const rowSelect = {
  id: true,
  occurredAt: true,
  userId: true,
  userName: true,
  userRole: true,
  action: true,
  entityType: true,
  entityId: true,
  patientId: true,
  ipAddress: true,
  userAgent: true,
  details: true,
} satisfies Prisma.AuditLogSelect;

async function withPatients<T extends { patientId: string | null }>(rows: T[]) {
  const ids = [...new Set(rows.map((r) => r.patientId).filter((id): id is string => Boolean(id)))];
  const patients = await db.patient.findMany({ where: { id: { in: ids } }, select: { id: true, mrn: true } });
  const mrn = new Map(patients.map((p) => [p.id, p.mrn]));
  return rows.map((r) => ({ ...r, patientMrn: r.patientId ? (mrn.get(r.patientId) ?? null) : null }));
}

export async function listAuditLog(user: CurrentUser, filters: AuditFilters) {
  assertCan(user, { auditLog: ["read"] });
  const where = whereFor(filters);
  const [rows, total] = await Promise.all([
    db.auditLog.findMany({ where, orderBy: [{ occurredAt: "desc" }, { id: "desc" }], skip: (filters.page - 1) * AUDIT_PAGE_SIZE, take: AUDIT_PAGE_SIZE, select: rowSelect }),
    db.auditLog.count({ where }),
  ]);
  await auditUserAction(user, { action: "VIEW", entityType: "AuditLog", patientId: filters.patient ?? undefined, details: { filters: { ...filters }, resultCount: rows.length } });
  return { rows: await withPatients(rows), total, pageCount: Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE)) };
}

/** Rows for the CSV export (the route logs the EXPORT with the filters and row count). */
export async function exportAuditLog(user: CurrentUser, filters: AuditFilters) {
  assertCan(user, { auditLog: ["read"] });
  const rows = await db.auditLog.findMany({ where: whereFor(filters), orderBy: [{ occurredAt: "desc" }, { id: "desc" }], take: AUDIT_EXPORT_LIMIT, select: rowSelect });
  return withPatients(rows);
}

export async function listStaff(user: CurrentUser) {
  assertCan(user, { auditLog: ["read"] });
  return db.user.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, role: true } });
}

/** MRN → patient ID for the patient filter, so the URL carries an ID, not the MRN. */
export async function findPatientIdByMrn(user: CurrentUser, mrn: string) {
  assertCan(user, { auditLog: ["read"] });
  const patient = await db.patient.findUnique({ where: { mrn }, select: { id: true } });
  await auditUserAction(user, { action: "VIEW", entityType: "PatientSearch", details: { source: "audit-log", resultCount: patient ? 1 : 0 } });
  return patient?.id ?? null;
}

export async function getPatientMrn(patientId: string) {
  return (await db.patient.findUnique({ where: { id: patientId }, select: { mrn: true } }))?.mrn ?? null;
}
