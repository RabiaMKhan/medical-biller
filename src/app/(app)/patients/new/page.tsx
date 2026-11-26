import type { Metadata } from "next";
import { requirePermission } from "@/lib/session";
import { PatientForm } from "../patient-form";

export const metadata: Metadata = { title: "Register patient" };

export default async function NewPatientPage() {
  await requirePermission({ patient: ["create"] });

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Register patient</h1>
        <p className="text-sm text-muted-foreground">
          The medical record number (MRN) is assigned when you save.
        </p>
      </div>
      <PatientForm mode="create" />
    </div>
  );
}
