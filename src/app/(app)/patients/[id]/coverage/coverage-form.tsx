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
import { PAYER_TYPE_LABELS, PRIORITY_CODES, PRIORITY_LABELS, RELATIONSHIP_CODES, RELATIONSHIP_LABELS } from "@/lib/codes";
import type { PayerOption } from "@/lib/data/reference";
import { applyFieldErrors } from "@/lib/form";
import { coverageSchema, memberIdProblem, type CoverageInput } from "@/lib/validation/coverage";
import { addCoverageAction, updateCoverageAction } from "./actions";

type Props = {
  patientId: string;
  payers: PayerOption[];
  coverageId?: string;
  defaultValues: Partial<CoverageInput>;
};

const EMPTY_COVERAGE: CoverageInput = {
  payerId: "",
  priority: "PRIMARY",
  memberId: "",
  groupNumber: "",
  planName: "",
  subscriberRelationship: "SELF",
  subscriberFirstName: "",
  subscriberLastName: "",
  subscriberDateOfBirth: "",
  effectiveFrom: "",
  effectiveTo: "",
};

export function CoverageForm({ patientId, payers, coverageId, defaultValues }: Props) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors, isSubmitting },
  } = useForm<CoverageInput>({
    resolver: zodResolver(coverageSchema, undefined, { raw: true }),
    // Every field needs a default: the subscriber inputs are hidden for "Self", and a
    // hidden field left undefined would fail validation with no visible message.
    defaultValues: { ...EMPTY_COVERAGE, ...defaultValues },
  });
  const relationship = useWatch({ control, name: "subscriberRelationship" });
  const payerId = useWatch({ control, name: "payerId" });
  const payer = payers.find((p) => p.id === payerId);

  async function onSubmit(values: CoverageInput) {
    setFormError(null);
    // Quick check in the browser too; the server repeats it.
    const memberIdError = payer ? memberIdProblem(payer.type, values.memberId.trim().toUpperCase()) : null;
    if (memberIdError) {
      setError("memberId", { message: memberIdError });
      return;
    }
    const result = coverageId
      ? await updateCoverageAction(patientId, coverageId, values)
      : await addCoverageAction(patientId, values);
    if (result.ok) {
      router.push(`/patients/${patientId}`);
      return;
    }
    setFormError(result.error);
    applyFieldErrors(setError, result.fieldErrors);
  }

  const err = (name: keyof CoverageInput) => errors[name]?.message;
  const payerGroups = Object.entries(Object.groupBy(payers, (p) => p.type));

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
          <CardTitle>Insurance</CardTitle>
          <CardDescription>Copy the details from the front of the insurance card.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <FormField id="payerId" label="Payer" error={err("payerId")}>
            <NativeSelect className="w-full" {...fieldAria("payerId", err("payerId"))} {...register("payerId")}>
              <NativeSelectOption value="">Choose…</NativeSelectOption>
              {payerGroups.map(([type, group]) => (
                <NativeSelectOptGroup key={type} label={PAYER_TYPE_LABELS[type as PayerOption["type"]]}>
                  {group?.map((p) => (
                    <NativeSelectOption key={p.id} value={p.id}>
                      {p.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelectOptGroup>
              ))}
            </NativeSelect>
          </FormField>
          <FormField
            id="priority"
            label="Billing order"
            error={err("priority")}
            hint="Medicare is usually secondary when the patient still has an employer plan."
          >
            <NativeSelect className="w-full" {...fieldAria("priority", err("priority"))} {...register("priority")}>
              {PRIORITY_CODES.map((code) => (
                <NativeSelectOption key={code} value={code}>
                  {PRIORITY_LABELS[code]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </FormField>
          <FormField
            id="memberId"
            label="Member ID"
            error={err("memberId")}
            hint={payer?.type === "MEDICARE" ? "Medicare Beneficiary Identifier (MBI), 11 characters" : undefined}
          >
            <Input autoComplete="off" spellCheck={false} className="font-mono uppercase" {...fieldAria("memberId", err("memberId"))} {...register("memberId")} />
          </FormField>
          <FormField id="groupNumber" label="Group number" optional error={err("groupNumber")}>
            <Input autoComplete="off" {...fieldAria("groupNumber", err("groupNumber"))} {...register("groupNumber")} />
          </FormField>
          <FormField id="planName" label="Plan name" optional error={err("planName")}>
            <Input autoComplete="off" {...fieldAria("planName", err("planName"))} {...register("planName")} />
          </FormField>
          <div className="grid grid-cols-2 gap-4">
            <FormField id="effectiveFrom" label="Effective from" error={err("effectiveFrom")}>
              <Input type="date" {...fieldAria("effectiveFrom", err("effectiveFrom"))} {...register("effectiveFrom")} />
            </FormField>
            <FormField id="effectiveTo" label="Effective to" optional error={err("effectiveTo")}>
              <Input type="date" {...fieldAria("effectiveTo", err("effectiveTo"))} {...register("effectiveTo")} />
            </FormField>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Subscriber</CardTitle>
          <CardDescription>The person who holds the policy. For a child on a parent&apos;s plan, that&apos;s the parent.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <FormField id="subscriberRelationship" label="Patient's relationship to subscriber" error={err("subscriberRelationship")} className="sm:col-span-3 sm:max-w-xs">
            <NativeSelect className="w-full" {...fieldAria("subscriberRelationship")} {...register("subscriberRelationship")}>
              {RELATIONSHIP_CODES.map((code) => (
                <NativeSelectOption key={code} value={code}>
                  {RELATIONSHIP_LABELS[code]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </FormField>
          {relationship === "SELF" ? (
            <p className="text-sm text-muted-foreground sm:col-span-3">The patient&apos;s own name and date of birth are used.</p>
          ) : (
            <>
              <FormField id="subscriberFirstName" label="Subscriber first name" error={err("subscriberFirstName")}>
                <Input autoComplete="off" {...fieldAria("subscriberFirstName", err("subscriberFirstName"))} {...register("subscriberFirstName")} />
              </FormField>
              <FormField id="subscriberLastName" label="Subscriber last name" error={err("subscriberLastName")}>
                <Input autoComplete="off" {...fieldAria("subscriberLastName", err("subscriberLastName"))} {...register("subscriberLastName")} />
              </FormField>
              <FormField id="subscriberDateOfBirth" label="Subscriber date of birth" error={err("subscriberDateOfBirth")}>
                <Input type="date" {...fieldAria("subscriberDateOfBirth", err("subscriberDateOfBirth"))} {...register("subscriberDateOfBirth")} />
              </FormField>
            </>
          )}
        </CardContent>
      </Card>

      <div className="flex gap-2">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Saving…" : coverageId ? "Save changes" : "Add coverage"}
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
