import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getPaymentCounts, listNeedsMatching, listRemittances } from "@/lib/data/payments";
import { formatDateOnly, formatDateTime } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { CLAIM_STATUS_CODE_LABELS } from "@/lib/payments/codes";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/session";
import { cn } from "@/lib/utils";
import { ImportRemittanceButton, MatchClaimForm, ResolveLineForm, RunMockPayerButton } from "./payment-controls";

export const metadata: Metadata = { title: "Payments" };

const VIEWS = { remittances: "Remittances (835)", matching: "Needs matching" } as const;
type View = keyof typeof VIEWS;

const filtersSchema = z.object({
  view: z.enum(["remittances", "matching"]).catch("remittances"),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});

export default async function PaymentsPage({ searchParams }: PageProps<"/payments">) {
  const user = await requirePermission({ payment: ["read"] });
  const raw = await searchParams;
  const filters = filtersSchema.parse({ view: raw.view, page: raw.page ?? 1 });
  const counts = await getPaymentCounts(user);
  const canPost = can(user.role, { payment: ["post"] });
  const href = (view: View, page = 1) => `/payments?view=${view}${page > 1 ? `&page=${page}` : ""}`;

  const remittances = filters.view === "remittances" ? await listRemittances(user, filters.page) : null;
  const matching = filters.view === "matching" ? await listNeedsMatching(user) : null;
  const countFor: Record<View, number> = { remittances: counts.remittances, matching: counts.needsMatching };

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Payments</h1>
          <p className="text-sm text-muted-foreground">
            Payer remittances (X12 835). Each file is checked, then matched claims post to the account ledger automatically.
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {counts.waiting} claim{counts.waiting === 1 ? " is" : "s are"} waiting for a payer response.
          </p>
        </div>
        {canPost && (
          <div className="flex flex-wrap items-start gap-2">
            <ImportRemittanceButton />
            <RunMockPayerButton waiting={counts.waiting} />
          </div>
        )}
      </div>

      <nav aria-label="Payment views" className="flex w-fit flex-wrap gap-1 rounded-lg bg-muted p-1">
        {(Object.keys(VIEWS) as View[]).map((view) => (
          <Link
            key={view}
            href={href(view)}
            prefetch={false}
            aria-current={filters.view === view ? "page" : undefined}
            className={cn(
              "rounded-md px-3 py-1 text-sm",
              filters.view === view ? "bg-card font-medium text-foreground shadow-sm ring-1 ring-border" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {VIEWS[view]}
            <span className={cn("ml-1.5 tabular-nums", view === "matching" && countFor[view] > 0 ? "font-medium text-destructive" : "text-muted-foreground")}>
              {countFor[view]}
            </span>
          </Link>
        ))}
      </nav>

      {remittances && (
        <>
          {remittances.rows.length === 0 ? (
            <p className="rounded-lg border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
              No remittances yet. Submit claims, then use &quot;Get payer responses&quot; or import an 835 file.
            </p>
          ) : (
            <div className="min-w-0 overflow-hidden rounded-lg border bg-card shadow-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Received</TableHead>
                    <TableHead>Payer</TableHead>
                    <TableHead>Check / trace no.</TableHead>
                    <TableHead>Payment date</TableHead>
                    <TableHead className="text-right">Claims</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Posting</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {remittances.rows.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="text-xs">
                        {formatDateTime(row.importedAt)}
                        <span className="block text-muted-foreground">
                          {row.source === "MOCK_PAYER" ? "Demo payer" : `Uploaded by ${row.importedBy.name}`}
                        </span>
                      </TableCell>
                      <TableCell className="font-medium">
                        <Link href={`/payments/${row.id}`} prefetch={false} className="hover:underline">
                          {row.payer?.name ?? row.payerName}
                        </Link>
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        <Link href={`/payments/${row.id}`} prefetch={false} className="hover:underline">
                          {row.traceNumber}
                        </Link>
                        <span className="block text-muted-foreground">{row.paymentMethod === "NON" ? "No payment" : row.paymentMethod}</span>
                      </TableCell>
                      <TableCell>{formatDateOnly(row.paymentDate)}</TableCell>
                      <TableCell className="text-right tabular-nums">{row.claimCount}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCents(row.paymentCents)}</TableCell>
                      <TableCell>
                        {row.openCount === 0 ? (
                          <Badge variant="outline" className="font-normal text-emerald-700 dark:text-emerald-300">All posted</Badge>
                        ) : (
                          <Badge variant="outline" className="border-amber-300 bg-amber-50 font-normal text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
                            {row.openCount} need{row.openCount === 1 ? "s" : ""} a person
                          </Badge>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>
              page {Math.min(filters.page, remittances.pageCount)} of {remittances.pageCount}
            </span>
            <div className="flex gap-2">
              <Button asChild variant="outline" size="sm" className={cn(filters.page <= 1 && "pointer-events-none opacity-50")}>
                <Link href={href("remittances", filters.page - 1)} prefetch={false} aria-disabled={filters.page <= 1}>
                  Previous
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm" className={cn(filters.page >= remittances.pageCount && "pointer-events-none opacity-50")}>
                <Link href={href("remittances", filters.page + 1)} prefetch={false} aria-disabled={filters.page >= remittances.pageCount}>
                  Next
                </Link>
              </Button>
            </div>
          </div>
        </>
      )}

      {matching &&
        (matching.length === 0 ? (
          <p className="rounded-lg border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">Every remittance line is posted.</p>
        ) : (
          <div className="min-w-0 overflow-hidden rounded-lg border bg-card shadow-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Remittance</TableHead>
                  <TableHead>Claim no. in the file</TableHead>
                  <TableHead>Patient (as sent)</TableHead>
                  <TableHead>Payer status</TableHead>
                  <TableHead className="text-right">Billed</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead>Problem</TableHead>
                  {canPost && <TableHead>Action</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {matching.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="text-xs">
                      <Link href={`/payments/${row.remittance.id}`} prefetch={false} className="font-mono hover:underline">
                        {row.remittance.traceNumber}
                      </Link>
                      <span className="block text-muted-foreground">
                        {row.remittance.payerName} · {formatDateOnly(row.remittance.paymentDate)}
                      </span>
                    </TableCell>
                    <TableCell className="font-mono text-xs">{row.patientControlNumber}</TableCell>
                    <TableCell>{row.patientName ?? ""}</TableCell>
                    <TableCell className="text-xs">
                      {row.statusCode} · {CLAIM_STATUS_CODE_LABELS[row.statusCode] ?? "Unknown"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatCents(row.chargeCents)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCents(row.paidCents)}</TableCell>
                    <TableCell className="max-w-64 whitespace-normal text-xs">
                      {row.postingStatus === "UNMATCHED" ? "No claim has this number." : row.exceptionReason}
                      {row.claim && (
                        <Link href={`/claims/${row.claim.id}`} prefetch={false} className="block font-mono underline">
                          {row.claim.claimNumber}
                        </Link>
                      )}
                    </TableCell>
                    {canPost && (
                      <TableCell>
                        <div className="grid gap-2">
                          {row.postingStatus === "UNMATCHED" && <MatchClaimForm remittanceClaimId={row.id} />}
                          <ResolveLineForm remittanceClaimId={row.id} />
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ))}
    </div>
  );
}
