import { CalendarPlus, Pencil } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PatientBanner } from "@/components/patient-banner";
import { EncounterStatusBadge } from "@/components/status-badges";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ENCOUNTER_TYPE_LABELS, SEX_LABELS } from "@/lib/codes";
import { getPatientBilling } from "@/lib/data/patient-billing";
import { getPatientChart } from "@/lib/data/patients";
import { hospitalToday, toDateInput } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { noticeLabel, PAYMENT_METHOD_LABELS } from "@/lib/patient-billing/rules";
import { formatDateOnly, formatDateTime } from "@/lib/format";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/session";
import { recordId } from "@/lib/validation/fields";
import { CreateStatementButton, PostPaymentButton } from "../../statements/statement-controls";
import { CoverageList } from "./coverage-list";

// The title is generic on purpose: browser tabs and history must not show patient names.
export const metadata: Metadata = { title: "Patient chart" };

export default async function PatientChartPage({ params }: PageProps<"/patients/[id]">) {
  const user = await requirePermission({ patient: ["read"] });
  const id = recordId("").safeParse((await params).id);
  if (!id.success) notFound();
  const chart = await getPatientChart(user, id.data);
  if (!chart) notFound();
  const { patient, coverages, encounters } = chart;
  const billing = can(user.role, { payment: ["read"] }) ? await getPatientBilling(user, patient.id) : null;
  const canPost = can(user.role, { payment: ["post"] });

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Patient chart</h1>
          <p className="text-sm text-muted-foreground">Registration and insurance. Opening this page is recorded in the audit log.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {can(user.role, { patient: ["update"] }) && (
            <Button asChild variant="outline">
              <Link href={`/patients/${patient.id}/edit`} prefetch={false}>
                <Pencil aria-hidden />
                Edit patient
              </Link>
            </Button>
          )}
          {can(user.role, { encounter: ["create"] }) && (
            <Button asChild>
              <Link href={`/patients/${patient.id}/encounters/new`} prefetch={false}>
                <CalendarPlus aria-hidden />
                New encounter
              </Link>
            </Button>
          )}
        </div>
      </div>

      <PatientBanner patient={patient} />

      <Card>
        <CardHeader>
          <CardTitle>Demographics</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <Detail label="Date of birth">{formatDateOnly(patient.dateOfBirth)}</Detail>
            <Detail label="Sex">{SEX_LABELS[patient.sex]}</Detail>
            {/* Only the last 4 digits are stored, and they're still masked on screen. */}
            <Detail label="SSN">{patient.ssnLast4 ? `•••-••-${patient.ssnLast4}` : "Not on file"}</Detail>
            <Detail label="Phone">{patient.phone}</Detail>
            <Detail label="Email">{patient.email ?? "Not on file"}</Detail>
            <Detail label="Address">
              {patient.addressLine1}
              {patient.addressLine2 && `, ${patient.addressLine2}`}
              <br />
              {patient.city}, {patient.state} {patient.zip}
            </Detail>
          </dl>
        </CardContent>
      </Card>

      {coverages && (
        <Card>
          <CardHeader>
            <CardTitle>Insurance coverage</CardTitle>
            <CardDescription>Billed in priority order: primary, then secondary, then the patient.</CardDescription>
            {can(user.role, { coverage: ["create"] }) && (
              <CardAction>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/patients/${patient.id}/coverage/new`} prefetch={false}>
                    Add coverage
                  </Link>
                </Button>
              </CardAction>
            )}
          </CardHeader>
          <CardContent>
            <CoverageList
              patientId={patient.id}
              coverages={coverages}
              canUpdate={can(user.role, { coverage: ["update"] })}
              canVerify={can(user.role, { coverage: ["verify"] })}
            />
          </CardContent>
        </Card>
      )}

      {encounters && (
        <Card>
          <CardHeader>
            <CardTitle>Encounters</CardTitle>
            <CardDescription>ED and outpatient visits, newest first.</CardDescription>
          </CardHeader>
          <CardContent>
            {encounters.length === 0 ? (
              <p className="text-sm text-muted-foreground">No visits yet.</p>
            ) : (
              <div className="min-w-0 overflow-hidden rounded-lg border bg-card shadow-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Account</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Department</TableHead>
                      <TableHead>Arrived</TableHead>
                      <TableHead>Reason for visit</TableHead>
                      <TableHead>Attending</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {encounters.map((encounter) => (
                      <TableRow key={encounter.id}>
                        <TableCell className="font-mono text-xs">
                          <Link href={`/encounters/${encounter.id}`} prefetch={false} className="hover:underline">
                            {encounter.accountNumber}
                          </Link>
                        </TableCell>
                        <TableCell>{ENCOUNTER_TYPE_LABELS[encounter.type]}</TableCell>
                        <TableCell>{encounter.department.name}</TableCell>
                        <TableCell>{formatDateTime(encounter.arrivedAt)}</TableCell>
                        <TableCell>{encounter.chiefComplaint}</TableCell>
                        <TableCell>
                          {encounter.attendingProvider.lastName}, {encounter.attendingProvider.credential}
                        </TableCell>
                        <TableCell>
                          <EncounterStatusBadge status={encounter.status} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {billing && (billing.patientCents > 0 || billing.statements.length > 0 || billing.receipts.length > 0) && (
        <Card>
          <CardHeader>
            <CardTitle>Patient balance</CardTitle>
            <CardDescription>
              What the patient owes after insurance: {formatCents(billing.patientCents)}
              {billing.insuranceCents > 0 && ` · ${formatCents(billing.insuranceCents)} still with insurance`}
            </CardDescription>
            {canPost && (
              <CardAction className="flex flex-wrap gap-2">
                <CreateStatementButton patientId={patient.id} size="sm" />
                <PostPaymentButton patientId={patient.id} owedCents={billing.patientCents} today={toDateInput(hospitalToday())} size="sm" />
              </CardAction>
            )}
          </CardHeader>
          <CardContent className="grid gap-4 text-sm lg:grid-cols-3">
            <div className="grid content-start gap-1">
              <h3 className="font-medium">Open visits</h3>
              {billing.visits.length === 0 && <p className="text-muted-foreground">Nothing owed.</p>}
              {billing.visits.map((v) => (
                <p key={v.encounterId} className="flex justify-between gap-2">
                  <Link href={`/encounters/${v.encounterId}`} prefetch={false} className="font-mono text-xs underline">
                    {v.encounter.accountNumber}
                  </Link>
                  <span className="text-muted-foreground">{formatDateOnly(hospitalToday(v.encounter.arrivedAt))}</span>
                  <span className="tabular-nums">{formatCents(v.balanceCents)}</span>
                </p>
              ))}
            </div>
            <div className="grid content-start gap-1">
              <h3 className="font-medium">Statements</h3>
              {billing.statements.length === 0 && <p className="text-muted-foreground">None sent.</p>}
              {billing.statements.map((s) => (
                <p key={s.id} className="flex justify-between gap-2">
                  <a href={`/statements/${s.id}/pdf`} target="_blank" rel="noopener" className="font-mono text-xs underline">
                    {s.statementNumber}
                  </a>
                  <span className="text-muted-foreground">
                    {noticeLabel(s.noticeNumber)} · {formatDateOnly(s.statementDate)}
                  </span>
                  <span className="tabular-nums">{formatCents(s.balanceCents)}</span>
                </p>
              ))}
            </div>
            <div className="grid content-start gap-1">
              <h3 className="font-medium">Payments</h3>
              {billing.receipts.length === 0 && <p className="text-muted-foreground">None yet.</p>}
              {billing.receipts.map((r) => (
                <p key={r.id} className="flex justify-between gap-2">
                  <span className="font-mono text-xs">{r.receiptNumber}</span>
                  <span className="text-muted-foreground">
                    {PAYMENT_METHOD_LABELS[r.method]}
                    {r.reference ? ` ${r.reference}` : ""} · {formatDateOnly(r.receivedOn)}
                  </span>
                  <span className="tabular-nums">{formatCents(r.amountCents)}</span>
                </p>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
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
