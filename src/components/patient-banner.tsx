import Link from "next/link";
import type { AdministrativeSex } from "@/generated/prisma/enums";
import { Badge } from "@/components/ui/badge";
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
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border bg-muted/30 px-4 py-3 text-sm">
      <span className="text-base font-semibold">
        {link ? (
          <Link href={`/patients/${patient.id}`} prefetch={false} className="hover:underline">
            {name}
          </Link>
        ) : (
          name
        )}
      </span>
      <Badge variant="secondary" className="font-mono">
        {patient.mrn}
      </Badge>
      <span>
        DOB {formatDateOnly(patient.dateOfBirth)}{" "}
        <span className="text-muted-foreground">({ageInYears(patient.dateOfBirth)} y)</span>
      </span>
      <span>{SEX_LABELS[patient.sex]}</span>
    </div>
  );
}
