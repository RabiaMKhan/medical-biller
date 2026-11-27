"use client";

import { Pencil } from "lucide-react";
import { useState, useTransition, type FormEvent } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { updatePayerAction } from "./actions";

type Payer = { id: string; name: string; timelyFilingDays: number; requiresPriorAuth: boolean; active: boolean };

export function EditPayerButton({ payer }: { payer: Payer }) {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState(String(payer.timelyFilingDays));
  const [priorAuth, setPriorAuth] = useState(payer.requiresPriorAuth);
  const [active, setActive] = useState(payer.active);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(async () => {
      const result = await updatePayerAction({ id: payer.id, timelyFilingDays: days, requiresPriorAuth: priorAuth, active });
      if (result.ok) setOpen(false);
      else setError(result.error);
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (setOpen(next), setError(null))}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Pencil aria-hidden />
          Edit
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={onSubmit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{payer.name}</DialogTitle>
            <DialogDescription>The claim scrubber uses these rules from the next scrub. The change is audited.</DialogDescription>
          </DialogHeader>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="filing-days">Timely filing limit (days from the date of service)</Label>
            <Input id="filing-days" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} className="w-32" required />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={priorAuth} onChange={(e) => setPriorAuth(e.target.checked)} className="size-4" />
            Needs prior authorization for scheduled advanced imaging (CT, MRI)
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="size-4" />
            Active (can be chosen for new coverage)
          </label>
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
