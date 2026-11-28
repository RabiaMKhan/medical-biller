"use client";

import { Search, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { findPatientByMrnAction } from "./actions";

/** Filter by patient: the MRN goes to the server in a POST, the URL only gets the patient ID. */
export function PatientFilter({ currentMrn }: { currentMrn: string | null }) {
  const router = useRouter();
  const params = useSearchParams();
  const [mrn, setMrn] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const go = (patientId: string | null) => {
    const next = new URLSearchParams(params);
    next.delete("page");
    if (patientId) next.set("patient", patientId);
    else next.delete("patient");
    router.push(`/audit-log?${next}`);
  };

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(async () => {
      const result = await findPatientByMrnAction(mrn);
      if (result.ok) {
        setError(null);
        setMrn("");
        go(result.data.patientId);
      } else setError(result.error);
    });
  }

  if (currentMrn) {
    return (
      <div className="grid gap-1">
        <span className="text-xs font-medium">Patient</span>
        <span className="flex h-9 items-center gap-1 rounded-lg border bg-card px-2 text-sm shadow-xs">
          <span className="font-mono">{currentMrn}</span>
          <button type="button" onClick={() => go(null)} className="rounded p-0.5 hover:bg-muted" aria-label="Clear the patient filter">
            <X className="size-3.5" aria-hidden />
          </button>
        </span>
      </div>
    );
  }
  return (
    <form onSubmit={onSubmit} className="grid gap-1">
      <label htmlFor="audit-mrn" className="text-xs font-medium">
        Patient MRN
      </label>
      <div className="flex gap-1">
        <Input id="audit-mrn" value={mrn} onChange={(e) => setMrn(e.target.value)} placeholder="M1000042" className="w-32 font-mono uppercase" autoComplete="off" aria-invalid={error ? true : undefined} />
        <Button type="submit" size="icon" variant="outline" disabled={pending || mrn.trim() === ""} aria-label="Filter by this patient">
          <Search aria-hidden />
        </Button>
      </div>
      {error && <span className="text-xs text-destructive">{error}</span>}
    </form>
  );
}
