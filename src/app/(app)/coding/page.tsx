import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ENCOUNTER_TYPE_LABELS } from "@/lib/codes";
import { getCodingQueue } from "@/lib/data/coding";
import { formatDateTime, formatPatientName } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { requirePermission } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Coding queue" };

const filtersSchema = z.object({
  view: z.enum(["todo", "coded"]).catch("todo"),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});

export default async function CodingQueuePage({ searchParams }: PageProps<"/coding">) {
  const user = await requirePermission({ coding: ["read"] });
  const raw = await searchParams;
  const filters = filtersSchema.parse({ view: raw.view, page: raw.page ?? 1 });
  const { rows, total, pageCount, dnfb } = await getCodingQueue(user, filters);

  const href = (changes: Partial<typeof filters>) => {
    const next = { ...filters, page: 1, ...changes };
    return `/coding?view=${next.view}${next.page > 1 ? `&page=${next.page}` : ""}`;
  };

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Coding queue</h1>
        <p className="text-sm text-muted-foreground">
          Discharged visits waiting for ICD-10-CM diagnoses and charge review, oldest first.
        </p>
      </div>

      <Card size="sm" className="max-w-md">
        <CardHeader>
          <CardDescription>DNFB: discharged, not final billed</CardDescription>
          <CardTitle className="text-2xl tabular-nums">
            {dnfb.encounters} visits · {formatCents(dnfb.cents)}
          </CardTitle>
          <CardDescription>Revenue the hospital can&apos;t bill until these visits are coded.</CardDescription>
        </CardHeader>
      </Card>

      <nav aria-label="Coding views" className="flex w-fit gap-1 rounded-lg bg-muted p-1">
        {(
          [
            ["todo", "To code"],
            ["coded", "Coded"],
          ] as const
        ).map(([view, label]) => (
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
            {label}
            {view === "todo" && <span className="ml-1.5 tabular-nums text-muted-foreground">{dnfb.encounters}</span>}
          </Link>
        ))}
      </nav>

      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">Nothing here. The queue is clear.</p>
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
                <TableHead>Discharged</TableHead>
                {filters.view === "todo" ? <TableHead>Waiting</TableHead> : <TableHead>Coded</TableHead>}
                <TableHead className="text-right">Charges</TableHead>
                <TableHead className="text-right">Diagnoses</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const days = row.daysWaiting;
                return (
                  <TableRow key={row.id}>
                    <TableCell className="font-mono text-xs">
                      <Link href={`/coding/${row.id}`} prefetch={false} className="hover:underline">
                        {row.accountNumber}
                      </Link>
                    </TableCell>
                    <TableCell className="font-medium">{formatPatientName(row.patient)}</TableCell>
                    <TableCell className="font-mono text-xs">{row.patient.mrn}</TableCell>
                    <TableCell>{ENCOUNTER_TYPE_LABELS[row.type]}</TableCell>
                    <TableCell>{row.department.name}</TableCell>
                    <TableCell>{row.dischargedAt ? formatDateTime(row.dischargedAt) : "None"}</TableCell>
                    {filters.view === "todo" ? (
                      <TableCell className={cn("tabular-nums", days > 7 && "font-medium text-destructive")}>
                        {days === 0 ? "Today" : `${days} ${days === 1 ? "day" : "days"}`}
                      </TableCell>
                    ) : (
                      <TableCell className="text-muted-foreground">
                        {row.codedAt ? formatDateTime(row.codedAt) : ""}
                        {row.codedBy && <span className="block text-xs">{row.codedBy.name}</span>}
                      </TableCell>
                    )}
                    <TableCell className="text-right tabular-nums">
                      {formatCents(row.totalCents)}
                      <span className="block text-xs text-muted-foreground">{row._count.charges} lines</span>
                    </TableCell>
                    <TableCell className={cn("text-right tabular-nums", row._count.diagnoses === 0 && "text-muted-foreground")}>
                      {row._count.diagnoses}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span>
          {total.toLocaleString("en-US")} visits · page {Math.min(filters.page, pageCount)} of {pageCount}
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
