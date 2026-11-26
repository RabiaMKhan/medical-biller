"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowDown, ArrowUp, Plus, Search, X } from "lucide-react";
import { useRef, useState, useTransition, type ChangeEvent } from "react";
import { useForm, useWatch } from "react-hook-form";
import { fieldAria, FormField } from "@/components/form-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from "@/components/ui/native-select";
import { isExternalCauseCode, MAX_FACILITY_DIAGNOSES, MAX_PROFESSIONAL_DIAGNOSES } from "@/lib/coding";
import type { ChargeableItem } from "@/lib/data/coding";
import type { ProviderOption } from "@/lib/data/reference";
import { applyFieldErrors } from "@/lib/form";
import { formatIcd10 } from "@/lib/identifiers";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { chargeSchema, type ChargeInput } from "@/lib/validation/coding";
import {
  addChargeAction,
  completeCodingAction,
  reopenCodingAction,
  reverseChargeAction,
  saveDiagnosesAction,
  searchDiagnosesAction,
} from "../actions";

type Diagnosis = { code: string; description: string };

// ── Diagnoses ───────────────────────────────────────

/**
 * Ordered ICD-10-CM list. Every change saves straight away (and is audited). The
 * screen updates first and rolls back if the server refuses.
 */
export function DiagnosisEditor({
  encounterId,
  initial,
  editable,
}: {
  encounterId: string;
  initial: Diagnosis[];
  editable: boolean;
}) {
  const [list, setList] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  function save(next: Diagnosis[]) {
    const previous = list;
    setList(next);
    setError(null);
    startSaving(async () => {
      const result = await saveDiagnosesAction(encounterId, next.map((d) => d.code));
      if (!result.ok) {
        setList(previous);
        setError(result.error);
      }
    });
  }

  const move = (from: number, to: number) => {
    const next = [...list];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    save(next);
  };

  return (
    <div className="grid gap-3">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {list.length === 0 ? (
        <p className="text-sm text-muted-foreground">No diagnoses coded yet.</p>
      ) : (
        <ol className="grid gap-1" aria-busy={saving}>
          {list.map((diagnosis, index) => (
            <li
              key={diagnosis.code}
              className={cn(
                "flex items-center gap-3 rounded-md border px-3 py-2 text-sm",
                index === 0 && "border-primary/40 bg-primary/5",
                index >= MAX_PROFESSIONAL_DIAGNOSES && "border-dashed",
              )}
            >
              <span className="w-5 text-right tabular-nums text-muted-foreground">{index + 1}</span>
              <span className="w-20 font-mono font-medium">{formatIcd10(diagnosis.code)}</span>
              <span className="flex-1">
                {diagnosis.description}
                {index === 0 && <Badge className="ml-2">Principal</Badge>}
                {isExternalCauseCode(diagnosis.code) && (
                  <Badge variant="outline" className="ml-2 font-normal">
                    External cause
                  </Badge>
                )}
              </span>
              {editable && (
                <span className="flex gap-0.5">
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    disabled={saving || index === 0}
                    onClick={() => move(index, index - 1)}
                    aria-label={`Move ${formatIcd10(diagnosis.code)} up`}
                  >
                    <ArrowUp />
                  </Button>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    disabled={saving || index === list.length - 1}
                    onClick={() => move(index, index + 1)}
                    aria-label={`Move ${formatIcd10(diagnosis.code)} down`}
                  >
                    <ArrowDown />
                  </Button>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    disabled={saving}
                    onClick={() => save(list.filter((d) => d.code !== diagnosis.code))}
                    aria-label={`Remove ${formatIcd10(diagnosis.code)}`}
                  >
                    <X />
                  </Button>
                </span>
              )}
            </li>
          ))}
        </ol>
      )}

      {editable && list.length < MAX_FACILITY_DIAGNOSES && (
        <DiagnosisSearch disabled={saving} exclude={list.map((d) => d.code)} onPick={(d) => save([...list, d])} />
      )}
      {saving && <p className="text-xs text-muted-foreground">Saving…</p>}
    </div>
  );
}

