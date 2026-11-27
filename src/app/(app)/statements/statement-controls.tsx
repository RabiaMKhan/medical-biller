"use client";

import { Banknote, FileStack, Receipt, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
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
import { formatCents } from "@/lib/money";
import { PAYMENT_METHOD_LABELS } from "@/lib/patient-billing/rules";
import { billSelfPayAction, createStatementAction, postPatientPaymentAction, runStatementCycleAction } from "./actions";

type Method = keyof typeof PAYMENT_METHOD_LABELS;

/** Post a patient payment: the server applies it to the oldest visits first. */
export function PostPaymentButton({ patientId, owedCents, today, size = "default" }: { patientId: string; owedCents: number; today: string; size?: "default" | "sm" }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<Method | "">("");
  const [reference, setReference] = useState("");
  const [receivedOn, setReceivedOn] = useState(today);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(async () => {
      const result = await postPatientPaymentAction({ patientId, amount, method, reference, receivedOn });
      if (!result.ok) return setError(result.error);
      setOpen(false);
      setDone(`Receipt ${result.data.receiptNumber} posted to ${result.data.visits} visit${result.data.visits === 1 ? "" : "s"}.`);
      setAmount("");
      setReference("");
    });
  }

  return (
    <span className="inline-grid gap-1">
      <Dialog open={open} onOpenChange={(next) => (setOpen(next), setError(null))}>
        <DialogTrigger asChild>
          <Button variant="outline" size={size} disabled={owedCents <= 0}>
            <Banknote aria-hidden />
            Post payment
          </Button>
        </DialogTrigger>
        <DialogContent>
          <form onSubmit={onSubmit} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Post a patient payment</DialogTitle>
              <DialogDescription>
                The patient owes {formatCents(owedCents)}. The payment is applied to the oldest visits first, and a receipt number is
                given.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="pay-amount">Amount</Label>
                <Input id="pay-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="25.00" required />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="pay-method">Paid by</Label>
                <NativeSelect id="pay-method" value={method} onChange={(e) => setMethod(e.target.value as Method)} required>
                  <NativeSelectOption value="">Choose…</NativeSelectOption>
                  {(Object.keys(PAYMENT_METHOD_LABELS) as Method[]).map((m) => (
                    <NativeSelectOption key={m} value={m}>
                      {PAYMENT_METHOD_LABELS[m]}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="pay-reference">{method === "CHECK" ? "Check number" : "Reference (optional)"}</Label>
                <Input id="pay-reference" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={40} autoComplete="off" />
                <p className="text-xs text-muted-foreground">Never a card number: use the authorization code.</p>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="pay-date">Received on</Label>
                <Input id="pay-date" type="date" value={receivedOn} max={today} onChange={(e) => setReceivedOn(e.target.value)} required />
              </div>
            </div>
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline">
                  Cancel
                </Button>
              </DialogClose>
              <Button type="submit" disabled={pending}>
                {pending ? "Posting…" : "Post payment"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {done && <span className="text-xs text-muted-foreground" aria-live="polite">{done}</span>}
    </span>
  );
}

/**
 * Make one statement. On the statements queue the patient leaves the "due" list at once,
 * so `showSent` opens the sent list (newest first, with the PDF link) instead.
 */
export function CreateStatementButton({ patientId, size = "default", showSent = false }: { patientId: string; size?: "default" | "sm"; showSent?: boolean }) {
  const router = useRouter();
  const [message, setMessage] = useState<{ text: string; href?: string } | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <span className="inline-grid gap-1">
      <Button
        variant="outline"
        size={size}
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await createStatementAction(patientId);
            if (result.ok && showSent) return router.push("/statements?view=sent");
            setMessage(result.ok ? { text: "Statement ready:", href: `/statements/${result.data.statementId}/pdf` } : { text: result.error });
          })
        }
      >
        <Receipt aria-hidden />
        {pending ? "Making…" : "Statement"}
      </Button>
      {message && (
        <span className="text-xs text-muted-foreground" aria-live="polite">
          {message.text}{" "}
          {message.href && (
            <a href={message.href} target="_blank" rel="noopener" className="underline">
              open PDF
            </a>
          )}
        </span>
      )}
    </span>
  );
}

export function RunStatementCycleButton({ due }: { due: number }) {
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <div className="grid justify-items-end gap-1">
      <Button
        disabled={pending || due === 0}
        onClick={() =>
          startTransition(async () => {
            const result = await runStatementCycleAction();
            setMessage(result.ok ? `${result.data.created} statements made.` : result.error);
          })
        }
      >
        <FileStack aria-hidden />
        {pending ? "Making statements…" : `Send all due (${Math.min(due, 200)})`}
      </Button>
      {message && <p className="text-xs text-muted-foreground" aria-live="polite">{message}</p>}
    </div>
  );
}

/** Ready to bill: a visit with no insurance is billed to the patient. */
export function BillPatientButton({ encounterId }: { encounterId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <div className="grid justify-items-end gap-1">
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await billSelfPayAction(encounterId);
            setError(result.ok ? null : result.error);
          })
        }
      >
        <UserRound aria-hidden />
        {pending ? "Billing…" : "Bill patient"}
      </Button>
      {error && <p className="max-w-56 text-right text-xs text-destructive">{error}</p>}
    </div>
  );
}
