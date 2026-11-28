import { CircleCheck, CircleX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PatientBanner } from "@/components/patient-banner";
import { EncounterStatusBadge } from "@/components/status-badges";
import { Badge } from "@/components/ui/badge";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DISCHARGE_STATUS, ENCOUNTER_TYPE_LABELS } from "@/lib/codes";
import {
  allPassed,
  canCaptureCharges,
  canEditDiagnoses,
  codingChecklist,
  MAX_PROFESSIONAL_DIAGNOSES,
  summarizeByRevenueCode,
} from "@/lib/coding";
import { getCodingWorkspace, listChargeableItems } from "@/lib/data/coding";
import { listActiveProviders } from "@/lib/data/reference";
import { toDateInput } from "@/lib/dates";
import { formatDateOnly, formatDateTime } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/session";
import { cn } from "@/lib/utils";
import { recordId } from "@/lib/validation/fields";
import { AddChargeForm, CompleteCodingButton, DiagnosisEditor, ReopenCodingButton, ReverseChargeButton } from "./coding-controls";

export const metadata: Metadata = { title: "Coding" };

export default async function CodingWorkspacePage({ params }: PageProps<"/coding/[id]">) {
  const user = await requirePermission({ coding: ["read"] });
  const id = recordId("").safeParse((await params).id);
  if (!id.success) notFound();
  const ws = await getCodingWorkspace(user, id.data);
  if (!ws) notFound();

  const canCode = can(user.role, { coding: ["update"] });
  const canPostCharges = can(user.role, { charge: ["create"] }) && canCaptureCharges(ws.status);
  const diagnosesEditable = canCode && canEditDiagnoses(ws.status);
  const [items, providers] = canPostCharges ? await Promise.all([listChargeableItems(), listActiveProviders()]) : [[], []];

  const checks = codingChecklist({
    diagnosisCodes: ws.diagnoses.map((d) => d.diagnosisCode.code),
    charges: ws.charges,
    serviceWindow: ws.serviceWindow,
  });
  const byRevenueCode = summarizeByRevenueCode(ws.charges);
  const totalCents = ws.charges.reduce((sum, line) => sum + line.totalCents, 0);
  const facilityCents = byRevenueCode.reduce((sum, row) => sum + row.totalCents, 0);
  const provider = ws.attendingProvider;

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="grid gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">
              Coding · <span className="font-mono">{ws.accountNumber}</span>
            </h1>
            <EncounterStatusBadge status={ws.status} />
          </div>
          <p className="text-sm text-muted-foreground">
            {ENCOUNTER_TYPE_LABELS[ws.type]} · {ws.department.name} · {provider.firstName} {provider.lastName}, {provider.credential} ·{" "}
            <Link href={`/encounters/${ws.id}`} prefetch={false} className="underline">
              Encounter details
            </Link>
          </p>
        </div>
        {canCode && ws.status === "DISCHARGED" && <CompleteCodingButton encounterId={ws.id} ready={allPassed(checks)} />}
        {canCode && ws.status === "CODED" && <ReopenCodingButton encounterId={ws.id} />}
      </div>

      <PatientBanner patient={ws.patient} link />

      {ws.status === "CODED" && (
        <p className="rounded-lg border border-violet-200 bg-violet-50 p-3 text-sm text-violet-900 dark:border-violet-900 dark:bg-violet-950 dark:text-violet-100">
          Coded {ws.codedAt ? formatDateTime(ws.codedAt) : ""} by {ws.codedBy?.name ?? "unknown"}. It&apos;s ready for billing; reopen it to make changes.
        </p>
      )}
      {ws.status === "ARRIVED" && (
        <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
          The patient is still in the department. Charges can be posted now; diagnoses are coded after discharge.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <Card>
          <CardHeader>
            <CardTitle>Diagnoses (ICD-10-CM)</CardTitle>
            <CardDescription>
              The first code is the principal diagnosis. Codes 1–{MAX_PROFESSIONAL_DIAGNOSES} also go on the professional claim.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DiagnosisEditor
              key={ws.diagnoses.map((d) => d.diagnosisCode.code).join(",")}
              encounterId={ws.id}
              initial={ws.diagnoses.map((d) => d.diagnosisCode)}
              editable={diagnosesEditable}
            />
          </CardContent>
        </Card>

        <div className="grid content-start gap-4">
          <Card size="sm">
            <CardHeader>
              <CardTitle>Visit</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2 text-sm">
              <p>
                <span className="text-muted-foreground">Reason for visit:</span> {ws.chiefComplaint ?? "Not recorded"}
              </p>
              <p>
                <span className="text-muted-foreground">Arrived:</span> {formatDateTime(ws.arrivedAt)}
              </p>
              <p>
                <span className="text-muted-foreground">Discharged:</span> {ws.dischargedAt ? formatDateTime(ws.dischargedAt) : "Not yet"}
              </p>
              {ws.dischargeStatusCode && (
                <p>
                  <span className="text-muted-foreground">Disposition:</span>{" "}
                  {DISCHARGE_STATUS[ws.dischargeStatusCode as keyof typeof DISCHARGE_STATUS] ?? ws.dischargeStatusCode}
                </p>
              )}
            </CardContent>
          </Card>

          <Card size="sm">
            <CardHeader>
              <CardTitle>Ready for billing?</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="grid gap-2 text-sm">
                {checks.map((check) => (
                  <li key={check.label} className="flex gap-2">
                    {check.passed ? (
                      <CircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-label="Passed" />
                    ) : (
                      <CircleX className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="Not passed" />
                    )}
                    {check.label}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Charges</CardTitle>
          <CardDescription>
            Posted lines never change. A wrong line is cancelled by a reversal line, so the account keeps its full history.
          </CardDescription>
          <CardAction className="text-right">
            <p className="text-xs text-muted-foreground">Account total</p>
            <p className="text-lg font-semibold tabular-nums">{formatCents(totalCents)}</p>
          </CardAction>
        </CardHeader>
        <CardContent className="grid gap-4">
          {canPostCharges && (
            <AddChargeForm
              encounterId={ws.id}
              items={items}
              defaultServiceDate={toDateInput(ws.serviceWindow.from)}
              minDate={toDateInput(ws.serviceWindow.from)}
              maxDate={toDateInput(ws.serviceWindow.to)}
              providers={providers}
              attendingProviderId={ws.attendingProvider.id}
            />
          )}

          {ws.charges.length === 0 ? (
            <p className="text-sm text-muted-foreground">No charges posted yet.</p>
          ) : (
            <div className="min-w-0 overflow-hidden rounded-lg border bg-card shadow-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Service date</TableHead>
                    <TableHead>Charge</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Rev code</TableHead>
                    <TableHead>CPT/HCPCS</TableHead>
                    <TableHead>Modifiers</TableHead>
                    <TableHead className="text-right">Units</TableHead>
                    <TableHead className="text-right">Unit price</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead>Posted</TableHead>
                    {canPostCharges && <TableHead />}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ws.charges.map((line) => {
                    const isReversal = Boolean(line.reversesChargeId);
                    const reversed = Boolean(line.reversedBy);
                    return (
                      <TableRow key={line.id} className={cn(isReversal && "text-muted-foreground", reversed && "line-through decoration-muted-foreground")}>
                        <TableCell>{formatDateOnly(line.serviceDate)}</TableCell>
                        <TableCell>
                          <span className="font-mono text-xs">{line.chargeMasterItem.chargeCode}</span>{" "}
                          {line.chargeMasterItem.description}
                          {isReversal && (
                            <Badge variant="outline" className="ml-2 font-normal no-underline">
                              Reversal
                            </Badge>
                          )}
                          {reversed && (
                            <Badge variant="outline" className="ml-2 font-normal">
                              Reversed
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          {line.chargeType === "PROFESSIONAL" ? (
                            <>
                              Doctor
                              {line.renderingProvider && (
                                <span className="block text-muted-foreground">
                                  {line.renderingProvider.lastName}, {line.renderingProvider.credential}
                                </span>
                              )}
                            </>
                          ) : (
                            "Hospital"
                          )}
                        </TableCell>
                        <TableCell className="font-mono text-xs">{line.revenueCode ?? ""}</TableCell>
                        <TableCell className="font-mono text-xs">{line.procedureCode ?? ""}</TableCell>
                        <TableCell className="font-mono text-xs">{line.modifiers.join(" ")}</TableCell>
                        <TableCell className="text-right tabular-nums">{line.quantity}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatCents(line.unitPriceCents)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatCents(line.totalCents)}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {line.source === "INTERFACE" ? "Department system" : (line.postedBy?.name ?? "")}
                          <span className="block">{formatDateTime(line.postedAt)}</span>
                        </TableCell>
                        {canPostCharges && (
                          <TableCell>
                            {!isReversal && !reversed && (
                              <ReverseChargeButton
                                encounterId={ws.id}
                                chargeId={line.id}
                                label={`${line.chargeMasterItem.chargeCode}, ${line.quantity} × ${formatCents(line.unitPriceCents)}`}
                              />
                            )}
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}

          {byRevenueCode.length > 0 && (
            <div className="ml-auto w-full max-w-sm">
              <p className="mb-1 text-sm font-medium">Hospital lines by revenue code (UB-04 FL 42, 46, 47)</p>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Rev code</TableHead>
                    <TableHead className="text-right">Units</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {byRevenueCode.map((row) => (
                    <TableRow key={row.revenueCode}>
                      <TableCell className="font-mono text-xs">{row.revenueCode}</TableCell>
                      <TableCell className="text-right tabular-nums">{row.units}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCents(row.totalCents)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell>0001 Total</TableCell>
                    <TableCell />
                    <TableCell className="text-right tabular-nums">{formatCents(facilityCents)}</TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
