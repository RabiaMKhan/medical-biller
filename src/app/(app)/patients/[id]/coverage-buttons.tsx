"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ShieldCheck } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { fieldAria, FormField } from "@/components/form-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { codesOf, SERVICE_TYPES } from "@/lib/codes";
import { applyFieldErrors } from "@/lib/form";
import {
  eligibilitySchema,
  endCoverageSchema,
  type EligibilityInput,
  type EndCoverageInput,
} from "@/lib/validation/coverage";
import { checkEligibilityAction, endCoverageAction } from "./coverage/actions";

/** UC-04: ask the payer whether the coverage is active on a date of service. */
export function EligibilityCheckButton({
  patientId,
  coverageId,
  defaultServiceDate,
}: {
  patientId: string;
  coverageId: string;
  defaultServiceDate: string;
}) {
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<EligibilityInput>({
    resolver: zodResolver(eligibilitySchema, undefined, { raw: true }),
    defaultValues: { serviceDate: defaultServiceDate, serviceTypeCode: "30" },
  });

  async function onSubmit(values: EligibilityInput) {
    setFormError(null);
    const result = await checkEligibilityAction(patientId, coverageId, values);
    if (!result.ok) {
      setFormError(result.error);
      applyFieldErrors(setError, result.fieldErrors);
      return;
    }
    setOpen(false);
    reset();
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <ShieldCheck aria-hidden />
          Check eligibility
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Check eligibility</DialogTitle>
            <DialogDescription>
              Sends a 270 inquiry to the payer and saves the 271 answer. This demo uses a mock payer.
            </DialogDescription>
          </DialogHeader>
          {formError && (
            <Alert variant="destructive">
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          )}
          <FormField id="serviceDate" label="Date of service" error={errors.serviceDate?.message}>
            <Input type="date" {...fieldAria("serviceDate", errors.serviceDate?.message)} {...register("serviceDate")} />
          </FormField>
          <FormField id="serviceTypeCode" label="Service type" error={errors.serviceTypeCode?.message}>
            <NativeSelect className="w-full" {...fieldAria("serviceTypeCode")} {...register("serviceTypeCode")}>
              {codesOf(SERVICE_TYPES).map((code) => (
                <NativeSelectOption key={code} value={code}>
                  {code}: {SERVICE_TYPES[code]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </FormField>
          <DialogFooter>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? "Checking…" : "Check now"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Ends a coverage (the patient changed plans). It is kept for history, never deleted. */
export function EndCoverageButton({
  patientId,
  coverageId,
  payerName,
  minDate,
  defaultDate,
}: {
  patientId: string;
  coverageId: string;
  payerName: string;
  minDate: string;
  defaultDate: string;
}) {
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<EndCoverageInput>({
    resolver: zodResolver(endCoverageSchema, undefined, { raw: true }),
    defaultValues: { effectiveTo: defaultDate < minDate ? minDate : defaultDate },
  });

  async function onSubmit(values: EndCoverageInput) {
    setFormError(null);
    const result = await endCoverageAction(patientId, coverageId, values);
    if (!result.ok) {
      setFormError(result.error);
      applyFieldErrors(setError, result.fieldErrors);
      return;
    }
    setOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive">
          End
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>End coverage</DialogTitle>
            <DialogDescription>
              {payerName} stops being billed for visits after this date. The record stays in the patient&apos;s history.
            </DialogDescription>
          </DialogHeader>
          {formError && (
            <Alert variant="destructive">
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          )}
          <FormField id="effectiveTo" label="Last day of coverage" error={errors.effectiveTo?.message}>
            <Input type="date" min={minDate} {...fieldAria("effectiveTo", errors.effectiveTo?.message)} {...register("effectiveTo")} />
          </FormField>
          <DialogFooter>
            <Button type="submit" variant="destructive" disabled={isSubmitting}>
              {isSubmitting ? "Ending…" : "End coverage"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
