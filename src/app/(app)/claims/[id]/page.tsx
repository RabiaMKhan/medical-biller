import { CircleAlert, CircleCheck, Download, FileText, Info, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PatientBanner } from "@/components/patient-banner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ClaimStatusBadge } from "@/components/status-badges";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CLAIM_STATUS_LABELS, CLAIM_TYPE_LABELS, PAYER_TYPE_LABELS, PRIORITY_LABELS, RELATIONSHIP_LABELS } from "@/lib/codes";
import { describeDiagnoses, getClaimDetail } from "@/lib/data/claims";
import { getClaimFollowUp } from "@/lib/data/payments";
import { addDays } from "@/lib/dates";
import { formatDateOnly, formatDateTime } from "@/lib/format";
import { formatIcd10 } from "@/lib/identifiers";
import { formatCents } from "@/lib/money";
import { isOpenDenial, writeOffLimit } from "@/lib/payments/codes";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/session";
import { cn } from "@/lib/utils";
import { recordId } from "@/lib/validation/fields";
import { DiscardReplacementButton, LineCodesForm } from "../../denials/denial-controls";
import { PriorAuthForm, ReturnToCodingButton, ScrubButton, SubmitClaimButton } from "../claim-controls";
import { ClaimFollowUpSection } from "./follow-up";

export const metadata: Metadata = { title: "Claim" };

const POS_LABELS: Record<string, string> = { "23": "Emergency room, hospital", "22": "On-campus outpatient hospital" };

