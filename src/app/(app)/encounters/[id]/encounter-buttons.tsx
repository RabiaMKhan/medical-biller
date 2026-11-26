"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { EncounterType } from "@/generated/prisma/enums";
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
import { CANCEL_REASONS, codesOf, DISCHARGE_STATUS } from "@/lib/codes";
import { applyFieldErrors } from "@/lib/form";
import {
  cancelEncounterSchema,
  dischargeSchema,
  type CancelEncounterInput,
  type DischargeInput,
} from "@/lib/validation/encounter";
import { cancelEncounterAction, dischargeEncounterAction } from "../actions";

/** UC-06: discharge sends the visit to the coding queue. */
export function DischargeButton({
  encounterId,
  type,
  defaultDischargedAt,
  minDischargedAt,
}: {
  encounterId: string;
  type: EncounterType;
  defaultDischargedAt: string;
  minDischargedAt: string;
}) {
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<DischargeInput>({
    resolver: zodResolver(dischargeSchema, undefined, { raw: true }),
    defaultValues: { dischargedAt: defaultDischargedAt, dischargeStatusCode: "01" },
  });

  async function onSubmit(values: DischargeInput) {
    setFormError(null);
    const result = await dischargeEncounterAction(encounterId, values);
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
        <Button>Discharge</Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Discharge patient</DialogTitle>
            <DialogDescription>
              The {type === "EMERGENCY" ? "ED" : "outpatient"} visit moves to the coding queue.
            </DialogDescription>
          </DialogHeader>
          {formError && (
            <Alert variant="destructive">
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          )}
          <FormField id="dischargedAt" label="Discharge time" error={errors.dischargedAt?.message} hint="Hospital time (Central)">
            <Input
              type="datetime-local"
              min={minDischargedAt}
              {...fieldAria("dischargedAt", errors.dischargedAt?.message)}
              {...register("dischargedAt")}
            />
          </FormField>
          <FormField id="dischargeStatusCode" label="Discharge status (UB-04 FL 17)" error={errors.dischargeStatusCode?.message}>
            <NativeSelect className="w-full" {...fieldAria("dischargeStatusCode")} {...register("dischargeStatusCode")}>
              {codesOf(DISCHARGE_STATUS).map((code) => (
                <NativeSelectOption key={code} value={code}>
                  {code}: {DISCHARGE_STATUS[code]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </FormField>
          <DialogFooter>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? "Saving…" : "Discharge"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** For registrations made by mistake. The visit is kept (status Cancelled), never deleted. */
export function CancelEncounterButton({ encounterId }: { encounterId: string }) {
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CancelEncounterInput>({
    resolver: zodResolver(cancelEncounterSchema, undefined, { raw: true }),
  });

  async function onSubmit(values: CancelEncounterInput) {
    setFormError(null);
    const result = await cancelEncounterAction(encounterId, values);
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
        <Button variant="outline">Cancel visit</Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Cancel this visit?</DialogTitle>
            <DialogDescription>
              Use this only for registration mistakes. A cancelled visit is never billed, and it stays in the record.
            </DialogDescription>
          </DialogHeader>
          {formError && (
            <Alert variant="destructive">
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          )}
          <FormField id="reason" label="Reason" error={errors.reason?.message}>
            <NativeSelect className="w-full" defaultValue="" {...fieldAria("reason", errors.reason?.message)} {...register("reason")}>
              <NativeSelectOption value="" disabled>
                Choose…
              </NativeSelectOption>
              {codesOf(CANCEL_REASONS).map((code) => (
                <NativeSelectOption key={code} value={code}>
                  {CANCEL_REASONS[code]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </FormField>
          <DialogFooter>
            <Button type="submit" variant="destructive" disabled={isSubmitting}>
              {isSubmitting ? "Cancelling…" : "Cancel visit"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
