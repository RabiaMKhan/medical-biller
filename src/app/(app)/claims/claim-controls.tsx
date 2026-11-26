"use client";

import { FileOutput, RefreshCw, Send, Undo2 } from "lucide-react";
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
import {
  buildClaimsAction,
  returnToCodingAction,
  scrubClaimAction,
  setPriorAuthAction,
  submitAllReadyAction,
  submitClaimsAction,
} from "./actions";

/** Ready-to-bill row: build the claims, then open the first one to review the scrub. */
export function BuildClaimsButton({ encounterId, disabled }: { encounterId: string; disabled?: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <div className="grid justify-items-end gap-1">
      <Button
        size="sm"
        disabled={disabled || pending}
        onClick={() =>
          startTransition(async () => {
            const result = await buildClaimsAction(encounterId);
            if (result.ok) router.push(`/claims/${result.data.claimIds[0]}`);
            else setError(result.error);
          })
        }
      >
        <FileOutput aria-hidden />
        {pending ? "Building…" : "Build claims"}
      </Button>
      {error && <p className="max-w-56 text-right text-xs text-destructive">{error}</p>}
    </div>
  );
}

export function ScrubButton({ claimId }: { claimId: string }) {
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <span className="inline-flex items-center gap-2">
      <Button
        variant="outline"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await scrubClaimAction(claimId);
            setMessage(result.ok ? `${result.data.errors} errors, ${result.data.warnings} warnings` : result.error);
          })
        }
      >
        <RefreshCw aria-hidden className={pending ? "animate-spin" : undefined} />
        {pending ? "Scrubbing…" : "Scrub again"}
      </Button>
      {message && <span className="text-xs text-muted-foreground" aria-live="polite">{message}</span>}
    </span>
  );
}

export function PriorAuthForm({ claimId, current }: { claimId: string; current: string | null }) {
  const [value, setValue] = useState(current ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(async () => {
      const result = await setPriorAuthAction(claimId, value);
      setError(result.ok ? null : result.error);
    });
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-1.5">
      <label htmlFor="prior-auth" className="text-sm font-medium">
        Prior authorization number (UB-04 FL 63 / CMS-1500 item 23)
      </label>
      <div className="flex gap-2">
        <Input
          id="prior-auth"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          className="max-w-56 font-mono uppercase"
          autoComplete="off"
          aria-invalid={error ? true : undefined}
        />
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Saving…" : "Save and scrub"}
        </Button>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </form>
  );
}

export function SubmitClaimButton({ claimId, claimNumber }: { claimId: string; claimNumber: string }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Send aria-hidden />
          Submit claim
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Submit {claimNumber}?</DialogTitle>
          <DialogDescription>
            The claim goes into an X12 837 file for the clearinghouse (a demo clearinghouse here). After this it can&apos;t be
            changed: corrections go out as a replacement claim.
          </DialogDescription>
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
                const result = await submitClaimsAction([claimId]);
                if (result.ok) setOpen(false);
                else setError(result.error);
              })
            }
          >
            {pending ? "Submitting…" : "Submit"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SubmitAllButton({ count }: { count: number }) {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex items-center gap-3">
      {result && <p className="text-sm text-muted-foreground" aria-live="polite">{result}</p>}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button disabled={count === 0}>
            <Send aria-hidden />
            Submit all ready ({Math.min(count, 200)})
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Submit {Math.min(count, 200)} claims?</DialogTitle>
            <DialogDescription>
              Facility claims go in one 837I file and doctor claims in one 837P file. Up to 200 claims at a time.
            </DialogDescription>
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
                  const outcome = await submitAllReadyAction();
                  if (outcome.ok) {
                    setOpen(false);
                    setResult(`Submitted ${outcome.data.claims} claims in ${outcome.data.files} files.`);
                  } else setError(outcome.error);
                })
              }
            >
              {pending ? "Submitting…" : "Submit"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function ReturnToCodingButton({ encounterId }: { encounterId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost">
          <Undo2 aria-hidden />
          Return to coding
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Send this visit back to coding?</DialogTitle>
          <DialogDescription>
            Use this when the codes or charges are wrong. The unsubmitted claims for this visit are removed, and the visit
            goes back to the coding queue. New claims are built after it is coded again.
          </DialogDescription>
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
            variant="destructive"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await returnToCodingAction(encounterId);
                if (result.ok) router.push(`/encounters/${encounterId}`);
                else setError(result.error);
              })
            }
          >
            {pending ? "Returning…" : "Return to coding"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
