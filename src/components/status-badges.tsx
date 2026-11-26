import type { ClaimStatus, EligibilityStatus, EncounterStatus } from "@/generated/prisma/enums";
import { Badge } from "@/components/ui/badge";
import { CLAIM_STATUS_LABELS, ELIGIBILITY_STATUS_LABELS, ENCOUNTER_STATUS_LABELS } from "@/lib/codes";
import { cn } from "@/lib/utils";

const ENCOUNTER_STATUS_STYLES: Record<EncounterStatus, string> = {
  ARRIVED: "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-200",
  DISCHARGED: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200",
  CODED: "border-violet-300 bg-violet-50 text-violet-800 dark:border-violet-800 dark:bg-violet-950 dark:text-violet-200",
  BILLED: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  CANCELLED: "text-muted-foreground line-through",
};

export function EncounterStatusBadge({ status }: { status: EncounterStatus }) {
  return (
    <Badge variant="outline" className={cn("font-normal", ENCOUNTER_STATUS_STYLES[status])}>
      {ENCOUNTER_STATUS_LABELS[status]}
    </Badge>
  );
}

const ELIGIBILITY_STYLES: Record<EligibilityStatus, string> = {
  ACTIVE: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  INACTIVE: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200",
  NOT_FOUND: "border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200",
};

export function EligibilityBadge({ status }: { status: EligibilityStatus }) {
  return (
    <Badge variant="outline" className={cn("font-normal", ELIGIBILITY_STYLES[status])}>
      Eligibility: {ELIGIBILITY_STATUS_LABELS[status]}
    </Badge>
  );
}

const CLAIM_STATUS_STYLES: Record<ClaimStatus, string> = {
  DRAFT: "border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200",
  SCRUBBED: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  SUBMITTED: "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-200",
  ACCEPTED: "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-200",
  REJECTED: "border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200",
  PAID: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  PARTIALLY_PAID: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200",
  DENIED: "border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200",
  APPEALED: "border-violet-300 bg-violet-50 text-violet-800 dark:border-violet-800 dark:bg-violet-950 dark:text-violet-200",
  CLOSED: "text-muted-foreground",
};

export function ClaimStatusBadge({ status }: { status: ClaimStatus }) {
  return (
    <Badge variant="outline" className={cn("font-normal", CLAIM_STATUS_STYLES[status])}>
      {CLAIM_STATUS_LABELS[status]}
    </Badge>
  );
}
