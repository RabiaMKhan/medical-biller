"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { fieldAria, FormField } from "@/components/form-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from "@/components/ui/native-select";
import {
  ADMISSION_TYPES,
  codesOf,
  ENCOUNTER_TYPE_CODES,
  ENCOUNTER_TYPE_LABELS,
  POINT_OF_ORIGIN,
  REGISTRATION_DEPARTMENTS,
} from "@/lib/codes";
import type { DepartmentOption, ProviderOption } from "@/lib/data/reference";
import { applyFieldErrors } from "@/lib/form";
import { encounterSchema, type EncounterInput } from "@/lib/validation/encounter";
import { createEncounterAction } from "./actions";

type Props = {
  patientId: string;
  departments: DepartmentOption[];
  providers: ProviderOption[];
  /** "Now" on the hospital clock, from the server, so every PC agrees. */
  defaultArrivedAt: string;
};

/** UB-04 FL14 default per visit type: ED visits are emergencies, clinic visits are elective. */
const DEFAULT_ADMISSION_TYPE = { EMERGENCY: "1", OUTPATIENT: "3" } as const;

export function EncounterForm({ patientId, departments, providers, defaultArrivedAt }: Props) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const edId = departments.find((d) => d.code === "ED")?.id ?? "";
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    control,
    formState: { errors, isSubmitting },
  } = useForm<EncounterInput>({
    resolver: zodResolver(encounterSchema, undefined, { raw: true }),
    defaultValues: {
      type: "EMERGENCY",
      departmentId: edId,
      arrivedAt: defaultArrivedAt,
      admissionTypeCode: "1",
      pointOfOriginCode: "1",
    },
  });
  const type = useWatch({ control, name: "type" });
  const allowedDepartments = departments.filter((d) => REGISTRATION_DEPARTMENTS[type].includes(d.code));
  const providerGroups = Object.entries(Object.groupBy(providers, (p) => p.specialty));

  // Switching visit type resets the fields that depend on it.
  const typeField = register("type", {
    onChange: (event) => {
      const next = event.target.value as EncounterInput["type"];
      setValue("admissionTypeCode", DEFAULT_ADMISSION_TYPE[next]);
      setValue("departmentId", next === "EMERGENCY" ? edId : "");
    },
  });

  async function onSubmit(values: EncounterInput) {
    setFormError(null);
    const result = await createEncounterAction(patientId, values);
    if (result.ok) {
      router.push(`/encounters/${result.data.id}`);
      return;
    }
    setFormError(result.error);
    applyFieldErrors(setError, result.fieldErrors);
  }

  const err = (name: keyof EncounterInput) => errors[name]?.message;

  return (
    <form
      onSubmit={handleSubmit(onSubmit, () => setFormError("Check the highlighted fields."))}
      noValidate
      className="grid max-w-3xl gap-6"
    >
      {formError && (
        <Alert variant="destructive">
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Visit</CardTitle>
          <CardDescription>The hospital account number is assigned when you save.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <FormField id="type" label="Visit type" error={err("type")}>
            <NativeSelect className="w-full" {...fieldAria("type", err("type"))} {...typeField}>
              {ENCOUNTER_TYPE_CODES.map((code) => (
                <NativeSelectOption key={code} value={code}>
                  {ENCOUNTER_TYPE_LABELS[code]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id="departmentId" label="Department" error={err("departmentId")}>
            <NativeSelect className="w-full" {...fieldAria("departmentId", err("departmentId"))} {...register("departmentId")}>
              {type === "OUTPATIENT" && <NativeSelectOption value="">Choose…</NativeSelectOption>}
              {allowedDepartments.map((d) => (
                <NativeSelectOption key={d.id} value={d.id}>
                  {d.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id="arrivedAt" label="Arrival time" error={err("arrivedAt")} hint="Hospital time (Central)">
            <Input type="datetime-local" {...fieldAria("arrivedAt", err("arrivedAt"))} {...register("arrivedAt")} />
          </FormField>
          <FormField id="attendingProviderId" label="Attending provider" error={err("attendingProviderId")}>
            <NativeSelect
              className="w-full"
              {...fieldAria("attendingProviderId", err("attendingProviderId"))}
              {...register("attendingProviderId")}
            >
              <NativeSelectOption value="">Choose…</NativeSelectOption>
              {providerGroups.map(([specialty, group]) => (
                <NativeSelectOptGroup key={specialty} label={specialty}>
                  {group?.map((p) => (
                    <NativeSelectOption key={p.id} value={p.id}>
                      {p.lastName}, {p.firstName} {p.credential}
                    </NativeSelectOption>
                  ))}
                </NativeSelectOptGroup>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id="chiefComplaint" label="Reason for visit" error={err("chiefComplaint")} className="sm:col-span-2" hint="In the patient's words, for example “chest pain since this morning”.">
            <Input autoComplete="off" {...fieldAria("chiefComplaint", err("chiefComplaint"))} {...register("chiefComplaint")} />
          </FormField>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>UB-04 codes</CardTitle>
          <CardDescription>Printed on the facility claim. The defaults fit most visits.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <FormField id="admissionTypeCode" label="Type of visit (FL 14)" error={err("admissionTypeCode")}>
            <NativeSelect className="w-full" {...fieldAria("admissionTypeCode")} {...register("admissionTypeCode")}>
              {codesOf(ADMISSION_TYPES).map((code) => (
                <NativeSelectOption key={code} value={code}>
                  {code}: {ADMISSION_TYPES[code]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id="pointOfOriginCode" label="Point of origin (FL 15)" error={err("pointOfOriginCode")}>
            <NativeSelect className="w-full" {...fieldAria("pointOfOriginCode")} {...register("pointOfOriginCode")}>
              {codesOf(POINT_OF_ORIGIN).map((code) => (
                <NativeSelectOption key={code} value={code}>
                  {code}: {POINT_OF_ORIGIN[code]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </FormField>
        </CardContent>
      </Card>

      <div className="flex gap-2">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Registering…" : "Register visit"}
        </Button>
        <Button asChild variant="ghost">
          <Link href={`/patients/${patientId}`} prefetch={false}>
            Cancel
          </Link>
        </Button>
      </div>
    </form>
  );
}
