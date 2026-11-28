import { CircleCheck, CircleDashed, Lock, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listStaffAccounts } from "@/lib/data/users";
import { isDemoMode } from "@/lib/demo";
import { formatDateTime } from "@/lib/format";
import { isRoleName, ROLE_LABELS } from "@/lib/permissions";
import { requirePermission } from "@/lib/session";
import { cn } from "@/lib/utils";
import { AddStaffButton, ManageUserButton } from "./user-controls";

export const metadata: Metadata = { title: "Users" };

export default async function UsersPage() {
  const user = await requirePermission({ user: ["list"] });
  const staff = await listStaffAccounts(user);
  const demo = isDemoMode();

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Staff accounts</h1>
          <p className="text-sm text-muted-foreground">
            One account per person. Deactivating someone ends all their sessions at once. Accounts are never deleted, so the audit
            trail always shows who did what.
          </p>
        </div>
        <AddStaffButton demo={demo} />
      </div>

      <div className="min-w-0 overflow-hidden rounded-lg border bg-card shadow-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>MFA</TableHead>
              <TableHead>Last sign-in</TableHead>
              <TableHead className="text-right">Sessions</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {staff.map((s) => (
              <TableRow key={s.id} className={cn(s.banned && "text-muted-foreground")}>
                <TableCell className="font-medium">
                  {s.name}
                  {s.id === user.id && <span className="ml-1 text-xs font-normal text-muted-foreground">(you)</span>}
                  <span className="block text-xs font-normal text-muted-foreground">{s.email}</span>
                </TableCell>
                <TableCell>{s.role && isRoleName(s.role) ? ROLE_LABELS[s.role] : (s.role ?? "None")}</TableCell>
                <TableCell className="text-xs">
                  {s.banned ? (
                    <Badge variant="outline" className="font-normal">Deactivated</Badge>
                  ) : s.locked ? (
                    <Badge variant="outline" className="border-amber-300 bg-amber-50 font-normal text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
                      <Lock aria-hidden />
                      Locked
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="font-normal text-emerald-700 dark:text-emerald-300">Active</Badge>
                  )}
                  {s.passwordChangeRequired && <span className="mt-1 block text-muted-foreground">Must choose a password</span>}
                  {s.banned && s.banReason && <span className="mt-1 block max-w-48 whitespace-normal">{s.banReason}</span>}
                </TableCell>
                <TableCell className="text-xs">
                  {s.twoFactorEnabled ? (
                    <span className="inline-flex items-center gap-1">
                      <ShieldCheck className="size-3.5 text-emerald-600" aria-hidden />
                      On
                    </span>
                  ) : s.demo ? (
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <CircleCheck className="size-3.5" aria-hidden />
                      Exempt (shared demo)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <CircleDashed className="size-3.5" aria-hidden />
                      Set up at next sign-in
                    </span>
                  )}
                </TableCell>
                <TableCell className="text-xs">{s.lastSignIn ? formatDateTime(s.lastSignIn) : <span className="text-muted-foreground">Never</span>}</TableCell>
                <TableCell className="text-right tabular-nums">{s.activeSessions}</TableCell>
                <TableCell className="text-right">
                  {!s.demo && s.id !== user.id ? <ManageUserButton user={s} /> : <span className="text-xs text-muted-foreground">{s.demo ? "Shared demo" : ""}</span>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
