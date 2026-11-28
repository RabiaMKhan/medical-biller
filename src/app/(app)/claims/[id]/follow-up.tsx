// Claim page, after submission: what the payer decided, the ledger for this claim,
// and the denial follow-up (next step, actions, notes, write-offs). Server component.
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { ClaimStatus } from "@/generated/prisma/enums";
import type { ClaimFollowUp } from "@/lib/data/payments";
import { formatDateOnly, formatDateTime } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { CARC_LABELS, CLAIM_STATUS_CODE_LABELS, isOpenDenial, nextStepFor, RARC_LABELS, WRITE_OFF_REASONS, type WriteOffReason } from "@/lib/payments/codes";
import { cn } from "@/lib/utils";
import { AddNoteForm, AppealButton, CorrectClaimButton, WriteOffButton } from "../../denials/denial-controls";

const NOTE_KIND_LABELS = { NOTE: "Note", APPEAL: "Appeal", PAYER: "Payer", SYSTEM: "System" } as const;
const NOTE_KIND_STYLES = {
  NOTE: "",
  APPEAL: "border-violet-300 text-violet-800 dark:border-violet-800 dark:text-violet-200",
  PAYER: "border-sky-300 text-sky-800 dark:border-sky-800 dark:text-sky-200",
  SYSTEM: "text-muted-foreground",
} as const;

type Props = {
  claim: { id: string; claimNumber: string; status: ClaimStatus; totalChargeCents: number; institutional: boolean; replaced: boolean };
  followUp: ClaimFollowUp;
  permissions: { correct: boolean; appeal: boolean; writeOff: boolean; note: boolean; writeOffLimitCents: number };
};

