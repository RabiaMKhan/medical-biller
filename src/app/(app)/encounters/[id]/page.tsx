import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PatientBanner } from "@/components/patient-banner";
import { ClaimStatusBadge, EncounterStatusBadge } from "@/components/status-badges";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ADMISSION_TYPES,
  CANCEL_REASONS,
  CLAIM_TYPE_LABELS,
  DISCHARGE_STATUS,
  ENCOUNTER_TYPE_LABELS,
  POINT_OF_ORIGIN,
  PRIORITY_LABELS,
} from "@/lib/codes";
import { getEncounterClaims } from "@/lib/data/claims";
import { getChargeSummary } from "@/lib/data/coding";
import { getEncounterAccount } from "@/lib/data/payments";
import { getEncounter } from "@/lib/data/encounters";
import { toHospitalDateTimeInput } from "@/lib/dates";
import { formatDateOnly, formatDateTime, formatDuration } from "@/lib/format";
import { formatIcd10 } from "@/lib/identifiers";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatCents } from "@/lib/money";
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
  // Charges and codes are clinical and financial detail: only roles that may read them load them.
  const chargeSummary = can(user.role, { charge: ["read"] }) ? await getChargeSummary(user, encounter.id) : null;
  const claims = can(user.role, { claim: ["read"] }) ? await getEncounterClaims(user, encounter.id) : null;
  const account = can(user.role, { payment: ["read"] }) ? await getEncounterAccount(user, encounter.id) : null;
  const balanceAfter = (account?.entries ?? []).reduce<number[]>((totals, entry) => [...totals, (totals.at(-1) ?? 0) + entry.amountCents], []);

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

      {chargeSummary && (
        <Card>
          <CardHeader>
            <CardTitle>Charges and coding</CardTitle>
            <CardDescription>What the hospital will bill for this visit.</CardDescription>
            {can(user.role, { coding: ["read"] }) && (
              <CardAction>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/coding/${encounter.id}`} prefetch={false}>
                    Open coding workspace
                  </Link>
                </Button>
              </CardAction>
            )}
          </CardHeader>
          <CardContent>
            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              <Detail label="Total charges">
                {formatCents(chargeSummary.totalCents)}{" "}
                <span className="font-normal text-muted-foreground">({chargeSummary.lines} lines)</span>
              </Detail>
              {can(user.role, { coding: ["read"] }) && (
                <>
                  <Detail label="Principal diagnosis">
                    {chargeSummary.principal
                      ? `${formatIcd10(chargeSummary.principal.code)} ${chargeSummary.principal.description}`
                      : "Not coded yet"}
                  </Detail>
                  <Detail label="Diagnoses">{chargeSummary.diagnosisCount}</Detail>
                </>
              )}
            </dl>
          </CardContent>
        </Card>
      )}

      {claims && claims.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Claims</CardTitle>
            <CardDescription>The hospital claim and one claim per doctor.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-2 text-sm">
              {claims.map((claim) => (
                <li key={claim.id} className="flex flex-wrap items-center gap-2">
                  <Link href={`/claims/${claim.id}`} prefetch={false} className="font-mono underline">
                    {claim.claimNumber}
                  </Link>
                  <span>{CLAIM_TYPE_LABELS[claim.type]}</span>
                  {claim.renderingProvider && (
                    <span className="text-muted-foreground">
                      {claim.renderingProvider.lastName}, {claim.renderingProvider.credential}
                    </span>
                  )}
                  <span className="text-muted-foreground">{claim.payer.name}</span>
                  <span className="tabular-nums">{formatCents(claim.totalChargeCents)}</span>
                  <ClaimStatusBadge status={claim.status} />
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {account && account.entries.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Account ledger</CardTitle>
            <CardDescription>
              Append-only: mistakes are fixed with reversal rows. Balances are sums of these rows, never stored.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-muted-foreground">Insurance balance</dt>
                <dd className="font-medium tabular-nums">{formatCents(account.insuranceCents)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Patient balance</dt>
                <dd className="font-medium tabular-nums">{formatCents(account.patientCents)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Account balance</dt>
                <dd className="font-semibold tabular-nums">{formatCents(account.totalCents)}</dd>
              </div>
            </dl>
            <div className="min-w-0 overflow-hidden rounded-lg border bg-card shadow-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Posted</TableHead>
                    <TableHead>Claim</TableHead>
                    <TableHead>Entry</TableHead>
                    <TableHead>Owed by</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead className="text-right">Balance</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {account.entries.map((entry, index) => (
                    <TableRow key={entry.id}>
                      <TableCell className="text-xs">
                        {formatDateTime(entry.postedAt)}
                        <span className="block text-muted-foreground">{entry.postedBy.name}</span>
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {entry.claim && (
                          <Link href={`/claims/${entry.claim.id}`} prefetch={false} className="hover:underline">
                            {entry.claim.claimNumber}
                          </Link>
                        )}
                      </TableCell>
                      <TableCell>{entry.description}</TableCell>
                      <TableCell className="text-xs">{entry.bucket === "INSURANCE" ? "Payer" : "Patient"}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCents(entry.amountCents)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCents(balanceAfter[index])}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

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
