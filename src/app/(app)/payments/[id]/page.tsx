import { Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getRemittanceDetail, type RemittanceDetail } from "@/lib/data/payments";
import { formatDateOnly, formatDateTime, formatPatientName } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { CARC_LABELS, CLAIM_STATUS_CODE_LABELS } from "@/lib/payments/codes";
import { requirePermission } from "@/lib/session";
import { cn } from "@/lib/utils";
import { recordId } from "@/lib/validation/fields";

export const metadata: Metadata = { title: "Remittance" };

const POSTING_STYLES = {
  POSTED: "text-emerald-700 dark:text-emerald-300",
  UNMATCHED: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200",
  EXCEPTION: "border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200",
  RESOLVED: "text-muted-foreground",
} as const;

const POSTING_LABELS = { POSTED: "Posted", UNMATCHED: "Unmatched", EXCEPTION: "Needs a person", RESOLVED: "Closed, not posted" } as const;

const CATEGORY_STYLES = {
  CONTRACTUAL: "text-muted-foreground",
  PATIENT: "text-sky-700 dark:text-sky-300",
  DENIAL: "font-medium text-red-700 dark:text-red-300",
} as const;

export default async function RemittancePage({ params }: PageProps<"/payments/[id]">) {
  const user = await requirePermission({ payment: ["read"] });
  const id = recordId("").safeParse((await params).id);
  if (!id.success) notFound();
  const remittance = await getRemittanceDetail(user, id.data);
  if (!remittance) notFound();

  const posted = remittance.claims.filter((c) => c.postingStatus === "POSTED").length;
  const total = (pick: (c: RemittanceDetail["claims"][number]) => number) => remittance.claims.reduce((sum, c) => sum + pick(c), 0);
  const plb = Array.isArray(remittance.providerAdjustments) ? (remittance.providerAdjustments as { reasonCode: string; reference: string | null; amountCents: number }[]) : [];

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="grid gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">
              Remittance <span className="font-mono">{remittance.traceNumber}</span>
            </h1>
            <Badge variant="secondary">{remittance.source === "MOCK_PAYER" ? "Demo payer" : "Uploaded"}</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            {remittance.payer?.name ?? remittance.payerName} · {formatCents(remittance.paymentCents)} on {formatDateOnly(remittance.paymentDate)}
          </p>
        </div>
        <Button asChild variant="outline">
          <a href={`/payments/${remittance.id}/file`}>
            <Download aria-hidden />
            835 file
          </a>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Payment</CardTitle>
          <CardDescription>Checked before posting: envelope counts, and every claim and line balances (billed − paid = adjustments).</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-3 text-sm sm:grid-cols-3 lg:grid-cols-6">
            <Detail label="Payer">
              {remittance.payer?.name ?? remittance.payerName}
              <span className="block text-xs font-normal text-muted-foreground">payer ID {remittance.payer?.ediPayerId ?? "unknown"}</span>
            </Detail>
            <Detail label="Method (BPR04)">{remittance.paymentMethod === "NON" ? "No payment (notice only)" : remittance.paymentMethod === "CHK" ? "Check" : remittance.paymentMethod}</Detail>
            <Detail label="Check / trace (TRN02)">
              <span className="font-mono">{remittance.traceNumber}</span>
            </Detail>
            <Detail label="Amount (BPR02)">{formatCents(remittance.paymentCents)}</Detail>
            <Detail label="Claims">
              {posted} of {remittance.claims.length} posted
            </Detail>
            <Detail label="Received">
              {formatDateTime(remittance.importedAt)}
              <span className="block text-xs font-normal text-muted-foreground">{remittance.fileName}</span>
            </Detail>
          </dl>
          {plb.length > 0 && (
            <p className="mt-4 text-sm">
              Provider-level adjustments (PLB):{" "}
              {plb.map((p) => `${p.reasonCode} ${p.reference ?? ""} ${formatCents(p.amountCents)}`).join("; ")}
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Claims in this remittance</CardTitle>
          <CardDescription>
            Contract write-downs post automatically, patient amounts move to the patient balance, and denials stay open on the claim.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="min-w-0 overflow-hidden rounded-lg border bg-card shadow-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Claim</TableHead>
                  <TableHead>Patient</TableHead>
                  <TableHead>Payer decision</TableHead>
                  <TableHead className="text-right">Billed</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead className="text-right">Patient</TableHead>
                  <TableHead>Adjustments (CAS)</TableHead>
                  <TableHead>Posting</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {remittance.claims.map((row) => {
                  const reasons = new Map<string, { label: string; amount: number; category: keyof typeof CATEGORY_STYLES }>();
                  for (const a of row.adjustments) {
                    const key = `${a.groupCode}-${a.reasonCode}`;
                    const current = reasons.get(key);
                    reasons.set(key, { label: CARC_LABELS[a.reasonCode] ?? "", amount: (current?.amount ?? 0) + a.amountCents, category: a.category });
                  }
                  return (
                    <TableRow key={row.id} className="align-top">
                      <TableCell className="font-mono text-xs">
                        {row.claim ? (
                          <Link href={`/claims/${row.claim.id}`} prefetch={false} className="hover:underline">
                            {row.claim.claimNumber}
                          </Link>
                        ) : (
                          row.patientControlNumber
                        )}
                        {row.payerClaimControlNumber && <span className="block text-muted-foreground">ICN {row.payerClaimControlNumber}</span>}
                      </TableCell>
                      <TableCell className="font-medium">
                        {row.claim ? formatPatientName(row.claim.encounter.patient) : (row.patientName ?? "")}
                        {row.claim && <span className="block font-mono text-xs font-normal text-muted-foreground">{row.claim.encounter.patient.mrn}</span>}
                      </TableCell>
                      <TableCell className="text-xs">
                        <span className={cn(row.statusCode === "4" && "font-medium text-red-700 dark:text-red-300", row.statusCode === "22" && "font-medium")}>
                          {CLAIM_STATUS_CODE_LABELS[row.statusCode] ?? `Status ${row.statusCode}`}
                        </span>
                        {row.remarkCodes.length > 0 && <span className="block text-muted-foreground">Remarks {row.remarkCodes.join(", ")}</span>}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatCents(row.chargeCents)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCents(row.paidCents)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCents(row.patientResponsibilityCents)}</TableCell>
                      <TableCell className="whitespace-normal text-xs">
                        <ul className="grid gap-0.5">
                          {[...reasons.entries()].map(([code, r]) => (
                            <li key={code} className={CATEGORY_STYLES[r.category]}>
                              <span className="font-mono">{code}</span> {formatCents(r.amount)} <span className="opacity-80">{r.label}</span>
                            </li>
                          ))}
                        </ul>
                      </TableCell>
                      <TableCell className="whitespace-normal text-xs">
                        <Badge variant="outline" className={cn("font-normal", POSTING_STYLES[row.postingStatus])}>
                          {POSTING_LABELS[row.postingStatus]}
                        </Badge>
                        {row.exceptionReason && <span className="mt-1 block max-w-56 whitespace-normal text-muted-foreground">{row.exceptionReason}</span>}
                        {row.resolutionNote && <span className="mt-1 block max-w-56 whitespace-normal text-muted-foreground">Closed: {row.resolutionNote}</span>}
                        {row.postedBy && row.postedAt && (
                          <span className="mt-1 block text-muted-foreground">
                            {row.postedBy.name}, {formatDateTime(row.postedAt)}
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={3}>Total</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCents(total((c) => c.chargeCents))}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCents(total((c) => c.paidCents))}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCents(total((c) => c.patientResponsibilityCents))}</TableCell>
                  <TableCell colSpan={2} />
                </TableRow>
              </TableFooter>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}
