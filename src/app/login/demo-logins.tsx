"use client";

import {
  BookOpenCheck,
  ClipboardList,
  FileText,
  LoaderCircle,
  ShieldCheck,
  TrendingUp,
  UserCog,
  type LucideIcon,
} from "lucide-react";
import { useState, useTransition } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ROLE_DESCRIPTIONS, ROLE_LABELS, ROLE_NAMES, type RoleName } from "@/lib/permissions";
import { signInAsDemo } from "./actions";

const ROLE_ICONS: Record<RoleName, LucideIcon> = {
  patient_access: ClipboardList,
  coder: BookOpenCheck,
  biller: FileText,
  revenue_manager: TrendingUp,
  compliance_auditor: ShieldCheck,
  admin: UserCog,
};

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
        {ROLE_NAMES.map((role) => {
          const busy = activeRole === role && pending;
          const Icon = busy ? LoaderCircle : ROLE_ICONS[role];
          return (
            <button
              key={role}
              type="button"
              disabled={pending}
              onClick={() => signIn(role)}
              className="group flex items-start gap-3 rounded-lg border bg-card p-3 text-left shadow-card transition-colors outline-none hover:border-primary/40 hover:bg-accent/50 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60"
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
                <Icon className={busy ? "size-4 animate-spin" : "size-4"} aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium">{busy ? "Signing in…" : ROLE_LABELS[role]}</span>
                <span className="block text-xs text-muted-foreground">{ROLE_DESCRIPTIONS[role]}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
