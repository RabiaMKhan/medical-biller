"use client";

import { Check, FilePen, Gavel, MessageSquarePlus, Scissors, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { formatCents } from "@/lib/money";
import { WRITE_OFF_REASONS, type WriteOffReason } from "@/lib/payments/codes";
import {
  addClaimNoteAction,
  appealClaimAction,
  createReplacementAction,
  decideWriteOffAction,
  discardReplacementAction,
  requestWriteOffAction,
  setLineCodesAction,
} from "./actions";

function ErrorAlert({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <Alert variant="destructive">
      <AlertDescription>{error}</AlertDescription>
    </Alert>
  );
}

/** A dialog with a form: the body, a submit button, and the server's error. */
function FormDialog({
  trigger,
  title,
  description,
  submitLabel,
  onSubmit,
  children,
}: {
  trigger: ReactNode;
  title: string;
  description: ReactNode;
  submitLabel: string;
  onSubmit: () => Promise<string | null>;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function handle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(async () => {
      const problem = await onSubmit();
      if (problem) setError(problem);
      else setOpen(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (setOpen(next), setError(null))}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <form onSubmit={handle} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {children}
          <ErrorAlert error={error} />
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AppealButton({ claimId, claimNumber }: { claimId: string; claimNumber: string }) {
  const [reason, setReason] = useState("");
  return (
    <FormDialog
      trigger={
        <Button variant="outline">
          <Gavel aria-hidden />
          Appeal
        </Button>
      }
      title={`Appeal ${claimNumber}`}
      description="Use an appeal when the claim was right and the payer was wrong (for example medical necessity). Coding mistakes need a corrected claim instead."
      submitLabel="Send appeal"
      onSubmit={async () => {
        const result = await appealClaimAction(claimId, reason);
        return result.ok ? null : result.error;
      }}
    >
      <div className="grid gap-1.5">
        <Label htmlFor="appeal-reason">Why the payer should pay (sent with the medical records)</Label>
        <Textarea id="appeal-reason" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={2000} required />
        <p className="text-xs text-muted-foreground">20 characters or more. Don&apos;t paste the full record here.</p>
      </div>
    </FormDialog>
  );
}

export function CorrectClaimButton({ claimId }: { claimId: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <span className="inline-grid gap-1">
      <Button
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await createReplacementAction(claimId);
            if (result.ok) router.push(`/claims/${result.data.claimId}`);
            else setError(result.error);
          })
        }
      >
        <FilePen aria-hidden />
        {pending ? "Starting…" : "Correct and resubmit"}
      </Button>
      {error && <span className="max-w-64 text-xs text-destructive">{error}</span>}
    </span>
  );
}

export function DiscardReplacementButton({ claimId }: { claimId: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <span className="inline-grid gap-1">
      <Button
        variant="ghost"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await discardReplacementAction(claimId);
            if (result.ok) router.push(`/claims/${result.data.originalId}`);
            else setError(result.error);
          })
        }
      >
        <Trash2 aria-hidden />
        {pending ? "Discarding…" : "Discard replacement"}
      </Button>
      {error && <span className="text-xs text-destructive">{error}</span>}
    </span>
  );
}

