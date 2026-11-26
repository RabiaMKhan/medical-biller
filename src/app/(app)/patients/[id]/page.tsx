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
import { getPatientChart } from "@/lib/data/patients";
import { formatDateOnly, formatDateTime } from "@/lib/format";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/session";
import { recordId } from "@/lib/validation/fields";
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
              <div className="min-w-0 rounded-lg border">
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
