"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { fieldAria, FormField } from "@/components/form-field";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { SEX_CODES, SEX_LABELS, US_STATES } from "@/lib/codes";
import { formatDateOnly, formatPatientName } from "@/lib/format";
import { applyFieldErrors } from "@/lib/form";
import { patientSchema, type PatientInput } from "@/lib/validation/patient";
import {
  registerPatientAction,
  updatePatientAction,
  type DuplicateMatch,
  type RegisterPatientError,
} from "./actions";

type Props =
  | { mode: "create"; defaultValues?: Partial<PatientInput> }
  | { mode: "edit"; patientId: string; defaultValues: PatientInput };

export function PatientForm(props: Props) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const [duplicates, setDuplicates] = useState<DuplicateMatch[] | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<PatientInput>({
    // raw: true sends the form's own strings to the server, which parses them again.
    resolver: zodResolver(patientSchema, undefined, { raw: true }),
    defaultValues: { state: "IL", ...props.defaultValues },
  });

  async function save(values: PatientInput, notADuplicate = false) {
    setFormError(null);
    const result =
      props.mode === "create"
        ? await registerPatientAction(values, { notADuplicate })
        : await updatePatientAction(props.patientId, values);
    if (result.ok) {
      router.push(`/patients/${result.data.id}`);
      return;
    }
    const error: RegisterPatientError = result; // every error result fits this shape
    if (error.duplicates) {
      setDuplicates(error.duplicates);
      return;
    }
    setDuplicates(null);
    setFormError(error.error);
    applyFieldErrors(setError, error.fieldErrors);
  }

  const err = (name: keyof PatientInput) => errors[name]?.message;
  const text = (name: keyof PatientInput, label: string, options: { optional?: boolean; className?: string; hint?: string; type?: string; autoComplete?: string } = {}) => (
    <FormField id={name} label={label} error={err(name)} optional={options.optional} hint={options.hint} className={options.className}>
      <Input type={options.type ?? "text"} autoComplete={options.autoComplete ?? "off"} {...fieldAria(name, err(name))} {...register(name)} />
    </FormField>
  );
  const cancelHref = props.mode === "edit" ? `/patients/${props.patientId}` : "/patients";

  return (
    <form
      onSubmit={handleSubmit((values) => save(values), () => setFormError("Check the highlighted fields."))}
      noValidate
      className="grid max-w-3xl gap-6"
    >
      {formError && (
        <Alert variant="destructive">
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      )}

      {duplicates && (
        <Alert className="border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
          <AlertTitle>This patient may already be registered</AlertTitle>
          <AlertDescription className="grid gap-3 text-inherit">
            <p>Same last name, first initial and date of birth. Open the existing record instead of creating a duplicate:</p>
            <ul className="grid gap-1">
              {duplicates.map((match) => (
                <li key={match.id}>
                  <Link href={`/patients/${match.id}`} prefetch={false} className="font-medium underline">
                    {formatPatientName(match)}
                  </Link>{" "}
                  · <span className="font-mono">{match.mrn}</span> · DOB {formatDateOnly(match.dateOfBirth)}
                </li>
              ))}
            </ul>
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSubmitting}
                onClick={handleSubmit((values) => save(values, true))}
              >
                It&apos;s a different person: register anyway
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Patient</CardTitle>
          <CardDescription>Legal name as shown on photo ID or the insurance card.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          {text("firstName", "First name", { autoComplete: "off" })}
          {text("middleName", "Middle name", { optional: true })}
          {text("lastName", "Last name")}
          {text("dateOfBirth", "Date of birth", { type: "date" })}
          <FormField id="sex" label="Sex" error={err("sex")}>
            <NativeSelect className="w-full" {...fieldAria("sex", err("sex"))} {...register("sex")}>
              <NativeSelectOption value="">Choose…</NativeSelectOption>
              {SEX_CODES.map((code) => (
                <NativeSelectOption key={code} value={code}>
                  {SEX_LABELS[code]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </FormField>
          {text("ssnLast4", "SSN, last 4 digits", { optional: true, hint: "Never enter the full SSN." })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Contact and address</CardTitle>
          <CardDescription>Patient statements are mailed to this address.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-6">
          {text("phone", "Phone", { type: "tel", className: "sm:col-span-3" })}
          {text("email", "Email", { type: "email", optional: true, className: "sm:col-span-3" })}
          {text("addressLine1", "Street address", { className: "sm:col-span-4" })}
          {text("addressLine2", "Apt, suite, unit", { optional: true, className: "sm:col-span-2" })}
          {text("city", "City", { className: "sm:col-span-3" })}
          <FormField id="state" label="State" error={err("state")} className="sm:col-span-1">
            <NativeSelect className="w-full" {...fieldAria("state", err("state"))} {...register("state")}>
              {US_STATES.map((code) => (
                <NativeSelectOption key={code} value={code}>
                  {code}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </FormField>
          {text("zip", "ZIP code", { className: "sm:col-span-2" })}
        </CardContent>
      </Card>

      <div className="flex gap-2">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Saving…" : props.mode === "create" ? "Register patient" : "Save changes"}
        </Button>
        <Button asChild variant="ghost">
          <Link href={cancelHref} prefetch={false}>
            Cancel
          </Link>
        </Button>
      </div>
    </form>
  );
}
