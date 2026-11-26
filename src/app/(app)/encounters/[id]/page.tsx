import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PatientBanner } from "@/components/patient-banner";
import { EncounterStatusBadge } from "@/components/status-badges";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ADMISSION_TYPES,
  CANCEL_REASONS,
  DISCHARGE_STATUS,
  ENCOUNTER_TYPE_LABELS,
  POINT_OF_ORIGIN,
  PRIORITY_LABELS,
} from "@/lib/codes";
import { getEncounter } from "@/lib/data/encounters";
import { toHospitalDateTimeInput } from "@/lib/dates";
import { formatDateOnly, formatDateTime, formatDuration } from "@/lib/format";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/session";
import { recordId } from "@/lib/validation/fields";
import { CancelEncounterButton, DischargeButton } from "./encounter-buttons";

export const metadata: Metadata = { title: "Encounter" };

const label = <T extends Record<string, string>>(table: T, code: string | null) =>
  code ? `${code}: ${table[code as keyof T] ?? "Unknown code"}` : "Not yet";

export default async function EncounterPage({ params }: PageProps<"/encounters/[id]">) {
  const user = await requirePermission({ encounter: ["read"] });
  const id = recordId("").safeParse((await params).id);
  if (!id.success) notFound();
  const result = await getEncounter(user, id.data);
  if (!result) notFound();
  const { encounter, coverages, serviceDate } = result;
  const provider = encounter.attendingProvider;
  const canUpdate = can(user.role, { encounter: ["update"] }) && encounter.status === "ARRIVED";

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="grid gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">
              Account <span className="font-mono">{encounter.accountNumber}</span>
            </h1>
            <EncounterStatusBadge status={encounter.status} />
          </div>
          <p className="text-sm text-muted-foreground">
            {ENCOUNTER_TYPE_LABELS[encounter.type]} visit · {encounter.department.name} · {encounter.facility.name}
          </p>
        </div>
        {canUpdate && (
          <div className="flex gap-2">
            <CancelEncounterButton encounterId={encounter.id} />
            <DischargeButton
              encounterId={encounter.id}
              type={encounter.type}
              defaultDischargedAt={toHospitalDateTimeInput(new Date())}
              minDischargedAt={toHospitalDateTimeInput(encounter.arrivedAt)}
            />
          </div>
        )}
      </div>

      <PatientBanner patient={encounter.patient} link />

      {encounter.status === "CANCELLED" && (
        <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
          Cancelled {encounter.cancelledAt ? formatDateTime(encounter.cancelledAt) : ""}:{" "}
          {CANCEL_REASONS[encounter.cancelReason as keyof typeof CANCEL_REASONS] ?? encounter.cancelReason}. It will
          never be billed.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Visit</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <Detail label="Arrived">{formatDateTime(encounter.arrivedAt)}</Detail>
              <Detail label="Discharged">
                {encounter.dischargedAt
                  ? formatDateTime(encounter.dischargedAt)
                  : encounter.status === "CANCELLED"
                    ? "Not applicable"
                    : "Still in department"}
              </Detail>
              <Detail label={encounter.dischargedAt ? "Length of stay" : "Time in department"}>
                {encounter.status === "CANCELLED" ? "None" : formatDuration(encounter.arrivedAt, encounter.dischargedAt ?? new Date())}
              </Detail>
              <Detail label="Reason for visit">{encounter.chiefComplaint ?? "Not recorded"}</Detail>
              <Detail label="Attending provider">
                {provider.firstName} {provider.lastName}, {provider.credential}
                <span className="block text-xs text-muted-foreground">
                  {provider.specialty} · NPI <span className="font-mono">{provider.npi}</span>
                </span>
              </Detail>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>UB-04 codes</CardTitle>
            <CardDescription>Form locators for the facility claim (837I).</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-3 text-sm">
              <Detail label="FL 14 Type of visit">{label(ADMISSION_TYPES, encounter.admissionTypeCode)}</Detail>
              <Detail label="FL 15 Point of origin">{label(POINT_OF_ORIGIN, encounter.pointOfOriginCode)}</Detail>
              <Detail label="FL 17 Discharge status">{label(DISCHARGE_STATUS, encounter.dischargeStatusCode)}</Detail>
            </dl>
          </CardContent>
        </Card>
      </div>

      {coverages && (
        <Card>
          <CardHeader>
            <CardTitle>Coverage on the date of service</CardTitle>
            <CardDescription>
              Insurance in force on {formatDateOnly(serviceDate)}. Claims for this visit go to these payers in this order.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {coverages.length === 0 ? (
              <p className="text-sm text-muted-foreground">No coverage on this date. The visit is self-pay.</p>
            ) : (
              <ul className="grid gap-2 text-sm">
                {coverages.map((coverage) => (
                  <li key={coverage.id} className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">{PRIORITY_LABELS[coverage.priority]}</Badge>
                    <span className="font-medium">{coverage.payer.name}</span>
                    <span className="font-mono text-muted-foreground">{coverage.memberId}</span>
                    {!coverage.active && <span className="text-xs text-muted-foreground">(ended since)</span>}
                  </li>
                ))}
              </ul>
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
