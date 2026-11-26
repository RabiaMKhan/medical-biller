import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PatientBanner } from "@/components/patient-banner";
import { getPatientBanner } from "@/lib/data/patients";
import { listActiveProviders, listRegistrationDepartments } from "@/lib/data/reference";
import { toHospitalDateTimeInput } from "@/lib/dates";
import { requirePermission } from "@/lib/session";
import { recordId } from "@/lib/validation/fields";
import { EncounterForm } from "@/app/(app)/encounters/encounter-form";

export const metadata: Metadata = { title: "New encounter" };

export default async function NewEncounterPage({ params }: PageProps<"/patients/[id]/encounters/new">) {
  const user = await requirePermission({ encounter: ["create"] });
  const id = recordId("").safeParse((await params).id);
  if (!id.success) notFound();
  const [patient, departments, providers] = await Promise.all([
    getPatientBanner(user, id.data, "register encounter"),
    listRegistrationDepartments(),
    listActiveProviders(),
  ]);
  if (!patient) notFound();

  return (
    <div className="grid gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Register a visit</h1>
      <PatientBanner patient={patient} link />
      <EncounterForm
        patientId={patient.id}
        departments={departments}
        providers={providers}
        defaultArrivedAt={toHospitalDateTimeInput(new Date())}
      />
    </div>
  );
}
