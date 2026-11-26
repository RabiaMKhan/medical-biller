"use client";

import { zodResolver } from "@hookform/resolvers/zod";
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
import { applyFieldErrors } from "@/lib/form";
import { priceChangeSchema, type PriceChangeInput } from "@/lib/validation/coding";
import { changePriceAction } from "./actions";

export function PriceChangeButton({
  chargeCode,
  description,
  currentPrice,
  earliestDate,
}: {
  chargeCode: string;
  description: string;
  currentPrice: string;
  earliestDate: string;
}) {
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<PriceChangeInput>({
    resolver: zodResolver(priceChangeSchema, undefined, { raw: true }),
    defaultValues: { newPrice: "", effectiveFrom: earliestDate },
  });

  async function onSubmit(values: PriceChangeInput) {
    setFormError(null);
    const result = await changePriceAction(chargeCode, values);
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
          Change price
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Change price: {chargeCode}</DialogTitle>
            <DialogDescription>
              {description}. Now {currentPrice}. The current price stays on record and applies to every service date before
              the new one starts.
            </DialogDescription>
          </DialogHeader>
          {formError && (
            <Alert variant="destructive">
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          )}
          <FormField id="newPrice" label="New price per unit" error={errors.newPrice?.message}>
            <Input inputMode="decimal" placeholder="1,250.00" {...fieldAria("newPrice", errors.newPrice?.message)} {...register("newPrice")} />
          </FormField>
          <FormField id="effectiveFrom" label="Starts on" error={errors.effectiveFrom?.message} hint="Tomorrow at the earliest">
            <Input type="date" min={earliestDate} {...fieldAria("effectiveFrom", errors.effectiveFrom?.message)} {...register("effectiveFrom")} />
          </FormField>
          <DialogFooter>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? "Saving…" : "Schedule new price"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
