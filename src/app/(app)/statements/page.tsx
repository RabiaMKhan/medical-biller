import { FileText } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listPatientBalances, listSentStatements, STATEMENT_VIEWS, type StatementView } from "@/lib/data/patient-billing";
import { hospitalToday, toDateInput } from "@/lib/dates";
import { formatDateOnly, formatPatientName } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { noticeLabel } from "@/lib/patient-billing/rules";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/session";
import { cn } from "@/lib/utils";
import { CreateStatementButton, PostPaymentButton, RunStatementCycleButton } from "./statement-controls";

export const metadata: Metadata = { title: "Statements" };

const filtersSchema = z.object({
  view: z.enum(Object.keys(STATEMENT_VIEWS) as [StatementView, ...StatementView[]]).catch("due"),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});

export default async function StatementsPage({ searchParams }: PageProps<"/statements">) {
  const user = await requirePermission({ payment: ["read"] });
  const raw = await searchParams;
  const filters = filtersSchema.parse({ view: raw.view, page: raw.page ?? 1 });
  const canPost = can(user.role, { payment: ["post"] });
  const today = toDateInput(hospitalToday());
  const href = (view: StatementView, page = 1) => `/statements?view=${view}${page > 1 ? `&page=${page}` : ""}`;

  const balances = filters.view === "sent" ? null : await listPatientBalances(user, { dueOnly: filters.view === "due", page: filters.page });
  const sent = filters.view === "sent" ? await listSentStatements(user, filters.page) : null;
  const pageCount = balances?.pageCount ?? sent?.pageCount ?? 1;

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Statements</h1>
          <p className="text-sm text-muted-foreground">
            What patients owe after insurance (deductible, coinsurance, copay) and self-pay visits. Statements go out every 28 days
            while a balance is open: statement, second notice, then final notice.
          </p>
        </div>
        {canPost && balances && <RunStatementCycleButton due={balances.dueCount} />}
      </div>

      <nav aria-label="Statement views" className="flex w-fit flex-wrap gap-1 rounded-lg bg-muted p-1">
        {(Object.keys(STATEMENT_VIEWS) as StatementView[]).map((view) => (
          <Link
            key={view}
            href={href(view)}
            prefetch={false}
            aria-current={filters.view === view ? "page" : undefined}
            className={cn("rounded-md px-3 py-1 text-sm", filters.view === view ? "bg-card font-medium text-foreground shadow-sm ring-1 ring-border" : "text-muted-foreground hover:text-foreground")}
          >
            {STATEMENT_VIEWS[view].label}
            {view === "due" && balances && <span className="ml-1.5 tabular-nums text-muted-foreground">{balances.dueCount}</span>}
          </Link>
        ))}
      </nav>

      {balances && (
        <>
          <p className="text-sm">
            <span className="font-medium">{balances.total}</span> patient{balances.total === 1 ? "" : "s"} ·{" "}
            <span className="font-medium">{formatCents(balances.totalCents)}</span> owed by patients
          </p>
          {balances.rows.length === 0 ? (
            <p className="rounded-lg border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">Nobody here.</p>
          ) : (
            <div className="min-w-0 overflow-hidden rounded-lg border bg-card shadow-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Patient</TableHead>
                    <TableHead className="text-right">Visits</TableHead>
                    <TableHead>Oldest visit</TableHead>
                    <TableHead>Last statement</TableHead>
                    <TableHead className="text-right">Owes</TableHead>
                    {canPost && <TableHead />}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {balances.rows.map((row) => (
                    <TableRow key={row.patientId}>
                      <TableCell className="font-medium">
                        <Link href={`/patients/${row.patientId}`} prefetch={false} className="hover:underline">
                          {formatPatientName(row.patient)}
                        </Link>
                        <span className="block font-mono text-xs font-normal text-muted-foreground">{row.patient.mrn}</span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{row.visits}</TableCell>
                      <TableCell>{formatDateOnly(hospitalToday(row.oldestVisit))}</TableCell>
                      <TableCell className="text-xs">
                        {row.lastStatementDate ? formatDateOnly(row.lastStatementDate) : <span className="text-muted-foreground">Never</span>}
                        {row.due && <Badge variant="outline" className="ml-2 font-normal">Due</Badge>}
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">{formatCents(row.balanceCents)}</TableCell>
                      {canPost && (
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-2">
                            <CreateStatementButton patientId={row.patientId} size="sm" showSent />
                            <PostPaymentButton patientId={row.patientId} owedCents={row.balanceCents} today={today} size="sm" />
                          </div>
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

      {sent &&
        (sent.rows.length === 0 ? (
          <p className="rounded-lg border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">No statements yet.</p>
        ) : (
          <div className="min-w-0 overflow-hidden rounded-lg border bg-card shadow-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Statement</TableHead>
                  <TableHead>Patient</TableHead>
                  <TableHead>Notice</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Due</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>Made by</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sent.rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="font-mono text-xs">
                      <a href={`/statements/${row.id}/pdf`} target="_blank" rel="noopener" className="inline-flex items-center gap-1 hover:underline">
                        <FileText className="size-3.5" aria-hidden />
                        {row.statementNumber}
                      </a>
                    </TableCell>
                    <TableCell className="font-medium">
                      <Link href={`/patients/${row.patient.id}`} prefetch={false} className="hover:underline">
                        {formatPatientName(row.patient)}
                      </Link>
                      <span className="block font-mono text-xs font-normal text-muted-foreground">{row.patient.mrn}</span>
                    </TableCell>
                    <TableCell>
                      <span className={cn(row.noticeNumber >= 3 && "font-medium text-destructive")}>{noticeLabel(row.noticeNumber)}</span>
                    </TableCell>
                    <TableCell>{formatDateOnly(row.statementDate)}</TableCell>
                    <TableCell>{formatDateOnly(row.dueDate)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCents(row.balanceCents)}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{row.createdBy.name}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ))}

      {pageCount > 1 && (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>
            page {Math.min(filters.page, pageCount)} of {pageCount}
          </span>
          <div className="flex gap-2">
            <Button asChild variant="outline" size="sm" className={cn(filters.page <= 1 && "pointer-events-none opacity-50")}>
              <Link href={href(filters.view, filters.page - 1)} prefetch={false}>
                Previous
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm" className={cn(filters.page >= pageCount && "pointer-events-none opacity-50")}>
              <Link href={href(filters.view, filters.page + 1)} prefetch={false}>
                Next
              </Link>
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
