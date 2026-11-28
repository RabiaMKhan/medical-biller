import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { EncounterStatusBadge } from "@/components/status-badges";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ENCOUNTER_TYPE_CODES, ENCOUNTER_TYPE_LABELS } from "@/lib/codes";
import { ENCOUNTER_VIEWS, listEncounters, type EncounterView } from "@/lib/data/encounters";
import { ageInYears } from "@/lib/dates";
import { formatDateTime, formatDuration, formatPatientName } from "@/lib/format";
import { requirePermission } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Encounters" };

// Filters are not PHI, so they can live in the URL (shareable, back button works).
// Bad values fall back to defaults instead of erroring.
const filtersSchema = z.object({
  view: z.enum(Object.keys(ENCOUNTER_VIEWS) as [EncounterView, ...EncounterView[]]).catch("active"),
  type: z.enum(ENCOUNTER_TYPE_CODES).nullable().catch(null),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});

export default async function EncountersPage({ searchParams }: PageProps<"/encounters">) {
  const user = await requirePermission({ encounter: ["read"] });
  const raw = await searchParams;
  const filters = filtersSchema.parse({ view: raw.view, type: raw.type ?? null, page: raw.page ?? 1 });
  const { rows, total, pageCount, queueCounts } = await listEncounters(user, filters);

  const href = (changes: Partial<typeof filters>) => {
    const next = { ...filters, page: 1, ...changes };
    const params = new URLSearchParams({ view: next.view });
    if (next.type) params.set("type", next.type);
    if (next.page > 1) params.set("page", String(next.page));
    return `/encounters?${params}`;
  };
  const now = new Date();

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Encounters</h1>
        <p className="text-sm text-muted-foreground">
          ED and outpatient visits. Register a new visit from the patient&apos;s chart.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Work queues" className="flex gap-1 rounded-lg bg-muted p-1">
          {(Object.keys(ENCOUNTER_VIEWS) as EncounterView[]).map((view) => {
            const count = view === "all" ? null : queueCounts[view];
            return (
              <Link
                key={view}
                href={href({ view })}
                prefetch={false}
                aria-current={filters.view === view ? "page" : undefined}
                className={cn(
                  "rounded-md px-3 py-1 text-sm",
                  filters.view === view ? "bg-card font-medium text-foreground shadow-sm ring-1 ring-border" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {ENCOUNTER_VIEWS[view].label}
                {count !== null && <span className="ml-1.5 tabular-nums text-muted-foreground">{count}</span>}
              </Link>
            );
          })}
        </nav>
        <nav aria-label="Visit type" className="flex gap-1 text-sm">
          {[null, ...ENCOUNTER_TYPE_CODES].map((type) => (
            <Link
              key={type ?? "any"}
              href={href({ type })}
              prefetch={false}
              aria-current={filters.type === type ? "page" : undefined}
              className={cn(
                "rounded-md px-2.5 py-1",
                filters.type === type ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {type ? ENCOUNTER_TYPE_LABELS[type] : "All types"}
            </Link>
          ))}
        </nav>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">No encounters in this queue.</p>
      ) : (
        <div className="min-w-0 overflow-hidden rounded-lg border bg-card shadow-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Account</TableHead>
                <TableHead>Patient</TableHead>
                <TableHead>MRN</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Department</TableHead>
                <TableHead>Reason for visit</TableHead>
                <TableHead>Arrived</TableHead>
                <TableHead>{filters.view === "active" ? "Time in dept" : "Length of stay"}</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="font-mono text-xs">
                    <Link href={`/encounters/${row.id}`} prefetch={false} className="hover:underline">
                      {row.accountNumber}
                    </Link>
                  </TableCell>
                  <TableCell className="font-medium">
                    {formatPatientName(row.patient)}{" "}
                    <span className="font-normal text-muted-foreground">({ageInYears(row.patient.dateOfBirth)} y)</span>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{row.patient.mrn}</TableCell>
                  <TableCell>{ENCOUNTER_TYPE_LABELS[row.type]}</TableCell>
                  <TableCell>{row.department.name}</TableCell>
                  <TableCell className="max-w-48 truncate">{row.chiefComplaint}</TableCell>
                  <TableCell>{formatDateTime(row.arrivedAt)}</TableCell>
                  <TableCell className="tabular-nums">
                    {row.status === "CANCELLED" ? "None" : formatDuration(row.arrivedAt, row.dischargedAt ?? now)}
                  </TableCell>
                  <TableCell>
                    <EncounterStatusBadge status={row.status} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span>
          {total.toLocaleString("en-US")} encounters · page {Math.min(filters.page, pageCount)} of {pageCount}
        </span>
        <div className="flex gap-2">
          <Button asChild variant="outline" size="sm" className={cn(filters.page <= 1 && "pointer-events-none opacity-50")}>
            <Link href={href({ page: filters.page - 1 })} prefetch={false} aria-disabled={filters.page <= 1}>
              Previous
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm" className={cn(filters.page >= pageCount && "pointer-events-none opacity-50")}>
            <Link href={href({ page: filters.page + 1 })} prefetch={false} aria-disabled={filters.page >= pageCount}>
              Next
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