export function WriteOffButton({ claimId, openCents, limitCents }: { claimId: string; openCents: number; limitCents: number }) {
  const [amount, setAmount] = useState((openCents / 100).toFixed(2));
  const [reasonCode, setReasonCode] = useState<WriteOffReason | "">("");
  const [note, setNote] = useState("");
  return (
    <FormDialog
      trigger={
        <Button variant="outline">
          <Scissors aria-hidden />
          Write off
        </Button>
      }
      title="Write off an open denial"
      description={`Up to ${formatCents(limitCents)} posts now. A larger amount waits for a Revenue Cycle Manager (someone other than you).`}
      submitLabel="Write off"
      onSubmit={async () => {
        const result = await requestWriteOffAction({ claimId, amount, reasonCode, note });
        return result.ok ? null : result.error;
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="writeoff-amount">Amount (open: {formatCents(openCents)})</Label>
          <Input id="writeoff-amount" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} required />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="writeoff-reason">Reason</Label>
          <NativeSelect id="writeoff-reason" value={reasonCode} onChange={(event) => setReasonCode(event.target.value as WriteOffReason)} required>
            <NativeSelectOption value="">Choose…</NativeSelectOption>
            {(Object.keys(WRITE_OFF_REASONS) as WriteOffReason[]).map((code) => (
              <NativeSelectOption key={code} value={code}>
                {WRITE_OFF_REASONS[code]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="writeoff-note">Note</Label>
        <Textarea id="writeoff-note" value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} required className="min-h-16" />
      </div>
    </FormDialog>
  );
}

export function DecideWriteOffButtons({ requestId }: { requestId: string }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const decide = (approve: boolean) =>
    startTransition(async () => {
      const result = await decideWriteOffAction(requestId, approve, note);
      setError(result.ok ? null : result.error);
    });
  return (
    <div className="grid gap-1.5">
      <Input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Note (needed to reject)" aria-label="Decision note" className="h-7 text-xs" maxLength={500} />
      <div className="flex gap-1.5">
        <Button size="sm" disabled={pending} onClick={() => decide(true)}>
          <Check aria-hidden />
          Approve
        </Button>
        <Button size="sm" variant="outline" disabled={pending} onClick={() => decide(false)}>
          <X aria-hidden />
          Reject
        </Button>
      </div>
      {error && <p className="max-w-60 text-xs text-destructive">{error}</p>}
    </div>
  );
}

export function AddNoteForm({ claimId }: { claimId: string }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(async () => {
      const result = await addClaimNoteAction(claimId, note);
      if (result.ok) setNote("");
      setError(result.ok ? null : result.error);
    });
  }
  return (
    <form onSubmit={onSubmit} className="grid gap-1.5">
      <Label htmlFor="claim-note">Add a follow-up note</Label>
      <Textarea id="claim-note" value={note} onChange={(event) => setNote(event.target.value)} maxLength={2000} className="min-h-14" placeholder="Called the payer, reference number…" />
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" variant="outline" disabled={pending || note.trim().length < 3}>
          <MessageSquarePlus aria-hidden />
          {pending ? "Saving…" : "Add note"}
        </Button>
        {error && <span className="text-xs text-destructive">{error}</span>}
      </div>
    </form>
  );
}

/** Replacement claims only: correct a line's CPT/HCPCS code and modifiers. */
export function LineCodesForm({ claimId, lineNumber, code, modifiers }: { claimId: string; lineNumber: number; code: string | null; modifiers: string[] }) {
  const [codeValue, setCodeValue] = useState(code ?? "");
  const [modifierValue, setModifierValue] = useState(modifiers.join(" "));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const normalized = modifierValue.trim().toUpperCase().split(/[\s,]+/).filter(Boolean).join(" ");
  const changed = codeValue.trim().toUpperCase() !== (code ?? "") || normalized !== modifiers.join(" ");
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(async () => {
      const result = await setLineCodesAction(claimId, lineNumber, codeValue, modifierValue);
      setError(result.ok ? null : result.error);
    });
  }
  return (
    <form onSubmit={onSubmit} className="grid gap-1">
      <div className="flex items-center gap-1">
        <Input
          value={codeValue}
          onChange={(event) => setCodeValue(event.target.value)}
          aria-label={`CPT/HCPCS for line ${lineNumber}`}
          className="h-7 w-20 font-mono text-xs uppercase"
          autoComplete="off"
          maxLength={5}
        />
        <Input
          value={modifierValue}
          onChange={(event) => setModifierValue(event.target.value)}
          aria-label={`Modifiers for line ${lineNumber}`}
          placeholder="Modifiers"
          className="h-7 w-24 font-mono text-xs uppercase"
          autoComplete="off"
          aria-invalid={error ? true : undefined}
        />
        {changed && (
          <Button type="submit" size="sm" variant="outline" disabled={pending} className="h-7">
            {pending ? "…" : "Save"}
          </Button>
        )}
      </div>
      {error && <p className="max-w-56 whitespace-normal text-xs text-destructive">{error}</p>}
    </form>
  );
}