export default async function ClaimPage({ params }: PageProps<"/claims/[id]">) {
  const user = await requirePermission({ claim: ["read"] });
  const id = recordId("").safeParse((await params).id);
  if (!id.success) notFound();
  const claim = await getClaimDetail(user, id.data);
  if (!claim) notFound();
  const descriptions = await describeDiagnoses(claim.diagnosisCodes);

  const institutional = claim.type === "INSTITUTIONAL";
  const editable = claim.status === "DRAFT" || claim.status === "SCRUBBED";
  const canUpdate = can(user.role, { claim: ["update"] }) && editable;
  const canSubmit = can(user.role, { claim: ["submit"] }) && claim.status === "SCRUBBED";
  const allUnsubmitted = claim.encounter.claims.every((c) => c.status === "DRAFT" || c.status === "SCRUBBED");
  const errors = claim.edits.filter((e) => e.severity === "ERROR");
  const warnings = claim.edits.filter((e) => e.severity === "WARNING");
  const deadline = addDays(claim.statementFrom, claim.payer.timelyFilingDays);
  const provider = institutional ? claim.attendingProvider : claim.renderingProvider;
  const letters = "ABCDEFGHIJKL";
  const followUp = !editable && can(user.role, { payment: ["read"] }) ? await getClaimFollowUp(user, claim.id) : null;
  const editCodes = canUpdate && claim.replaces !== null;

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="grid gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">
              Claim <span className="font-mono">{claim.claimNumber}</span>
            </h1>
            <Badge variant="secondary">{CLAIM_TYPE_LABELS[claim.type]}</Badge>
            <ClaimStatusBadge status={claim.status} />
          </div>
          <p className="text-sm text-muted-foreground">
            {institutional ? "Hospital (facility) claim" : "Doctor (professional) claim"} for account{" "}
            <Link href={`/encounters/${claim.encounter.id}`} prefetch={false} className="font-mono underline">
              {claim.encounter.accountNumber}
            </Link>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canUpdate && <ScrubButton claimId={claim.id} />}
          <Button asChild variant="outline">
            <a href={`/claims/${claim.id}/pdf`} target="_blank" rel="noopener">
              <FileText aria-hidden />
              {institutional ? "UB-04 PDF" : "CMS-1500 PDF"}
            </a>
          </Button>
          {claim.submission && (
            <Button asChild variant="outline">
              <a href={`/claims/submissions/${claim.submission.id}`}>
                <Download aria-hidden />
                837 file
              </a>
            </Button>
          )}
          {canSubmit && <SubmitClaimButton claimId={claim.id} claimNumber={claim.claimNumber} />}
        </div>
      </div>

      <PatientBanner patient={claim.encounter.patient} link />

      {claim.replaces && (
        <Alert>
          <Info aria-hidden />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>
              Replacement claim (frequency 7) for{" "}
              <Link href={`/claims/${claim.replaces.id}`} prefetch={false} className="font-mono underline">
                {claim.replaces.claimNumber}
              </Link>
              , payer claim number <span className="font-mono">{claim.replaces.payerClaimControlNumber}</span>.
              {editable && " Fix what the payer denied (a code or modifier on the lines below), scrub, then submit. Submitting closes the original."}
            </span>
            {editable && canUpdate && <DiscardReplacementButton claimId={claim.id} />}
          </AlertDescription>
        </Alert>
      )}
      {claim.replacedBy && (
        <Alert>
          <Info aria-hidden />
          <AlertDescription>
            Replaced by{" "}
            <Link href={`/claims/${claim.replacedBy.id}`} prefetch={false} className="font-mono underline">
              {claim.replacedBy.claimNumber}
            </Link>{" "}
            ({CLAIM_STATUS_LABELS[claim.replacedBy.status]}).
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Scrubber</CardTitle>
          <CardDescription>
            {claim.scrubbedAt ? `Last run ${formatDateTime(claim.scrubbedAt)}. ` : "Not run yet. "}
            Errors block submission; warnings don&apos;t.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          {claim.edits.length === 0 ? (
            <p className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-300">
              <CircleCheck className="size-4" aria-hidden />
              No problems found. This is a clean claim.
            </p>
          ) : (
            <ul className="grid gap-2">
              {[...errors, ...warnings].map((edit) => (
                <li
                  key={edit.id}
                  className={cn(
                    "flex items-start gap-2 rounded-md border px-3 py-2 text-sm",
                    edit.severity === "ERROR"
                      ? "border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-100"
                      : "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100",
                  )}
                >
                  {edit.severity === "ERROR" ? (
                    <CircleAlert className="mt-0.5 size-4 shrink-0" aria-label="Error" />
                  ) : (
                    <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-label="Warning" />
                  )}
                  <span className="flex-1">
                    {edit.lineNumber ? `Line ${edit.lineNumber}: ` : ""}
                    {edit.message}
                  </span>
                  <span className="font-mono text-xs opacity-70">{edit.rule}</span>
                </li>
              ))}
            </ul>
          )}
          {canUpdate && (claim.payer.requiresPriorAuth || claim.priorAuthNumber) && (
            <PriorAuthForm claimId={claim.id} current={claim.priorAuthNumber} />
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Payer and coverage</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <Detail label="Payer">
                {claim.payer.name}
                <span className="block text-xs font-normal text-muted-foreground">
                  {PAYER_TYPE_LABELS[claim.payer.type]} · payer ID {claim.payer.ediPayerId}
                </span>
              </Detail>
              <Detail label="Billing order">{PRIORITY_LABELS[claim.coverage.priority]}</Detail>
              <Detail label="Member ID">
                <span className="font-mono">{claim.coverage.memberId}</span>
              </Detail>
              <Detail label="Group / plan">
                {[claim.coverage.groupNumber, claim.coverage.planName].filter(Boolean).join(" · ") || "None"}
              </Detail>
              <Detail label="Patient is the subscriber's">{RELATIONSHIP_LABELS[claim.coverage.subscriberRelationship]}</Detail>
              <Detail label="Timely filing">
                {claim.payer.timelyFilingDays} days · file by {formatDateOnly(deadline)}
              </Detail>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Claim</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <Detail label="Statement period">
                {formatDateOnly(claim.statementFrom)} to {formatDateOnly(claim.statementTo)}
              </Detail>
              {institutional ? (
                <Detail label="Bill type (FL 4)">{claim.billTypeCode} · hospital outpatient</Detail>
              ) : (
                <Detail label="Place of service">
                  {claim.placeOfServiceCode} · {POS_LABELS[claim.placeOfServiceCode ?? ""] ?? ""}
                </Detail>
              )}
              <Detail label={institutional ? "Attending provider" : "Rendering provider"}>
                {provider ? `${provider.firstName} ${provider.lastName}, ${provider.credential}` : "None"}
                {provider && <span className="block font-mono text-xs font-normal text-muted-foreground">NPI {provider.npi}</span>}
              </Detail>
              <Detail label="Frequency">
                {claim.frequencyCode === "1" ? "1 · original claim" : claim.frequencyCode === "7" ? "7 · replacement of prior claim" : claim.frequencyCode}
              </Detail>
              {claim.payerClaimControlNumber && (
                <Detail label="Payer claim number (ICN)">
                  <span className="font-mono">{claim.payerClaimControlNumber}</span>
                </Detail>
              )}
              <Detail label="Built">
                {formatDateTime(claim.createdAt)}
                <span className="block text-xs font-normal text-muted-foreground">by {claim.createdBy.name}</span>
              </Detail>
              {claim.submittedAt && (
                <Detail label="Submitted">
                  {formatDateTime(claim.submittedAt)}
                  <span className="block text-xs font-normal text-muted-foreground">
                    by {claim.submittedBy?.name} · ISA {String(claim.submission?.interchangeControlNumber ?? "").padStart(9, "0")}
                  </span>
                </Detail>
              )}
            </dl>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Diagnoses</CardTitle>
          <CardDescription>
            {institutional ? "FL 67 principal, 67A–Q others." : "Item 21 A–L. Each line points at up to 4 of them."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ol className="grid gap-1 text-sm">
            {claim.diagnosisCodes.map((code, index) => (
              <li key={code} className="flex gap-3">
                <span className="w-6 text-muted-foreground">{institutional ? index + 1 : letters[index]}</span>
                <span className="w-20 font-mono font-medium">{formatIcd10(code)}</span>
                <span>{descriptions.get(code) ?? ""}</span>
                {index === 0 && <Badge className="ml-1">Principal</Badge>}
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Service lines</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="min-w-0 overflow-hidden rounded-lg border bg-card shadow-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>#</TableHead>
                  <TableHead>Service date</TableHead>
                  {institutional && <TableHead>Rev code</TableHead>}
                  <TableHead>CPT/HCPCS</TableHead>
                  <TableHead>Modifiers</TableHead>
                  <TableHead>Description</TableHead>
                  {!institutional && <TableHead>Dx pointer</TableHead>}
                  <TableHead className="text-right">Units</TableHead>
                  <TableHead className="text-right">Charges</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {claim.lines.map((line) => (
                  <TableRow key={line.id}>
                    <TableCell className="tabular-nums">{line.lineNumber}</TableCell>
                    <TableCell>{formatDateOnly(line.serviceDate)}</TableCell>
                    {institutional && <TableCell className="font-mono text-xs">{line.revenueCode}</TableCell>}
                    {editCodes ? (
                      <TableCell colSpan={2}>
                        <LineCodesForm claimId={claim.id} lineNumber={line.lineNumber} code={line.procedureCode} modifiers={line.modifiers} />
                      </TableCell>
                    ) : (
                      <>
                        <TableCell className="font-mono text-xs">{line.procedureCode ?? ""}</TableCell>
                        <TableCell className="font-mono text-xs">{line.modifiers.join(" ")}</TableCell>
                      </>
                    )}
                    <TableCell>{line.charge?.chargeMasterItem.description ?? ""}</TableCell>
                    {!institutional && (
                      <TableCell className="font-mono text-xs">{line.diagnosisPointers.map((p) => letters[p - 1]).join("")}</TableCell>
                    )}
                    <TableCell className="text-right tabular-nums">{line.units}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCents(line.chargeCents)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={7}>{institutional ? "0001 Total" : "28 Total charge"}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCents(claim.totalChargeCents)}</TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </div>
        </CardContent>
      </Card>

      {followUp && (
        <ClaimFollowUpSection
          claim={{ id: claim.id, claimNumber: claim.claimNumber, status: claim.status, totalChargeCents: claim.totalChargeCents, institutional, replaced: claim.replacedBy !== null }}
          followUp={followUp}
          permissions={{
            correct: can(user.role, { claim: ["create"] }) && ["PAID", "PARTIALLY_PAID", "DENIED"].includes(claim.status) && !claim.replacedBy && Boolean(claim.payerClaimControlNumber),
            appeal: can(user.role, { denial: ["work"] }) && isOpenDenial(claim.status) && !claim.replacedBy,
            writeOff: can(user.role, { adjustment: ["create"] }) && isOpenDenial(claim.status) && followUp.insuranceCents - followUp.pendingWriteOffCents > 0 && !claim.replacedBy,
            note: can(user.role, { denial: ["work"] }),
            writeOffLimitCents: writeOffLimit(user.role),
          }}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <p className="text-muted-foreground">
          Other claims for this visit:{" "}
          {claim.encounter.claims
            .filter((c) => c.id !== claim.id)
            .map((c, index) => (
              <span key={c.id}>
                {index > 0 && ", "}
                <Link href={`/claims/${c.id}`} prefetch={false} className="font-mono underline">
                  {c.claimNumber}
                </Link>{" "}
                ({CLAIM_TYPE_LABELS[c.type]})
              </span>
            ))}
          {claim.encounter.claims.length === 1 && "none"}
        </p>
        {can(user.role, { claim: ["update"] }) && claim.encounter.status === "BILLED" && allUnsubmitted && (
          <ReturnToCodingButton encounterId={claim.encounter.id} />
        )}
      </div>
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
