import Link from "next/link";
import { EligibilityBadge } from "@/components/status-badges";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PAYER_TYPE_LABELS, PRIORITY_LABELS, RELATIONSHIP_LABELS, SERVICE_TYPES } from "@/lib/codes";
import type { ChartCoverage } from "@/lib/data/patients";
import { hospitalToday, toDateInput } from "@/lib/dates";
import { formatDateOnly, formatDateTime } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { EligibilityCheckButton, EndCoverageButton } from "./coverage-buttons";

type Props = { patientId: string; coverages: ChartCoverage[]; canUpdate: boolean; canVerify: boolean };

export function CoverageList({ patientId, coverages, canUpdate, canVerify }: Props) {
  if (coverages.length === 0) {
    return <p className="text-sm text-muted-foreground">No insurance on file. The patient is self-pay.</p>;
  }
  const today = toDateInput(hospitalToday());
  const current = coverages.filter((c) => c.active);
  const ended = coverages.filter((c) => !c.active);

  return (
    <div className="grid gap-4">
      {current.length === 0 && (
        <p className="text-sm text-muted-foreground">No active coverage. The patient is self-pay until new coverage is added.</p>
      )}
      {current.map((coverage) => (
        <article key={coverage.id} className="grid gap-3 rounded-lg border p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge>{PRIORITY_LABELS[coverage.priority]}</Badge>
            <h3 className="font-semibold">{coverage.payer.name}</h3>
            <span className="text-sm text-muted-foreground">{PAYER_TYPE_LABELS[coverage.payer.type]}</span>
            <div className="ml-auto flex flex-wrap gap-2">
              {canVerify && (
                <EligibilityCheckButton patientId={patientId} coverageId={coverage.id} defaultServiceDate={today} />
              )}
              {canUpdate && (
                <>
                  <Button asChild size="sm" variant="ghost">
                    <Link href={`/patients/${patientId}/coverage/${coverage.id}/edit`} prefetch={false}>
                      Edit
                    </Link>
                  </Button>
                  <EndCoverageButton
                    patientId={patientId}
                    coverageId={coverage.id}
                    payerName={coverage.payer.name}
                    minDate={toDateInput(coverage.effectiveFrom)}
                    defaultDate={today}
                  />
                </>
              )}
            </div>
          </div>

          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Item label="Member ID">
              <span className="font-mono">{coverage.memberId}</span>
            </Item>
            <Item label="Group">{coverage.groupNumber ?? "None"}</Item>
            <Item label="Plan">{coverage.planName ?? "Not recorded"}</Item>
            <Item label="Effective">
              {formatDateOnly(coverage.effectiveFrom)} to {coverage.effectiveTo ? formatDateOnly(coverage.effectiveTo) : "open"}
            </Item>
            <Item label="Subscriber">
              {coverage.subscriberRelationship === "SELF"
                ? "Self"
                : `${coverage.subscriberFirstName} ${coverage.subscriberLastName} (patient is the ${RELATIONSHIP_LABELS[coverage.subscriberRelationship].toLowerCase()})`}
            </Item>
            {coverage.subscriberRelationship !== "SELF" && (
              <Item label="Subscriber DOB">{formatDateOnly(coverage.subscriberDateOfBirth)}</Item>
            )}
          </dl>

          <Eligibility check={coverage.eligibilityChecks[0]} />
        </article>
      ))}

      {ended.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">Ended coverage ({ended.length})</summary>
          <ul className="mt-2 grid gap-1">
            {ended.map((coverage) => (
              <li key={coverage.id} className="text-muted-foreground">
                {PRIORITY_LABELS[coverage.priority]}: {coverage.payer.name}, member{" "}
                <span className="font-mono">{coverage.memberId}</span>, {formatDateOnly(coverage.effectiveFrom)} to{" "}
                {coverage.effectiveTo ? formatDateOnly(coverage.effectiveTo) : "open"}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Eligibility({ check }: { check: ChartCoverage["eligibilityChecks"][number] | undefined }) {
  if (!check) {
    return <p className="text-sm text-muted-foreground">Eligibility not checked yet.</p>;
  }
  const money = (cents: number | null) => (cents === null ? "None" : formatCents(cents));
  const serviceType = SERVICE_TYPES[check.serviceTypeCode as keyof typeof SERVICE_TYPES] ?? check.serviceTypeCode;

  return (
    <div className="grid gap-2 rounded-md bg-muted/40 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <EligibilityBadge status={check.status} />
        <span className="text-muted-foreground">
          {formatDateTime(check.checkedAt)} by {check.checkedBy.name} · for {formatDateOnly(check.serviceDate)},{" "}
          {serviceType.toLowerCase()}
        </span>
      </div>
      <p>
        {check.message}
        {check.rejectReasonCode && <span className="text-muted-foreground"> (AAA {check.rejectReasonCode})</span>}
      </p>
      {check.status === "ACTIVE" && (
        <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-4">
          <Item label="Copay">{money(check.copayCents)}</Item>
          <Item label="Coinsurance">{check.coinsurancePercent === null ? "None" : `${check.coinsurancePercent}%`}</Item>
          <Item label="Deductible met">
            {check.deductibleCents ? `${money(check.deductibleMetCents)} of ${money(check.deductibleCents)}` : "No deductible"}
          </Item>
          <Item label="Out-of-pocket met">
            {check.outOfPocketMaxCents === null
              ? "No yearly limit"
              : `${money(check.outOfPocketMetCents)} of ${money(check.outOfPocketMaxCents)}`}
          </Item>
        </dl>
      )}
      <p className="text-xs text-muted-foreground">
        Trace number <span className="font-mono">{check.traceNumber}</span> · mock payer response
      </p>
    </div>
  );
}
