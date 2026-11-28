import type { ClaimStatus, EligibilityStatus, EncounterStatus } from "@/generated/prisma/enums";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { CLAIM_STATUS_LABELS, ELIGIBILITY_STATUS_LABELS, ENCOUNTER_STATUS_LABELS } from "@/lib/codes";
import { cn } from "@/lib/utils";

/**
 * Soft tinted pill with a dot in the tone's colour. The label always says the status,
 * so colour is never the only signal.
 */
const TONES = {
  blue: "bg-sky-50 text-sky-800 ring-sky-600/20 dark:bg-sky-400/10 dark:text-sky-300 dark:ring-sky-400/25",
  amber: "bg-amber-50 text-amber-800 ring-amber-600/25 dark:bg-amber-400/10 dark:text-amber-300 dark:ring-amber-400/25",
  violet: "bg-violet-50 text-violet-800 ring-violet-600/20 dark:bg-violet-400/10 dark:text-violet-300 dark:ring-violet-400/25",
  green: "bg-emerald-50 text-emerald-800 ring-emerald-600/20 dark:bg-emerald-400/10 dark:text-emerald-300 dark:ring-emerald-400/25",
  red: "bg-red-50 text-red-800 ring-red-600/20 dark:bg-red-400/10 dark:text-red-300 dark:ring-red-400/25",
  gray: "bg-muted text-muted-foreground ring-border",
} as const;

function StatusPill({ tone, children }: { tone: string; children: ReactNode }) {
  return (
    <Badge variant="outline" className={cn("gap-1.5 rounded-md border-0 pl-1.5 font-medium ring-1 ring-inset", tone)}>
      <span aria-hidden className="size-1.5 rounded-full bg-current opacity-80" />
      {children}
    </Badge>
  );
}

const ENCOUNTER_STATUS_STYLES: Record<EncounterStatus, string> = {
  ARRIVED: TONES.blue,
  DISCHARGED: TONES.amber,
  CODED: TONES.violet,
  BILLED: TONES.green,
  CANCELLED: `${TONES.gray} line-through`,
};

export function EncounterStatusBadge({ status }: { status: EncounterStatus }) {
  return (
    <StatusPill tone={ENCOUNTER_STATUS_STYLES[status]}>
      {ENCOUNTER_STATUS_LABELS[status]}
    </StatusPill>
  );
}

const ELIGIBILITY_STYLES: Record<EligibilityStatus, string> = {
  ACTIVE: TONES.green,
  INACTIVE: TONES.amber,
  NOT_FOUND: TONES.red,
};

export function EligibilityBadge({ status }: { status: EligibilityStatus }) {
  return (
    <StatusPill tone={ELIGIBILITY_STYLES[status]}>
      Eligibility: {ELIGIBILITY_STATUS_LABELS[status]}
    </StatusPill>
  );
}

const CLAIM_STATUS_STYLES: Record<ClaimStatus, string> = {
  DRAFT: TONES.red,
  SCRUBBED: TONES.green,
  SUBMITTED: TONES.blue,
  ACCEPTED: TONES.blue,
  REJECTED: TONES.red,
  PAID: TONES.green,
  PARTIALLY_PAID: TONES.amber,
  DENIED: TONES.red,
  APPEALED: TONES.violet,
  CLOSED: TONES.gray,
};

export function ClaimStatusBadge({ status }: { status: ClaimStatus }) {
  return (
    <StatusPill tone={CLAIM_STATUS_STYLES[status]}>
      {CLAIM_STATUS_LABELS[status]}
    </StatusPill>
  );
}
