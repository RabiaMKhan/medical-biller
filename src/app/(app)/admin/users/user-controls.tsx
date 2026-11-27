"use client";

import { Copy, Settings2, UserPlus } from "lucide-react";
import { useState, useTransition, type FormEvent } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { ROLE_LABELS, ROLE_NAMES, type RoleName } from "@/lib/permissions";
import {
  createStaffAction,
  deactivateAction,
  endSessionsAction,
  reactivateAction,
  resetMfaAction,
  resetPasswordAction,
  setRoleAction,
  unlockAction,
} from "./actions";

/** Shown once: the admin passes it on; the user must replace it at first sign-in. */
function TempPassword({ value }: { value: string }) {
  return (
    <Alert>
      <AlertDescription className="grid gap-2">
        <span>Give this one-time password to the person in person or by phone. It won&apos;t be shown again; they must change it at first sign-in, then set up MFA.</span>
        <span className="flex items-center gap-2">
          <code className="rounded bg-muted px-2 py-1 font-mono text-sm">{value}</code>
          <Button type="button" variant="ghost" size="sm" onClick={() => navigator.clipboard.writeText(value)} aria-label="Copy the one-time password">
            <Copy aria-hidden />
          </Button>
        </span>
      </AlertDescription>
    </Alert>
  );
}

export function AddStaffButton({ demo }: { demo: boolean }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<RoleName | "">("");
  const [error, setError] = useState<string | null>(null);
  const [tempPassword, setTempPassword] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(async () => {
      const result = await createStaffAction({ name, email, role });
      if (!result.ok) return setError(result.error);
      setError(null);
      setTempPassword(result.data.tempPassword);
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setName("");
          setEmail("");
          setRole("");
          setError(null);
          setTempPassword(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <UserPlus aria-hidden />
          Add staff member
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add a staff member</DialogTitle>
          <DialogDescription>
            One account per person, never shared. They get a one-time password and must set up MFA at first sign-in.
            {demo && " On the public demo, use an email ending in .example."}
          </DialogDescription>
        </DialogHeader>
        {tempPassword ? (
          <div className="grid gap-3">
            <TempPassword value={tempPassword} />
            <DialogFooter>
              <Button onClick={() => setOpen(false)}>Done</Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="grid gap-3">
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <div className="grid gap-1.5">
              <Label htmlFor="staff-name">Full name</Label>
              <Input id="staff-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" required />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="staff-email">Work email</Label>
              <Input id="staff-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" placeholder={demo ? "jane.doe@mapleridge.example" : ""} required />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="staff-role">Role</Label>
              <NativeSelect id="staff-role" value={role} onChange={(e) => setRole(e.target.value as RoleName)} required>
                <NativeSelectOption value="">Choose…</NativeSelectOption>
                {ROLE_NAMES.map((r) => (
                  <NativeSelectOption key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            <DialogFooter>
              <Button type="submit" disabled={pending}>
                {pending ? "Creating…" : "Create account"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

type ManageProps = {
  user: { id: string; name: string; role: string | null; banned: boolean | null; locked: boolean; twoFactorEnabled: boolean | null; activeSessions: number };
};

/** Everything an admin can do to one account, each step audited. */
export function ManageUserButton({ user }: ManageProps) {
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState(user.role ?? "");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tempPassword, setTempPassword] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const run = (done: string, action: () => Promise<{ ok: true; data: unknown } | { ok: false; error: string }>) =>
    startTransition(async () => {
      const result = await action();
      setError(result.ok ? null : result.error);
      setMessage(result.ok ? done : null);
      if (result.ok && result.data && typeof result.data === "object" && "tempPassword" in result.data) setTempPassword(String(result.data.tempPassword));
    });

  return (
    <Dialog open={open} onOpenChange={(next) => (setOpen(next), setError(null), setMessage(null), setTempPassword(null))}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Settings2 aria-hidden />
          Manage
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{user.name}</DialogTitle>
          <DialogDescription>Every change here is written to the audit log with your name.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 text-sm">
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          {message && <p className="text-sm text-emerald-700 dark:text-emerald-300" aria-live="polite">{message}</p>}
          {tempPassword && <TempPassword value={tempPassword} />}

          <div className="grid gap-1.5">
            <Label htmlFor={`role-${user.id}`}>Role</Label>
            <div className="flex gap-2">
              <NativeSelect id={`role-${user.id}`} value={role} onChange={(e) => setRole(e.target.value)}>
                {ROLE_NAMES.map((r) => (
                  <NativeSelectOption key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <Button variant="outline" disabled={pending || role === user.role} onClick={() => run("Role changed.", () => setRoleAction(user.id, role))}>
                Save role
              </Button>
            </div>
          </div>

          <div className="grid gap-2 border-t pt-3">
            <span className="font-medium">Access</span>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" disabled={pending || user.activeSessions === 0} onClick={() => run("All sessions ended.", () => endSessionsAction(user.id))}>
                End all sessions ({user.activeSessions})
              </Button>
              {user.locked && (
                <Button variant="outline" size="sm" disabled={pending} onClick={() => run("Unlocked.", () => unlockAction(user.id))}>
                  Unlock sign-in
                </Button>
              )}
              <Button variant="outline" size="sm" disabled={pending} onClick={() => run("New one-time password made.", () => resetPasswordAction(user.id))}>
                Reset password
              </Button>
              {user.twoFactorEnabled && (
                <Button variant="outline" size="sm" disabled={pending} onClick={() => run("MFA removed. They set it up again at next sign-in.", () => resetMfaAction(user.id))}>
                  Reset MFA (lost phone)
                </Button>
              )}
            </div>
          </div>

          <div className="grid gap-2 border-t pt-3">
            {user.banned ? (
              <Button variant="outline" disabled={pending} onClick={() => run("Account reactivated.", () => reactivateAction(user.id))}>
                Reactivate account
              </Button>
            ) : (
              <>
                <Label htmlFor={`reason-${user.id}`}>Deactivate (left the hospital, changed jobs)</Label>
                <div className="flex gap-2">
                  <Input id={`reason-${user.id}`} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason" maxLength={200} />
                  <Button variant="destructive" disabled={pending || reason.trim().length < 3} onClick={() => run("Deactivated. All sessions ended.", () => deactivateAction(user.id, reason))}>
                    Deactivate
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
