import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PatientBanner } from "@/components/patient-banner";
import { getCoverageForEdit, getPatientBanner } from "@/lib/data/patients";
import { listActivePayers } from "@/lib/data/reference";
import { toDateInput } from "@/lib/dates";
import { requirePermission } from "@/lib/session";
import { recordId } from "@/lib/validation/fields";
import { CoverageForm } from "../../coverage-form";

export const metadata: Metadata = { title: "Edit coverage" };

export default async function EditCoveragePage({ params }: PageProps<"/patients/[id]/coverage/[coverageId]/edit">) {
  const user = await requirePermission({ coverage: ["update"] });
  const raw = await params;
  const patientId = recordId("").safeParse(raw.id);
  const coverageId = recordId("").safeParse(raw.coverageId);
  if (!patientId.success || !coverageId.success) notFound();

  const [patient, coverage, payers] = await Promise.all([
    getPatientBanner(user, patientId.data, "edit coverage"),
    getCoverageForEdit(user, patientId.data, coverageId.data),
    listActivePayers(),
  ]);
  if (!patient || !coverage) notFound();
  const self = coverage.subscriberRelationship === "SELF";

  return (
    <div className="grid gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Edit insurance coverage</h1>
      <PatientBanner patient={patient} link />
      <CoverageForm
        patientId={patient.id}
        coverageId={coverage.id}
        payers={payers}
        defaultValues={{
          payerId: coverage.payerId,
          priority: coverage.priority,
          memberId: coverage.memberId,
          groupNumber: coverage.groupNumber ?? "",
          planName: coverage.planName ?? "",
          subscriberRelationship: coverage.subscriberRelationship,
          subscriberFirstName: self ? "" : coverage.subscriberFirstName,
          subscriberLastName: self ? "" : coverage.subscriberLastName,
          subscriberDateOfBirth: self ? "" : toDateInput(coverage.subscriberDateOfBirth),
          effectiveFrom: toDateInput(coverage.effectiveFrom),
          effectiveTo: coverage.effectiveTo ? toDateInput(coverage.effectiveTo) : "",
        }}
      />
    </div>
  );
}
