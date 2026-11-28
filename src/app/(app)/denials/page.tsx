import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { ClaimStatusBadge } from "@/components/status-badges";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CLAIM_TYPE_LABELS } from "@/lib/codes";
import { AGE_BUCKETS, DENIAL_VIEWS, getDenialCounts, listDenials, listPendingWriteOffs, type AgeBucket, type DenialView } from "@/lib/data/denials";
import { formatDateOnly, formatDateTime, formatPatientName } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { CARC_LABELS, nextStepFor, WRITE_OFF_REASONS, writeOffLimit, type WriteOffReason } from "@/lib/payments/codes";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/session";
import { cn } from "@/lib/utils";
import { DecideWriteOffButtons } from "./denial-controls";

export const metadata: Metadata = { title: "Denials" };

const filtersSchema = z.object({
  view: z.enum(Object.keys(DENIAL_VIEWS) as [DenialView, ...DenialView[]]).catch("open"),
  reason: z.string().regex(/^[A-Z0-9]{1,5}$/).nullable().catch(null),
  age: z.enum(Object.keys(AGE_BUCKETS) as [AgeBucket, ...AgeBucket[]]).nullable().catch(null),
});

export default async function DenialsPage({ searchParams }: PageProps<"/denials">) {
  const user = await requirePermission({ denial: ["read"] });
  const raw = await searchParams;
  const filters = filtersSchema.parse({ view: raw.view, reason: raw.reason ?? null, age: raw.age ?? null });
  const counts = await getDenialCounts(user);

  const href = (changes: Partial<typeof filters>) => {
    const next = { ...filters, ...changes };
    const params = new URLSearchParams({ view: next.view });
    if (next.reason) params.set("reason", next.reason);
    if (next.age) params.set("age", next.age);
    return `/denials?${params}`;
  };

  const denials = filters.view === "writeoffs" ? null : await listDenials(user, { view: filters.view, reason: filters.reason, age: filters.age });
  const writeOffs = filters.view === "writeoffs" ? await listPendingWriteOffs(user) : null;
  const canApprove = can(user.role, { adjustment: ["approve"] });

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Denials</h1>
        <p className="text-sm text-muted-foreground">
          Claims the payer didn&apos;t pay in full. Fix and resubmit, appeal, or write off, oldest first.
        </p>
      </div>

      <nav aria-label="Denial queues" className="flex w-fit flex-wrap gap-1 rounded-lg bg-muted p-1">
        {(Object.keys(DENIAL_VIEWS) as DenialView[]).map((view) => (
          <Link
            key={view}
            href={href({ view, reason: null, age: null })}
            prefetch={false}
            aria-current={filters.view === view ? "page" : undefined}
            className={cn(
              "rounded-md px-3 py-1 text-sm",
              filters.view === view ? "bg-card font-medium text-foreground shadow-sm ring-1 ring-border" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {DENIAL_VIEWS[view].label}
            <span className="ml-1.5 tabular-nums text-muted-foreground">{counts[view]}</span>
          </Link>
        ))}
      </nav>

      {denials && (
        <>
          <div className="grid gap-2">
            <div className="flex flex-wrap items-center gap-1 text-sm">
              <span className="mr-1 text-muted-foreground">Reason</span>
              <Chip href={href({ reason: null })} active={!filters.reason}>
                All
              </Chip>
              {denials.reasonCounts.map(([code, count]) => (
                <Chip key={code} href={href({ reason: code })} active={filters.reason === code}>
                  <span className="font-mono">{code}</span> {CARC_LABELS[code] ?? ""} <span className="tabular-nums text-muted-foreground">{count}</span>
                </Chip>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1 text-sm">
              <span className="mr-1 text-muted-foreground">Age (days)</span>
              <Chip href={href({ age: null })} active={!filters.age}>
                All
              </Chip>
              {(Object.keys(AGE_BUCKETS) as AgeBucket[]).map((bucket) => (
                <Chip key={bucket} href={href({ age: bucket })} active={filters.age === bucket}>
                  {bucket}
                </Chip>
              ))}
            </div>
          </div>

          <p className="text-sm">
            <span className="font-medium">{denials.rows.length}</span> claim{denials.rows.length === 1 ? "" : "s"} ·{" "}
            <span className="font-medium">{formatCents(denials.totalOpenCents)}</span> still owed by payers
          </p>

          {denials.rows.length === 0 ? (
            <p className="rounded-lg border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">No claims here.</p>
          ) : (
            <div className="min-w-0 overflow-hidden rounded-lg border bg-card shadow-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Claim</TableHead>
                    <TableHead>Patient</TableHead>
                    <TableHead>Payer</TableHead>
                    <TableHead>Decided</TableHead>
                    <TableHead>Denial reasons</TableHead>
                    <TableHead className="text-right">Open</TableHead>
                    <TableHead>Next step</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {denials.rows.map((row) => (
                    <TableRow key={row.id} className="align-top">
                      <TableCell className="font-mono text-xs">
                        <Link href={`/claims/${row.id}`} prefetch={false} className="hover:underline">
                          {row.claimNumber}
                        </Link>
                        <span className="block font-sans text-muted-foreground">{CLAIM_TYPE_LABELS[row.type]}</span>
                      </TableCell>
                      <TableCell className="font-medium">
                        {formatPatientName(row.encounter.patient)}
                        <span className="block font-mono text-xs font-normal text-muted-foreground">{row.encounter.patient.mrn}</span>
                      </TableCell>
                      <TableCell>{row.payer.name}</TableCell>
                      <TableCell className="text-xs">
                        {row.adjudicatedAt ? formatDateOnly(row.adjudicatedAt) : ""}
                        {row.ageDays !== null && <span className={cn("block", row.ageDays > 30 ? "font-medium text-destructive" : "text-muted-foreground")}>{row.ageDays} days</span>}
                      </TableCell>
                      <TableCell className="whitespace-normal text-xs">
                        <ul className="grid gap-0.5">
                          {row.reasons.map((r) => (
                            <li key={r.reasonCode}>
                              <span className="font-mono">
                                {r.groupCode}-{r.reasonCode}
                              </span>{" "}
                              {CARC_LABELS[r.reasonCode] ?? ""} <span className="tabular-nums text-muted-foreground">{formatCents(r.amountCents)}</span>
                            </li>
                          ))}
                        </ul>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatCents(row.openCents)}</TableCell>
                      <TableCell className="max-w-56 whitespace-normal text-xs text-muted-foreground">
                        {row.replacedBy
                          ? `Replacement ${row.replacedBy.claimNumber} is in progress.`
                          : filters.view === "appealed"
                            ? "Waiting for the payer's answer."
                            : row.reasons[0]
                              ? nextStepFor(row.reasons[0].reasonCode)
                              : ""}
                      </TableCell>
                      <TableCell>
                        <ClaimStatusBadge status={row.status} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </>
      )}

      {writeOffs && (
        <>
          <p className="text-sm text-muted-foreground">
            Write-offs above the requester&apos;s limit ({formatCents(writeOffLimit("biller"))} for billers) need a Revenue Cycle
            Manager. Nobody can approve their own request.
          </p>
          {writeOffs.length === 0 ? (
            <p className="rounded-lg border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">No write-offs are waiting.</p>
          ) : (
            <div className="min-w-0 overflow-hidden rounded-lg border bg-card shadow-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Claim</TableHead>
                    <TableHead>Patient</TableHead>
                    <TableHead>Payer</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Reason and note</TableHead>
                    <TableHead>Requested</TableHead>
                    {canApprove && <TableHead>Decision</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {writeOffs.map((row) => (
                    <TableRow key={row.id} className="align-top">
                      <TableCell className="font-mono text-xs">
                        <Link href={`/claims/${row.claim.id}`} prefetch={false} className="hover:underline">
                          {row.claim.claimNumber}
                        </Link>
                      </TableCell>
                      <TableCell className="font-medium">
                        {formatPatientName(row.claim.encounter.patient)}
                        <span className="block font-mono text-xs font-normal text-muted-foreground">{row.claim.encounter.patient.mrn}</span>
                      </TableCell>
                      <TableCell>{row.claim.payer.name}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCents(row.amountCents)}</TableCell>
                      <TableCell className="max-w-64 whitespace-normal text-xs">
                        <span className="font-medium">{WRITE_OFF_REASONS[row.reasonCode as WriteOffReason] ?? row.reasonCode}</span>
                        <span className="block text-muted-foreground">{row.note}</span>
                      </TableCell>
                      <TableCell className="text-xs">
                        {row.requestedBy.name}
                        <span className="block text-muted-foreground">{formatDateTime(row.requestedAt)}</span>
                      </TableCell>
                      {canApprove && (
                        <TableCell>
                          {row.requestedById === user.id ? (
                            <span className="text-xs text-muted-foreground">Your request: another manager decides.</span>
                          ) : (
                            <DecideWriteOffButtons requestId={row.id} />
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Chip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      prefetch={false}
      aria-current={active ? "page" : undefined}
      className={cn(
        "rounded-md border px-2 py-0.5",
        active ? "border-primary/40 bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </Link>
  );
}
