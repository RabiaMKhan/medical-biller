import { UserPlus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/session";
import { PatientSearch } from "./patient-search";

export const metadata: Metadata = { title: "Patients" };

export default async function PatientsPage() {
  const user = await requirePermission({ patient: ["read"] });

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Patients</h1>
          <p className="text-sm text-muted-foreground">
            Search before registering, so a patient never gets two medical records.
          </p>
        </div>
        {can(user.role, { patient: ["create"] }) && (
          <Button asChild>
            <Link href="/patients/new">
              <UserPlus aria-hidden />
              Register patient
            </Link>
          </Button>
        )}
      </div>
      <PatientSearch />
    </div>
  );
}
