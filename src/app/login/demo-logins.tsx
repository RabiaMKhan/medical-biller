"use client";

import { useState, useTransition } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ROLE_DESCRIPTIONS, ROLE_LABELS, ROLE_NAMES, type RoleName } from "@/lib/permissions";
import { signInAsDemo } from "./actions";

export function DemoLogins() {
  const [pending, startTransition] = useTransition();
  const [activeRole, setActiveRole] = useState<RoleName | null>(null);
  const [error, setError] = useState<string | null>(null);

  function signIn(role: RoleName) {
    setError(null);
    setActiveRole(role);
    startTransition(async () => {
      const result = await signInAsDemo(role);
      if (result?.error) {
        setError(result.error);
        setActiveRole(null);
      }
    });
  }

  return (
    <div className="grid gap-3">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        {ROLE_NAMES.map((role) => (
          <button
            key={role}
            type="button"
            disabled={pending}
            onClick={() => signIn(role)}
            className="rounded-lg border bg-card p-3 text-left transition-colors hover:border-primary/40 hover:bg-muted disabled:opacity-60"
          >
            <span className="block text-sm font-medium">
              {activeRole === role && pending ? "Signing in…" : ROLE_LABELS[role]}
            </span>
            <span className="block text-xs text-muted-foreground">{ROLE_DESCRIPTIONS[role]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
