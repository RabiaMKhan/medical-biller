import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PatientBanner } from "@/components/patient-banner";
import { getPatientBanner } from "@/lib/data/patients";
import { listActivePayers } from "@/lib/data/reference";
import { hospitalToday, toDateInput } from "@/lib/dates";
import { requirePermission } from "@/lib/session";
import { recordId } from "@/lib/validation/fields";
import { CoverageForm } from "../coverage-form";

export const metadata: Metadata = { title: "Add coverage" };

export default async function NewCoveragePage({ params }: PageProps<"/patients/[id]/coverage/new">) {
  const user = await requirePermission({ coverage: ["create"] });
  const id = recordId("").safeParse((await params).id);
  if (!id.success) notFound();
  const [patient, payers] = await Promise.all([getPatientBanner(user, id.data, "add coverage"), listActivePayers()]);
  if (!patient) notFound();

  return (
    <div className="grid gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Add insurance coverage</h1>
      <PatientBanner patient={patient} link />
      <CoverageForm
        patientId={patient.id}
        payers={payers}
        defaultValues={{ effectiveFrom: toDateInput(hospitalToday()) }}
      />
    </div>
  );
}
