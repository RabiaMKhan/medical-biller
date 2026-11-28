import { Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AUDIT_ACTIONS, AUDIT_EXPORT_LIMIT, getPatientMrn, listAuditLog, listStaff, parseAuditFilters, type AuditFilters } from "@/lib/data/audit-log";
import { addDays, hospitalToday, toDateInput } from "@/lib/dates";
import { formatDateTime } from "@/lib/format";
import { isRoleName, ROLE_LABELS } from "@/lib/permissions";
import { requirePermission } from "@/lib/session";
import { cn } from "@/lib/utils";
import { PatientFilter } from "./patient-filter";

export const metadata: Metadata = { title: "Audit log" };

const ACTION_LABELS: Record<(typeof AUDIT_ACTIONS)[number], string> = {
  LOGIN: "Signed in",
  LOGIN_FAILED: "Failed sign-in",
  LOGOUT: "Signed out",
  VIEW: "Viewed",
  CREATE: "Created",
  UPDATE: "Changed",
  EXPORT: "Exported",
  USER_ADMIN: "User admin",
};
const ACTION_STYLES: Partial<Record<(typeof AUDIT_ACTIONS)[number], string>> = {
  LOGIN_FAILED: "border-red-300 text-red-800 dark:border-red-800 dark:text-red-200",
  EXPORT: "border-violet-300 text-violet-800 dark:border-violet-800 dark:text-violet-200",
  USER_ADMIN: "border-amber-300 text-amber-800 dark:border-amber-800 dark:text-amber-200",
};

/** Records an auditor can open from a row (each open is itself a logged VIEW). */
const RECORD_LINKS: Record<string, string> = { Patient: "/patients", Encounter: "/encounters", Claim: "/claims", Remittance: "/payments" };

export default async function AuditLogPage({ searchParams }: PageProps<"/audit-log">) {
  const user = await requirePermission({ auditLog: ["read"] });
  const filters = parseAuditFilters(await searchParams);
  const today = hospitalToday();
  const from = filters.from ?? toDateInput(addDays(today, -30));
  const to = filters.to ?? toDateInput(today);
  const [log, staff, patientMrn] = await Promise.all([
    listAuditLog(user, filters),
    listStaff(user),
    filters.patient ? getPatientMrn(filters.patient) : Promise.resolve(null),
  ]);

  const query = (changes: Partial<AuditFilters>) => {
    const next = { ...filters, from, to, ...changes };
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(next)) if (value !== null && value !== undefined && !(key === "page" && value === 1)) params.set(key, String(value));
    return params.toString();
  };

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Audit log</h1>
          <p className="text-sm text-muted-foreground">
            Every sign-in, patient record view, change and export. Rows can&apos;t be edited or deleted (database trigger). Your own
            searches here are logged too.
          </p>
        </div>
        <Button asChild variant="outline">
          <a href={`/audit-log/export?${query({ page: 1 })}`}>
            <Download aria-hidden />
            Export CSV
          </a>
        </Button>
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-3 shadow-card">
        <form method="get" className="flex flex-wrap items-end gap-3">
          {filters.patient && <input type="hidden" name="patient" value={filters.patient} />}
          <div className="grid gap-1">
            <Label htmlFor="from" className="text-xs">From</Label>
            <Input id="from" name="from" type="date" defaultValue={from} max={toDateInput(today)} className="w-40" />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="to" className="text-xs">To</Label>
            <Input id="to" name="to" type="date" defaultValue={to} max={toDateInput(today)} className="w-40" />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="user" className="text-xs">Staff member</Label>
            <NativeSelect id="user" name="user" defaultValue={filters.user ?? ""} className="w-56">
              <NativeSelectOption value="">Everyone</NativeSelectOption>
              {staff.map((s) => (
                <NativeSelectOption key={s.id} value={s.id}>
                  {s.name}
                  {isRoleName(s.role) ? ` (${ROLE_LABELS[s.role]})` : ""}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <div className="grid gap-1">
            <Label htmlFor="action" className="text-xs">Action</Label>
            <NativeSelect id="action" name="action" defaultValue={filters.action ?? ""} className="w-40">
              <NativeSelectOption value="">Any</NativeSelectOption>
              {AUDIT_ACTIONS.map((a) => (
                <NativeSelectOption key={a} value={a}>
                  {ACTION_LABELS[a]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <Button type="submit">
            Apply
          </Button>
        </form>
        <PatientFilter currentMrn={patientMrn} />
      </div>

      <p className="text-sm text-muted-foreground">
        {log.total.toLocaleString("en-US")} events{log.total > AUDIT_EXPORT_LIMIT ? ` (the CSV export holds the newest ${AUDIT_EXPORT_LIMIT.toLocaleString("en-US")})` : ""}.
      </p>

      <div className="min-w-0 overflow-hidden rounded-lg border bg-card shadow-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>When (hospital time)</TableHead>
              <TableHead>Who</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Record</TableHead>
              <TableHead>Patient</TableHead>
              <TableHead>IP address</TableHead>
              <TableHead>Details</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {log.rows.map((row) => {
              const link = row.entityType && row.entityId ? RECORD_LINKS[row.entityType] : undefined;
              const details = row.details === null ? "" : JSON.stringify(row.details);
              return (
                <TableRow key={row.id} className="align-top">
                  <TableCell className="text-xs tabular-nums">{formatDateTime(row.occurredAt)}</TableCell>
                  <TableCell className="text-xs">
                    <span className="font-medium">{row.userName ?? "Unknown"}</span>
                    <span className="block text-muted-foreground">{row.userRole && isRoleName(row.userRole) ? ROLE_LABELS[row.userRole] : (row.userRole ?? "")}</span>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className={cn("font-normal", ACTION_STYLES[row.action])}>
                      {ACTION_LABELS[row.action]}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs">
                    {row.entityType}
                    {row.entityId && (
                      <span className="block font-mono text-muted-foreground">
                        {link ? (
                          <Link href={`${link}/${row.entityId}`} prefetch={false} className="hover:underline">
                            {row.entityId.slice(0, 13)}…
                          </Link>
                        ) : (
                          `${row.entityId.slice(0, 13)}…`
                        )}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {row.patientId && row.patientMrn && (
                      <Link href={`/audit-log?${query({ patient: row.patientId, page: 1 })}`} prefetch={false} className="hover:underline" title="Show only this patient">
                        {row.patientMrn}
                      </Link>
                    )}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">{row.ipAddress ?? ""}</TableCell>
                  <TableCell className="max-w-80 text-xs">
                    <span className="block truncate font-mono text-muted-foreground" title={details}>
                      {details}
                    </span>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span>
          page {Math.min(filters.page, log.pageCount)} of {log.pageCount}
        </span>
        <div className="flex gap-2">
          <Button asChild variant="outline" size="sm" className={cn(filters.page <= 1 && "pointer-events-none opacity-50")}>
            <Link href={`/audit-log?${query({ page: filters.page - 1 })}`} prefetch={false}>
              Previous
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm" className={cn(filters.page >= log.pageCount && "pointer-events-none opacity-50")}>
            <Link href={`/audit-log?${query({ page: filters.page + 1 })}`} prefetch={false}>
              Next
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
