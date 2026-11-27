// GET /audit-log/export?filters → the filtered audit log as CSV (at most 10,000 rows).
// The export holds PHI identifiers, so the export itself is written to the audit log.
import { auditUserAction } from "@/lib/audit";
import { toCsv } from "@/lib/csv";
import { AUDIT_EXPORT_LIMIT, exportAuditLog, parseAuditFilters } from "@/lib/data/audit-log";
import { toHospitalDateTimeInput } from "@/lib/dates";
import { requirePermission } from "@/lib/session";

export async function GET(request: Request) {
  const user = await requirePermission({ auditLog: ["read"] });
  const filters = parseAuditFilters(Object.fromEntries(new URL(request.url).searchParams));
  const rows = await exportAuditLog(user, filters);

  await auditUserAction(user, {
    action: "EXPORT",
    entityType: "AuditLog",
    patientId: filters.patient ?? undefined,
    details: { format: "CSV", filters: { ...filters, page: undefined }, rowCount: rows.length, truncated: rows.length >= AUDIT_EXPORT_LIMIT },
  });

  const csv = toCsv(
    ["occurred_at_hospital_time", "occurred_at_utc", "user_name", "user_role", "action", "entity_type", "entity_id", "patient_mrn", "ip_address", "details"],
    rows.map((r) => [
      toHospitalDateTimeInput(r.occurredAt).replace("T", " "),
      r.occurredAt.toISOString(),
      r.userName,
      r.userRole,
      r.action,
      r.entityType,
      r.entityId,
      r.patientMrn,
      r.ipAddress,
      r.details === null ? "" : JSON.stringify(r.details),
    ]),
  );
  const stamp = toHospitalDateTimeInput(new Date()).replace(/[-:T]/g, "").slice(0, 12);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="audit-log-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