export function ClaimFollowUpSection({ claim, followUp, permissions }: Props) {
  const insurance = followUp.entries.filter((e) => e.bucket === "INSURANCE");
  const sumType = (...types: string[]) => -insurance.filter((e) => types.includes(e.type)).reduce((sum, e) => sum + e.amountCents, 0);
  const paid = sumType("INSURANCE_PAYMENT");
  const contractual = sumType("CONTRACTUAL_ADJUSTMENT");
  const toPatient = sumType("TRANSFER");
  const writtenOff = sumType("WRITE_OFF");
  const openDenial = isOpenDenial(claim.status) && !claim.replaced;
  const decision = followUp.inForce;
  const payerOwes = followUp.entries.reduce<number[]>((totals, entry) => {
    const previous = totals.at(-1) ?? 0;
    return [...totals, entry.bucket === "INSURANCE" ? previous + entry.amountCents : previous];
  }, []);

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Payments</CardTitle>
          <CardDescription>From the payer&apos;s 835 remittances. Balances are the sum of the ledger rows below.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5">
          <dl className="grid gap-3 text-sm sm:grid-cols-3 lg:grid-cols-6">
            <Money label="Billed" cents={claim.totalChargeCents} />
            <Money label="Paid by payer" cents={paid} />
            <Money label="Contractual" cents={contractual} />
            <Money label="Moved to patient" cents={toPatient} />
            <Money label="Written off" cents={writtenOff} />
            <Money label="Payer still owes" cents={followUp.insuranceCents} strong={followUp.insuranceCents !== 0} />
          </dl>

          {decision ? (
            <div className="grid gap-2">
              <h3 className="text-sm font-medium">
                Payer decision · {CLAIM_STATUS_CODE_LABELS[decision.statusCode] ?? decision.statusCode} on {formatDateOnly(decision.remittance.paymentDate)}
                {decision.remarkCodes.length > 0 && <span className="font-normal text-muted-foreground"> · remarks {decision.remarkCodes.join(", ")}</span>}
              </h3>
              <div className="min-w-0 overflow-hidden rounded-lg border bg-card shadow-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Line</TableHead>
                      <TableHead>Service</TableHead>
                      <TableHead className="text-right">Billed</TableHead>
                      <TableHead className="text-right">Allowed</TableHead>
                      <TableHead className="text-right">Paid</TableHead>
                      <TableHead>Adjustments</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {decision.lines.map((line) => {
                      const adjustments = decision.adjustments.filter((a) => a.serviceLineId === line.id);
                      const denied = adjustments.some((a) => a.category === "DENIAL");
                      return (
                        <TableRow key={line.id} className={cn("align-top", denied && "bg-red-50/60 dark:bg-red-950/30")}>
                          <TableCell className="tabular-nums">{line.lineItemControl ?? line.sequence}</TableCell>
                          <TableCell className="font-mono text-xs">
                            {claim.institutional && line.revenueCode ? `${line.revenueCode} ` : ""}
                            {line.procedureCode}
                            {line.modifiers.length > 0 && `-${line.modifiers.join("-")}`}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{formatCents(line.chargeCents)}</TableCell>
                          <TableCell className="text-right tabular-nums">{line.allowedCents === null ? "" : formatCents(line.allowedCents)}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatCents(line.paidCents)}</TableCell>
                          <TableCell className="text-xs">
                            <ul className="grid gap-0.5">
                              {adjustments.map((a) => (
                                <li key={a.id} className={cn(a.category === "DENIAL" && "font-medium text-red-700 dark:text-red-300", a.category === "PATIENT" && "text-sky-700 dark:text-sky-300")}>
                                  <span className="font-mono">
                                    {a.groupCode}-{a.reasonCode}
                                  </span>{" "}
                                  {formatCents(a.amountCents)} <span className="opacity-80">{CARC_LABELS[a.reasonCode] ?? ""}</span>
                                </li>
                              ))}
                              {line.remarkCodes.map((code) => (
                                <li key={code} className="text-muted-foreground">
                                  <span className="font-mono">{code}</span> {RARC_LABELS[code] ?? ""}
                                </li>
                              ))}
                            </ul>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              {followUp.remittances.length > 0 ? "The payer reversed its last decision; a new one is pending." : "No payer decision yet."}
            </p>
          )}

          {followUp.entries.length > 0 && (
            <div className="grid gap-2">
              <h3 className="text-sm font-medium">Ledger for this claim</h3>
              <div className="min-w-0 overflow-hidden rounded-lg border bg-card shadow-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Posted</TableHead>
                      <TableHead>Entry</TableHead>
                      <TableHead>Owed by</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead className="text-right">Payer owes</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {followUp.entries.map((entry, index) => {
                      return (
                        <TableRow key={entry.id} className={cn(followUp.reversed.has(entry.id) && "text-muted-foreground line-through")}>
                          <TableCell className="text-xs">
                            {formatDateTime(entry.postedAt)}
                            <span className="block text-muted-foreground">{entry.postedBy.name}</span>
                          </TableCell>
                          <TableCell>{entry.description}</TableCell>
                          <TableCell className="text-xs">{entry.bucket === "INSURANCE" ? "Payer" : "Patient"}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatCents(entry.amountCents)}</TableCell>
                          <TableCell className="text-right tabular-nums">{entry.bucket === "INSURANCE" ? formatCents(payerOwes[index]) : ""}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}

          {followUp.remittances.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Remittances:{" "}
              {followUp.remittances.map((r, index) => (
                <span key={r.id}>
                  {index > 0 && " · "}
                  <Link href={`/payments/${r.remittance.id}`} prefetch={false} className="font-mono underline">
                    {r.remittance.traceNumber}
                  </Link>{" "}
                  {formatDateOnly(r.remittance.paymentDate)} {r.statusCode === "22" ? "reversal" : formatCents(r.paidCents)}
                </span>
              ))}
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Follow-up</CardTitle>
          <CardDescription>Every step on this claim, newest last. Notes can&apos;t be edited or deleted.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5">
          {openDenial && followUp.deniedReasons.length > 0 && (
            <div className="grid gap-3 rounded-lg border border-red-200 bg-red-50/60 p-3 text-sm dark:border-red-900 dark:bg-red-950/30">
              <ul className="grid gap-1">
                {followUp.deniedReasons.map((code) => (
                  <li key={code}>
                    <span className="font-mono font-medium">CARC {code}</span> {CARC_LABELS[code] ?? ""}:{" "}
                    <span className="text-muted-foreground">{nextStepFor(code)}</span>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2">
                {permissions.correct && <CorrectClaimButton claimId={claim.id} />}
                {permissions.appeal && <AppealButton claimId={claim.id} claimNumber={claim.claimNumber} />}
                {permissions.writeOff && (
                  <WriteOffButton claimId={claim.id} openCents={followUp.insuranceCents - followUp.pendingWriteOffCents} limitCents={permissions.writeOffLimitCents} />
                )}
              </div>
            </div>
          )}
          {!openDenial && permissions.correct && (
            <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
              Found a mistake after payment? Send a corrected claim: the payer reverses this one and decides again.
              <CorrectClaimButton claimId={claim.id} />
            </div>
          )}

          {followUp.notes.length > 0 ? (
            <ol className="grid gap-2">
              {followUp.notes.map((note) => (
                <li key={note.id} className="grid gap-0.5 border-l-2 pl-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <Badge variant="outline" className={cn("font-normal", NOTE_KIND_STYLES[note.kind])}>
                      {NOTE_KIND_LABELS[note.kind]}
                    </Badge>
                    {formatDateTime(note.createdAt)} · {note.author.name}
                  </div>
                  <p className="whitespace-pre-wrap">{note.text}</p>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted-foreground">No follow-up yet.</p>
          )}

          {followUp.writeOffs.length > 0 && (
            <div className="grid gap-1 text-sm">
              <h3 className="font-medium">Write-offs</h3>
              <ul className="grid gap-1">
                {followUp.writeOffs.map((w) => (
                  <li key={w.id}>
                    {formatCents(w.amountCents)} · {WRITE_OFF_REASONS[w.reasonCode as WriteOffReason] ?? w.reasonCode} ·{" "}
                    <span className={cn(w.status === "PENDING" && "font-medium text-amber-700 dark:text-amber-300", w.status === "REJECTED" && "text-destructive")}>
                      {w.status === "PENDING" ? "waiting for a manager" : w.status === "APPROVED" ? (w.decidedBy ? `approved by ${w.decidedBy.name}` : "within limit") : `rejected by ${w.decidedBy?.name}`}
                    </span>
                    <span className="text-muted-foreground"> · requested by {w.requestedBy.name}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {permissions.note && <AddNoteForm claimId={claim.id} />}
        </CardContent>
      </Card>
    </>
  );
}

function Money({ label, cents, strong }: { label: string; cents: number; strong?: boolean }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn("font-medium tabular-nums", strong && "text-red-700 dark:text-red-300")}>{formatCents(cents)}</dd>
    </div>
  );
}