function DiagnosisSearch({
  disabled,
  exclude,
  onPick,
}: {
  disabled: boolean;
  exclude: string[];
  onPick: (diagnosis: Diagnosis) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Diagnosis[]>([]);
  const [searching, startSearch] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    const text = event.target.value;
    setQuery(text);
    if (timer.current) clearTimeout(timer.current);
    if (text.trim().length < 2) {
      setResults([]);
      return;
    }
    // Wait until typing pauses, so we don't call the server on every key press.
    timer.current = setTimeout(() => {
      startSearch(async () => {
        const result = await searchDiagnosesAction(text);
        setResults(result.ok ? result.data : []);
      });
    }, 250);
  }

  const visible = results.filter((r) => !exclude.includes(r.code));

  return (
    <div className="grid gap-2">
      <label htmlFor="diagnosis-search" className="text-sm font-medium">
        Add a diagnosis
      </label>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          id="diagnosis-search"
          value={query}
          onChange={onChange}
          placeholder="Code (R07.9) or words (chest pain)"
          autoComplete="off"
          spellCheck={false}
          className="pl-8"
          disabled={disabled}
        />
      </div>
      {query.trim().length >= 2 && (
        <ul className="max-h-64 overflow-y-auto rounded-md border text-sm" aria-busy={searching}>
          {visible.length === 0 ? (
            <li className="px-3 py-2 text-muted-foreground">{searching ? "Searching…" : "No matching codes."}</li>
          ) : (
            visible.map((result) => (
              <li key={result.code}>
                <button
                  type="button"
                  className="flex w-full gap-3 px-3 py-2 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                  onClick={() => {
                    onPick(result);
                    setQuery("");
                    setResults([]);
                  }}
                >
                  <span className="w-20 shrink-0 font-mono font-medium">{formatIcd10(result.code)}</span>
                  <span>{result.description}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

// ── Charges ─────────────────────────────────────────

export function AddChargeForm({
  encounterId,
  items,
  defaultServiceDate,
  minDate,
  maxDate,
  providers,
  attendingProviderId,
}: {
  encounterId: string;
  items: ChargeableItem[];
  defaultServiceDate: string;
  minDate: string;
  maxDate: string;
  providers: ProviderOption[];
  attendingProviderId: string;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const empty: ChargeInput = {
    chargeCode: "",
    quantity: "1",
    serviceDate: defaultServiceDate,
    modifiers: "",
    renderingProviderId: attendingProviderId, // most doctor charges are the attending's
  };
  const {
    register,
    handleSubmit,
    setError,
    reset,
    control,
    formState: { errors, isSubmitting },
  } = useForm<ChargeInput>({ resolver: zodResolver(chargeSchema, undefined, { raw: true }), defaultValues: empty });
  const chargeCode = useWatch({ control, name: "chargeCode" });
  const chosen = items.find((item) => item.chargeCode === chargeCode);
  const professional = chosen?.chargeType === "PROFESSIONAL";

  async function onSubmit(values: ChargeInput) {
    setFormError(null);
    const result = await addChargeAction(encounterId, values);
    if (!result.ok) {
      setFormError(result.error);
      applyFieldErrors(setError, result.fieldErrors);
      return;
    }
    reset(empty);
  }

  // Facility items first, then the doctors' fee schedule, each grouped by department.
  const groups = Object.entries(
    Object.groupBy(items, (item) => `${item.chargeType === "PROFESSIONAL" ? "Doctor (professional)" : "Hospital (facility)"} · ${item.department.name}`),
  );
  const err = (name: keyof ChargeInput) => errors[name]?.message;

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid min-w-0 gap-3 rounded-lg border bg-muted/30 p-3">
      {formError && (
        <Alert variant="destructive">
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      )}
      <div className="grid gap-3 md:grid-cols-[5rem_9.5rem_9rem_auto] md:items-start md:justify-start">
        {/* min-w-0: without it the longest option text sets the width and the form overflows */}
        <FormField id="chargeCode" label="Charge (from the charge master)" error={err("chargeCode")} className="min-w-0 md:col-span-4">
          <NativeSelect className="w-full" {...fieldAria("chargeCode", err("chargeCode"))} {...register("chargeCode")}>
            <NativeSelectOption value="">Choose…</NativeSelectOption>
            {groups.map(([department, group]) => (
              <NativeSelectOptGroup key={department} label={department}>
                {group?.map((item) => (
                  <NativeSelectOption key={item.chargeCode} value={item.chargeCode}>
                    {item.chargeCode} · {item.description} · {item.procedureCode?.code ?? "no CPT"} · {formatCents(item.unitPriceCents)}
                  </NativeSelectOption>
                ))}
              </NativeSelectOptGroup>
            ))}
          </NativeSelect>
        </FormField>
        {professional && (
          <FormField
            id="renderingProviderId"
            label="Rendering provider (who did the service)"
            error={err("renderingProviderId")}
            className="min-w-0 md:col-span-4"
          >
            <NativeSelect className="w-full" {...fieldAria("renderingProviderId", err("renderingProviderId"))} {...register("renderingProviderId")}>
              {providers.map((p) => (
                <NativeSelectOption key={p.id} value={p.id}>
                  {p.lastName}, {p.firstName} {p.credential} · {p.specialty}
                  {p.id === attendingProviderId ? " (attending)" : ""}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </FormField>
        )}
        <FormField id="quantity" label="Units" error={err("quantity")}>
          <Input inputMode="numeric" {...fieldAria("quantity", err("quantity"))} {...register("quantity")} />
        </FormField>
        <FormField id="serviceDate" label="Service date" error={err("serviceDate")}>
          <Input type="date" min={minDate} max={maxDate} {...fieldAria("serviceDate", err("serviceDate"))} {...register("serviceDate")} />
        </FormField>
        <FormField id="modifiers" label="Modifiers" optional error={err("modifiers")} hint="e.g. 25, LT">
          <Input autoComplete="off" className="uppercase" {...fieldAria("modifiers", err("modifiers"))} {...register("modifiers")} />
        </FormField>
        <Button type="submit" disabled={isSubmitting} className="md:mt-[1.375rem]">
          <Plus aria-hidden />
          {isSubmitting ? "Posting…" : "Post charge"}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        The price is the charge master price in effect on the service date, not today&apos;s price. Hospital lines go on the
        UB-04; doctor lines go on that doctor&apos;s CMS-1500.
      </p>
    </form>
  );
}

export function ReverseChargeButton({ encounterId, chargeId, label }: { encounterId: string; chargeId: string; label: string }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function reverse() {
    startTransition(async () => {
      const result = await reverseChargeAction(encounterId, chargeId);
      if (result.ok) setOpen(false);
      else setError(result.error);
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (setOpen(next), setError(null))}>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive">
          Reverse
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reverse this charge?</DialogTitle>
          <DialogDescription>
            {label}. A reversal line with the opposite amount is posted. The original line stays on the account, marked as reversed.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Keep it</Button>
          </DialogClose>
          <Button variant="destructive" disabled={pending} onClick={reverse}>
            {pending ? "Reversing…" : "Post reversal"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Status ──────────────────────────────────────────

export function CompleteCodingButton({ encounterId, ready }: { encounterId: string; ready: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <div className="grid justify-items-end gap-2">
      <Button
        disabled={!ready || pending}
        onClick={() =>
          startTransition(async () => {
            const result = await completeCodingAction(encounterId);
            setError(result.ok ? null : result.error);
          })
        }
      >
        {pending ? "Completing…" : "Complete coding"}
      </Button>
      {!ready && <p className="text-xs text-muted-foreground">Finish the checklist first.</p>}
      {error && <p className="max-w-xs text-right text-xs text-destructive">{error}</p>}
    </div>
  );
}

export function ReopenCodingButton({ encounterId }: { encounterId: string }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">Reopen coding</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reopen coding?</DialogTitle>
          <DialogDescription>The visit goes back to the coding queue and can&apos;t be billed until it is completed again.</DialogDescription>
        </DialogHeader>
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await reopenCodingAction(encounterId);
                if (result.ok) setOpen(false);
                else setError(result.error);
              })
            }
          >
            {pending ? "Reopening…" : "Reopen"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
