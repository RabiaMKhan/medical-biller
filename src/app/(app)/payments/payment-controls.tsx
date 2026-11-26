"use client";

import { CircleSlash, Link2, PlayCircle, Upload } from "lucide-react";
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
import { importRemittanceAction, matchRemittanceClaimAction, resolveRemittanceClaimAction, runMockPayerAction } from "./actions";

/** UC-12: upload an 835 file. Opens the remittance after it posts. */
export function ImportRemittanceButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      const result = await importRemittanceAction(formData);
      if (result.ok) {
        setOpen(false);
        router.push(`/payments/${result.data.remittanceId}`);
      } else setError(result.error);
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (setOpen(next), setError(null))}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Upload aria-hidden />
          Import 835
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={onSubmit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Import an 835 remittance</DialogTitle>
            <DialogDescription>
              The file is checked (envelope and balancing) before anything posts. Claims that match post to the ledger;
              the rest wait in &quot;Needs matching&quot;.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="file-835">835 file (.835, .x12 or .txt, 900 KB at most)</Label>
            <Input id="file-835" name="file" type="file" accept=".835,.x12,.txt,.edi,text/plain" required />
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
              {pending ? "Importing…" : "Import and post"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Demo only: ask the mock payer for acknowledgements and 835s. */
export function RunMockPayerButton({ waiting }: { waiting: number }) {
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <div className="grid justify-items-end gap-1">
      <Button
        disabled={pending || waiting === 0}
        onClick={() =>
          startTransition(async () => {
            const result = await runMockPayerAction();
            if (!result.ok) {
              setError(result.error);
              setMessage(null);
              return;
            }
            const s = result.data;
            setError(null);
            setMessage(
              [
                s.accepted > 0 && `${s.accepted} accepted (277CA)`,
                s.held > 0 && `${s.held} still in process`,
                s.files > 0 && `${s.files} 835 file${s.files === 1 ? "" : "s"}: ${s.posted} posted${s.unmatched ? `, ${s.unmatched} need matching` : ""}`,
                s.appealsUpheld > 0 && `${s.appealsUpheld} appeal${s.appealsUpheld === 1 ? "" : "s"} upheld`,
              ]
                .filter(Boolean)
                .join(" · ") || "Nothing new from the payers.",
            );
          })
        }
      >
        <PlayCircle aria-hidden />
        {pending ? "Asking payers…" : "Get payer responses (demo)"}
      </Button>
      {message && <p className="max-w-md text-right text-xs text-muted-foreground" aria-live="polite">{message}</p>}
      {error && <p className="max-w-md text-right text-xs text-destructive">{error}</p>}
    </div>
  );
}

/** UC-13: a person tells the system which claim an unmatched 835 line belongs to. */
export function MatchClaimForm({ remittanceClaimId }: { remittanceClaimId: string }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(async () => {
      const result = await matchRemittanceClaimAction(remittanceClaimId, value);
      if (!result.ok) setError(result.error);
      else if (result.data.result !== "POSTED") setError("Matched, but it needs a person: see the problem column.");
      else setError(null);
    });
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-1">
      <div className="flex gap-1.5">
        <Input
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="CLM000000000"
          aria-label="Claim number to match"
          className="h-7 w-36 font-mono text-xs uppercase"
          autoComplete="off"
          aria-invalid={error ? true : undefined}
        />
        <Button type="submit" size="sm" variant="outline" disabled={pending || value.trim() === ""}>
          <Link2 aria-hidden />
          {pending ? "Posting…" : "Match"}
        </Button>
      </div>
      {error && <p className="max-w-60 text-xs text-destructive">{error}</p>}
    </form>
  );
}

/** Close an unmatched or exception line without posting (it stays on file with the reason). */
export function ResolveLineForm({ remittanceClaimId }: { remittanceClaimId: string }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(async () => {
      const result = await resolveRemittanceClaimAction(remittanceClaimId, note);
      setError(result.ok ? null : result.error);
    });
  }
  return (
    <form onSubmit={onSubmit} className="grid gap-1">
      <div className="flex gap-1.5">
        <Input
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Why (e.g. duplicate)"
          aria-label="Reason for closing without posting"
          className="h-7 w-40 text-xs"
          maxLength={500}
        />
        <Button type="submit" size="sm" variant="ghost" disabled={pending || note.trim().length < 5}>
          <CircleSlash aria-hidden />
          {pending ? "Closing…" : "Close"}
        </Button>
      </div>
      {error && <p className="max-w-60 whitespace-normal text-xs text-destructive">{error}</p>}
    </form>
  );
}
