import Link from "next/link";
import type { AdministrativeSex } from "@/generated/prisma/enums";
import { SEX_LABELS } from "@/lib/codes";
import { ageInYears } from "@/lib/dates";
import { formatDateOnly, formatPatientName } from "@/lib/format";

type BannerPatient = {
  id: string;
  mrn: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  dateOfBirth: Date;
  sex: AdministrativeSex;
};

/**
 * Name, MRN, DOB and sex together: staff confirm two identifiers (name + DOB)
 * before acting on a record, so they're always shown side by side.
 */
export function PatientBanner({ patient, link = false }: { patient: BannerPatient; link?: boolean }) {
  const name = formatPatientName(patient);
  const initials = `${patient.firstName[0] ?? ""}${patient.lastName[0] ?? ""}`.toUpperCase();
  return (
    <div className="flex flex-wrap items-center gap-x-8 gap-y-3 rounded-lg border border-l-4 border-l-primary bg-card px-4 py-3 shadow-card">
      <div className="flex min-w-0 items-center gap-3">
        <span
          aria-hidden
          className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-semibold text-primary"
        >
          {initials}
        </span>
        <span className="truncate text-base font-semibold">
          {link ? (
            <Link href={`/patients/${patient.id}`} prefetch={false} className="hover:text-primary hover:underline">
              {name}
            </Link>
          ) : (
            name
          )}
        </span>
      </div>
      <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
        <div>
          <dt className={LABEL}>MRN</dt>
          <dd className="font-mono">{patient.mrn}</dd>
        </div>
        <div>
          <dt className={LABEL}>DOB</dt>
          <dd>
            {formatDateOnly(patient.dateOfBirth)}{" "}
            <span className="text-muted-foreground">({ageInYears(patient.dateOfBirth)} y)</span>
          </dd>
        </div>
        <div>
          <dt className={LABEL}>Sex</dt>
          <dd>{SEX_LABELS[patient.sex]}</dd>
        </div>
      </dl>
    </div>
  );
}

const LABEL = "text-[11px] font-medium tracking-wide text-muted-foreground uppercase";
