import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { ClaimStatusBadge } from "@/components/status-badges";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CLAIM_TYPE_CODES, CLAIM_TYPE_LABELS, ENCOUNTER_TYPE_LABELS } from "@/lib/codes";
import { CLAIM_VIEWS, CLAIMS_PAGE_SIZE, getClaimCounts, listClaims, listReadyToBill, type ClaimView } from "@/lib/data/claims";
import { formatDateOnly, formatDateTime, formatPatientName } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/session";
import { cn } from "@/lib/utils";
import { BillPatientButton } from "../statements/statement-controls";
import { BuildClaimsButton, SubmitAllButton } from "./claim-controls";

export const metadata: Metadata = { title: "Claims" };

const filtersSchema = z.object({
  view: z.enum(Object.keys(CLAIM_VIEWS) as [ClaimView, ...ClaimView[]]).catch("ready"),
  type: z.enum(CLAIM_TYPE_CODES).nullable().catch(null),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});

export default async function ClaimsPage({ searchParams }: PageProps<"/claims">) {
  const user = await requirePermission({ claim: ["read"] });
  const raw = await searchParams;
  const filters = filtersSchema.parse({ view: raw.view, type: raw.type ?? null, page: raw.page ?? 1 });
  const counts = await getClaimCounts(user);
  const canBuild = can(user.role, { claim: ["create"] });
  const canSubmit = can(user.role, { claim: ["submit"] });

  const href = (changes: Partial<typeof filters>) => {
    const next = { ...filters, page: 1, ...changes };
    const params = new URLSearchParams({ view: next.view });
    if (next.type) params.set("type", next.type);
    if (next.page > 1) params.set("page", String(next.page));
    return `/claims?${params}`;
  };
  const countFor: Record<ClaimView, number> = counts;
  const ready = filters.view === "ready" ? await listReadyToBill(user, filters.page) : null;
  const claims = filters.view === "ready" ? null : await listClaims(user, { ...filters, view: filters.view });
  const pageCount = claims ? claims.pageCount : Math.max(1, Math.ceil(counts.ready / CLAIMS_PAGE_SIZE));

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Claims</h1>
          <p className="text-sm text-muted-foreground">
            Build claims from coded visits, fix scrubber errors, and submit 837 files to the clearinghouse.
          </p>
        </div>
        {filters.view === "submit" && canSubmit && <SubmitAllButton count={counts.submit} />}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Claim queues" className="flex flex-wrap gap-1 rounded-lg bg-muted p-1">
          {(Object.keys(CLAIM_VIEWS) as ClaimView[]).map((view) => (
            <Link
              key={view}
              href={href({ view, type: null })}
              prefetch={false}
              aria-current={filters.view === view ? "page" : undefined}
              className={cn(
                "rounded-md px-3 py-1 text-sm",
                filters.view === view ? "bg-card font-medium text-foreground shadow-sm ring-1 ring-border" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {CLAIM_VIEWS[view].label}
              <span className="ml-1.5 tabular-nums text-muted-foreground">{countFor[view]}</span>
            </Link>
          ))}
        </nav>
        {filters.view !== "ready" && (
          <nav aria-label="Claim type" className="flex gap-1 text-sm">
            {[null, ...CLAIM_TYPE_CODES].map((type) => (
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
                {type ? CLAIM_TYPE_LABELS[type] : "All types"}
              </Link>
            ))}
          </nav>
        )}
      </div>

      {ready && <ReadyToBill rows={ready} canBuild={canBuild} />}
      {claims && <ClaimTable rows={claims.rows} submittedView={filters.view === "submitted"} />}

      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span>
          page {Math.min(filters.page, pageCount)} of {pageCount}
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

function ReadyToBill({ rows, canBuild }: { rows: Awaited<ReturnType<typeof listReadyToBill>>; canBuild: boolean }) {
  if (rows.length === 0) return <p className="rounded-lg border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">No coded visits are waiting.</p>;
  return (
    <div className="min-w-0 overflow-hidden rounded-lg border bg-card shadow-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Account</TableHead>
            <TableHead>Patient</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Visit</TableHead>
            <TableHead>Coded</TableHead>
            <TableHead>Primary payer</TableHead>
            <TableHead className="text-right">Hospital</TableHead>
            <TableHead className="text-right">Doctor</TableHead>
            {canBuild && <TableHead />}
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
                {formatPatientName(row.patient)}
                <span className="block font-mono text-xs font-normal text-muted-foreground">{row.patient.mrn}</span>
              </TableCell>
              <TableCell>{ENCOUNTER_TYPE_LABELS[row.type]}</TableCell>
              <TableCell>{formatDateTime(row.arrivedAt)}</TableCell>
              <TableCell className="text-muted-foreground">{row.codedAt ? formatDateTime(row.codedAt) : ""}</TableCell>
              <TableCell>{row.payerName ?? <span className="text-muted-foreground">Self-pay</span>}</TableCell>
              <TableCell className="text-right tabular-nums">{formatCents(row.facilityCents)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatCents(row.professionalCents)}</TableCell>
              {canBuild && (
                <TableCell className="text-right">
                  {row.payerName ? <BuildClaimsButton encounterId={row.id} /> : <BillPatientButton encounterId={row.id} />}
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function ClaimTable({
  rows,
  submittedView,
}: {
  rows: Awaited<ReturnType<typeof listClaims>>["rows"];
  submittedView: boolean;
}) {
  if (rows.length === 0) return <p className="rounded-lg border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">No claims here.</p>;
  return (
    <div className="min-w-0 overflow-hidden rounded-lg border bg-card shadow-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Claim</TableHead>
            <TableHead>Form</TableHead>
            <TableHead>Patient</TableHead>
            <TableHead>Payer</TableHead>
            <TableHead>Service date</TableHead>
            <TableHead className="text-right">Charges</TableHead>
            <TableHead>{submittedView ? "Submitted" : "Scrubber"}</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id}>
              <TableCell className="font-mono text-xs">
                <Link href={`/claims/${row.id}`} prefetch={false} className="hover:underline">
                  {row.claimNumber}
                </Link>
              </TableCell>
              <TableCell className="text-xs">
                {CLAIM_TYPE_LABELS[row.type]}
                {row.renderingProvider && (
                  <span className="block text-muted-foreground">
                    {row.renderingProvider.lastName}, {row.renderingProvider.credential}
                  </span>
                )}
              </TableCell>
              <TableCell className="font-medium">
                {formatPatientName(row.encounter.patient)}
                <span className="block font-mono text-xs font-normal text-muted-foreground">{row.encounter.patient.mrn}</span>
              </TableCell>
              <TableCell>{row.payer.name}</TableCell>
              <TableCell>
                {formatDateOnly(row.statementFrom)}
                <span className="block text-xs text-muted-foreground">File by {formatDateOnly(row.filingDeadline)}</span>
              </TableCell>
              <TableCell className="text-right tabular-nums">{formatCents(row.totalChargeCents)}</TableCell>
              <TableCell className="text-xs">
                {submittedView ? (
                  row.submittedAt ? formatDateTime(row.submittedAt) : ""
                ) : (
                  <>
                    {row.errors > 0 && <span className="block font-medium text-destructive">{row.errors} error{row.errors === 1 ? "" : "s"}</span>}
                    {row.warnings > 0 && <span className="block text-amber-700 dark:text-amber-300">{row.warnings} warning{row.warnings === 1 ? "" : "s"}</span>}
                    {row.errors === 0 && row.warnings === 0 && <span className="text-muted-foreground">Clean</span>}
                  </>
                )}
              </TableCell>
              <TableCell>
                <ClaimStatusBadge status={row.status} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
