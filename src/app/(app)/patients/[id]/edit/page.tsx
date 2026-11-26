import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPatientForEdit } from "@/lib/data/patients";
import { toDateInput } from "@/lib/dates";
import { requirePermission } from "@/lib/session";
import { recordId } from "@/lib/validation/fields";
import type { PatientInput } from "@/lib/validation/patient";
import { PatientForm } from "../../patient-form";

export const metadata: Metadata = { title: "Edit patient" };

export default async function EditPatientPage({ params }: PageProps<"/patients/[id]/edit">) {
  const user = await requirePermission({ patient: ["update"] });
  const id = recordId("").safeParse((await params).id);
  if (!id.success) notFound();
  const patient = await getPatientForEdit(user, id.data);
  if (!patient) notFound();

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Edit patient</h1>
        <p className="text-sm text-muted-foreground">
          MRN <span className="font-mono">{patient.mrn}</span>. Changes are recorded in the audit log.
        </p>
      </div>
      <PatientForm
        mode="edit"
        patientId={patient.id}
        defaultValues={{
          firstName: patient.firstName,
          middleName: patient.middleName ?? "",
          lastName: patient.lastName,
          dateOfBirth: toDateInput(patient.dateOfBirth),
          sex: patient.sex,
          ssnLast4: patient.ssnLast4 ?? "",
          phone: patient.phone,
          email: patient.email ?? "",
          addressLine1: patient.addressLine1,
          addressLine2: patient.addressLine2 ?? "",
          city: patient.city,
          state: patient.state as PatientInput["state"],
          zip: patient.zip,
        }}
      />
    </div>
  );
}
