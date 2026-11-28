import { CircleCheck, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { RankedBars, SegmentedBar, type BarPart } from "@/components/charts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DAYS_IN_AR_WINDOW, getRevenueReport, listReportPayers, PATIENT_GROUP, SELF_PAY } from "@/lib/data/reports";
import { addDays, hospitalToday, parseDateOnly, toDateInput } from "@/lib/dates";
import { formatDateOnly } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { CARC_LABELS } from "@/lib/payments/codes";
import { AGING_BUCKETS, BENCHMARKS, DNFB_LATE_DAYS, meetsBenchmark, type BenchmarkKey } from "@/lib/reports/kpi";
import { requirePermission } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Reports" };

const PRESETS = [30, 90, 180] as const;
const AGING_COLORS = ["--aging-1", "--aging-2", "--aging-3", "--aging-4", "--aging-5"] as const;
const pct = (value: number | null) => (value === null ? "No data" : `${(value * 100).toFixed(1)}%`);
const compact = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: cents >= 10_000_000 ? "compact" : "standard", maximumFractionDigits: cents >= 10_000_000 ? 1 : 0 }).format(cents / 100);

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const user = await requirePermission({ report: ["read"] });
  const raw = await searchParams;
  const today = hospitalToday();
  const payers = await listReportPayers();
  const payerParam = typeof raw.payer === "string" && (raw.payer === SELF_PAY || payers.some((p) => p.id === raw.payer)) ? raw.payer : null;
  let from = (typeof raw.from === "string" && parseDateOnly(raw.from)) || addDays(today, -90);
  let to = (typeof raw.to === "string" && parseDateOnly(raw.to)) || today;
  if (from > to) [from, to] = [to, from];
  if (to > today) to = today;

  const report = await getRevenueReport(user, { payer: payerParam, from, to });
  const payerName = payerParam === SELF_PAY ? "Self-pay patients" : (payers.find((p) => p.id === payerParam)?.name ?? "All payers");
  const presetHref = (days: number) => {
    const params = new URLSearchParams({ from: toDateInput(addDays(today, -days)), to: toDateInput(today) });
    if (payerParam) params.set("payer", payerParam);
    return `/reports?${params}`;
  };
  const dnfbTotal = report.dnfb.reduce((s, d) => s + d.cents, 0);
  const agingParts: BarPart[] = AGING_BUCKETS.map((bucket, i) => ({
    key: bucket.key,
    label: bucket.label,
    value: report.aging.totals[i],
    display: formatCents(report.aging.totals[i]),
    color: AGING_COLORS[i],
    ink: i < 2 ? "dark" : "light",
  }));

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Revenue cycle reports</h1>
        <p className="text-sm text-muted-foreground">
          The numbers a billing office manager watches. Rates use visits with a date of service in the period; A/R is as of today.
        </p>
      </div>

      {/* Filters: one row above everything they scope. Date range first. */}
      <form method="get" className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-3 shadow-card">
        <div className="flex flex-wrap items-center gap-1" aria-label="Date range presets">
          {PRESETS.map((days) => (
            <Button key={days} asChild variant="ghost" size="sm">
              <Link href={presetHref(days)} prefetch={false}>
                Last {days} days
              </Link>
            </Button>
          ))}
        </div>
        <div className="grid gap-1">
          <Label htmlFor="from" className="text-xs">Service from</Label>
          <Input id="from" name="from" type="date" defaultValue={toDateInput(from)} max={toDateInput(today)} className="w-40" />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="to" className="text-xs">to</Label>
          <Input id="to" name="to" type="date" defaultValue={toDateInput(to)} max={toDateInput(today)} className="w-40" />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="payer" className="text-xs">Payer</Label>
          <NativeSelect id="payer" name="payer" defaultValue={payerParam ?? ""} className="w-64">
            <NativeSelectOption value="">All payers</NativeSelectOption>
            {payers.map((p) => (
              <NativeSelectOption key={p.id} value={p.id}>
                {p.name}
              </NativeSelectOption>
            ))}
            <NativeSelectOption value={SELF_PAY}>Self-pay patients</NativeSelectOption>
          </NativeSelect>
        </div>
        <Button type="submit">
          Apply
        </Button>
        <p className="basis-full text-xs text-muted-foreground">
          {payerName} · service {formatDateOnly(from)} to {formatDateOnly(to)}
        </p>
      </form>

      <section aria-label="Key performance indicators" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Kpi label="Days in A/R" value={report.daysInAR === null ? "No data" : `${report.daysInAR.toFixed(1)} days`} benchmark="daysInAR" raw={report.daysInAR}>
          {formatCents(report.aging.totalCents)} A/R ÷ average daily charges (last {DAYS_IN_AR_WINDOW} days: {formatCents(report.chargesBilledCents)})
        </Kpi>
        <Kpi label="Clean claim rate" value={pct(report.outcomes.cleanClaimRate)} benchmark="cleanClaimRate" raw={report.outcomes.cleanClaimRate}>
          {report.outcomes.clean} of {report.outcomes.decided} decided claims paid on the first try, no denial
        </Kpi>
        <Kpi label="Denial rate" value={pct(report.outcomes.denialRate)} benchmark="denialRate" raw={report.outcomes.denialRate}>
          {report.outcomes.denied} of {report.outcomes.decided} decided claims had a denial on the first decision
        </Kpi>
        <Kpi label="Net collection rate" value={pct(report.collections.ncr)} benchmark="netCollectionRate" raw={report.collections.ncr}>
          Payments ÷ (charges − contractual adjustments), for settled visits. Unpaid patient balances and write-offs pull it down.
        </Kpi>
        <Kpi label="Total A/R" value={compact(report.aging.totalCents)}>
          Open balances today: {formatCents(report.aging.totals.slice(3).reduce((a, b) => a + b, 0))} is over 90 days old
        </Kpi>
        <Kpi label="DNFB" value={compact(dnfbTotal)}>
          {report.dnfb.reduce((s, d) => s + d.visits, 0)} discharged visits not billed yet, {report.dnfb.reduce((s, d) => s + d.late, 0)} of them over {DNFB_LATE_DAYS} days
        </Kpi>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>A/R aging</CardTitle>
          <CardDescription>Open balances today by who owes them, aged from the date of service. Older is darker.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5">
          <SegmentedBar parts={agingParts} title="A/R by age" />
          <div className="min-w-0 overflow-hidden rounded-lg border bg-card shadow-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Owed by</TableHead>
                  {AGING_BUCKETS.map((b) => (
                    <TableHead key={b.key} className="text-right">
                      {b.label}
                    </TableHead>
                  ))}
                  <TableHead className="text-right">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.aging.rows.map((row) => (
                  <TableRow key={row.group}>
                    <TableCell className={cn("font-medium", row.group === PATIENT_GROUP && "italic")}>{row.group}</TableCell>
                    {row.buckets.map((cents, i) => (
                      <TableCell key={AGING_BUCKETS[i].key} className={cn("text-right tabular-nums", cents === 0 && "text-muted-foreground")}>
                        {formatCents(cents)}
                      </TableCell>
                    ))}
                    <TableCell className="text-right font-medium tabular-nums">{formatCents(row.totalCents)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell>Total</TableCell>
                  {report.aging.totals.map((cents, i) => (
                    <TableCell key={AGING_BUCKETS[i].key} className="text-right tabular-nums">
                      {formatCents(cents)}
                    </TableCell>
                  ))}
                  <TableCell className="text-right tabular-nums">{formatCents(report.aging.totalCents)}</TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Denials by reason</CardTitle>
            <CardDescription>
              Claims denied on the first payer decision, by CARC: number of claims · amount denied. Fixing the top reason first gives the biggest win.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <RankedBars
              title="Denied claims by reason"
              rows={report.outcomes.byReason.map((r) => ({
                key: r.reasonCode,
                label: `CARC ${r.reasonCode}`,
                sublabel: CARC_LABELS[r.reasonCode] ?? "",
                value: r.claims,
                display: `${r.claims} · ${formatCents(r.cents)}`,
                detail: `${CARC_LABELS[r.reasonCode] ?? "Other reason"}: ${formatCents(r.cents)} denied`,
              }))}
            />
          </CardContent>
        </Card>

        <div className="grid content-start gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Collections</CardTitle>
              <CardDescription>Settled visits with service in the period (no claim still waiting for the payer).</CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                <Money label="Gross charges" cents={report.collections.chargesCents} />
                <Money label="Contractual adjustments" cents={report.collections.contractualCents} />
                <Money label="Insurance payments" cents={report.collections.insurancePaidCents} />
                <Money label="Patient payments" cents={report.collections.patientPaidCents} />
                <Money label="Written off (denials, other)" cents={report.collections.writtenOffCents} />
                {report.collections.toPatientCents > 0 && <Money label="Moved to patient (not the payer's)" cents={report.collections.toPatientCents} />}
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Discharged, not final billed (DNFB)</CardTitle>
              <CardDescription>Revenue that can&apos;t be collected until coding and billing finish.</CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Stage</TableHead>
                    <TableHead className="text-right">Visits</TableHead>
                    <TableHead className="text-right">Over {DNFB_LATE_DAYS} days</TableHead>
                    <TableHead className="text-right">Charges</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {report.dnfb.map((row) => (
                    <TableRow key={row.status}>
                      <TableCell>
                        <Link href={row.status === "DISCHARGED" ? "/coding" : "/claims?view=ready"} prefetch={false} className="hover:underline">
                          {row.status === "DISCHARGED" ? "Waiting for coding" : "Coded, not billed"}
                        </Link>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{row.visits}</TableCell>
                      <TableCell className={cn("text-right tabular-nums", row.late > 0 && "font-medium")}>{row.late}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCents(row.cents)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Kpi({ label, value, benchmark, raw, children }: { label: string; value: string; benchmark?: BenchmarkKey; raw?: number | null; children: React.ReactNode }) {
  const met = benchmark ? meetsBenchmark(benchmark, raw ?? null) : null;
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle className="text-3xl font-semibold group-data-[size=sm]/card:text-3xl">{value}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-1.5 text-xs text-muted-foreground">
        <p>{children}</p>
        {benchmark && met !== null && (
          <p className="flex items-center gap-1.5 text-foreground">
            {met ? (
              <CircleCheck className="size-3.5" style={{ color: "var(--status-good)" }} aria-hidden />
            ) : (
              <TriangleAlert className="size-3.5" style={{ color: "var(--status-warning)" }} aria-hidden />
            )}
            {met ? "On target" : "Off target"} · <span className="text-muted-foreground">{BENCHMARKS[benchmark].label}</span>
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function Money({ label, cents }: { label: string; cents: number }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium tabular-nums">{formatCents(cents)}</dd>
    </>
  );
}
