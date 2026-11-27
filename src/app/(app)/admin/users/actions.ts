"use server";
// UC-19 staff account management. Role changes, deactivation and session revokes go through
// Better Auth's admin API (its permission check + our hooks: audit, demo and self protection).
// Unlock and MFA reset touch our own columns, so they repeat those guards here.
import { isAPIError } from "better-auth/api";
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { actionError, type ActionResult } from "@/lib/action-result";
import { recordAudit, requestMeta } from "@/lib/audit";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { isDemoAccount, isDemoMode, isReservedExampleEmail } from "@/lib/demo";
import { ROLE_NAMES, type RoleName } from "@/lib/permissions";
import { requirePermission, type CurrentUser } from "@/lib/session";
import { generateTempPassword } from "@/lib/users/temp-password";

const userId = z.string().min(1).max(64);
const role = z.enum(ROLE_NAMES as [RoleName, ...RoleName[]], "Choose a role");
const failure = (error: unknown, fallback: string) => actionError(isAPIError(error) ? (error.message ?? fallback) : fallback);

/** Refuse changes to the shared demo accounts and to yourself, and keep at least one active admin. */
async function checkTarget(admin: CurrentUser, targetId: string, options: { removesAdmin?: boolean } = {}) {
  const target = await db.user.findUnique({ where: { id: targetId }, select: { id: true, email: true, role: true, banned: true } });
  if (!target) return "Account not found.";
  if (isDemoAccount(target.email)) return "Shared demo accounts can't be changed on the public demo. Create your own staff account to try this.";
  if (target.id === admin.id) return "You can't do this to your own account. Ask another administrator.";
  if (options.removesAdmin && target.role === "admin" && !target.banned) {
    const activeAdmins = await db.user.count({ where: { role: "admin", banned: { not: true } } });
    if (activeAdmins <= 1) return "This is the last active System Admin. Make someone else an admin first.";
  }
  return null;
}

async function auditAdmin(admin: CurrentUser, targetId: string, operation: string) {
  await recordAudit({
    action: "USER_ADMIN",
    userId: admin.id,
    userName: admin.name,
    userRole: admin.role,
    entityType: "User",
    entityId: targetId,
    details: { operation, outcome: "success" },
    ...requestMeta(await headers()),
  });
}

const createSchema = z.object({
  name: z.string().trim().min(2, "Enter the full name").max(80),
  email: z.email("Enter a valid work email").trim().toLowerCase().max(120),
  role,
});

/** Add a staff member. Returns a one-time password the admin hands over; the user must change it. */
export async function createStaffAction(input: unknown): Promise<ActionResult<{ tempPassword: string }>> {
  await requirePermission({ user: ["create"] });
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return actionError(parsed.error.issues[0]?.message ?? "Check the form.");
  if (isDemoMode() && !isReservedExampleEmail(parsed.data.email)) {
    return actionError("On the public demo, use an address ending in .example (for example jane.doe@mapleridge.example), so no real email is stored.");
  }
  const tempPassword = generateTempPassword();
  try {
    await auth.api.createUser({
      body: { name: parsed.data.name, email: parsed.data.email, password: tempPassword, role: parsed.data.role, data: { passwordChangeRequired: true } },
      headers: await headers(),
    });
  } catch (error) {
    return failure(error, "Couldn't create the account.");
  }
  refresh();
  return { ok: true, data: { tempPassword } };
}

export async function setRoleAction(id: unknown, newRole: unknown): Promise<ActionResult> {
  const admin = await requirePermission({ user: ["set-role"] });
  const parsed = z.object({ id: userId, role }).safeParse({ id, role: newRole });
  if (!parsed.success) return actionError("Choose a role.");
  const problem = await checkTarget(admin, parsed.data.id, { removesAdmin: parsed.data.role !== "admin" });
  if (problem) return actionError(problem);
  try {
    await auth.api.setRole({ body: { userId: parsed.data.id, role: parsed.data.role }, headers: await headers() });
  } catch (error) {
    return failure(error, "Couldn't change the role.");
  }
  refresh();
  return { ok: true, data: null };
}

/** Deactivate: the account can't sign in and every session it has ends at once. */
export async function deactivateAction(id: unknown, reason: unknown): Promise<ActionResult> {
  const admin = await requirePermission({ user: ["ban"] });
  const parsed = z.object({ id: userId, reason: z.string().trim().min(3, "Give a short reason").max(200) }).safeParse({ id, reason });
  if (!parsed.success) return actionError(parsed.error.issues[0]?.message ?? "Give a short reason.");
  const problem = await checkTarget(admin, parsed.data.id, { removesAdmin: true });
  if (problem) return actionError(problem);
  try {
    await auth.api.banUser({ body: { userId: parsed.data.id, banReason: parsed.data.reason }, headers: await headers() });
  } catch (error) {
    return failure(error, "Couldn't deactivate the account.");
  }
  refresh();
  return { ok: true, data: null };
}

export async function reactivateAction(id: unknown): Promise<ActionResult> {
  const admin = await requirePermission({ user: ["ban"] });
  const parsed = userId.safeParse(id);
  if (!parsed.success) return actionError("Account not found.");
  const problem = await checkTarget(admin, parsed.data);
  if (problem) return actionError(problem);
  try {
    await auth.api.unbanUser({ body: { userId: parsed.data }, headers: await headers() });
  } catch (error) {
    return failure(error, "Couldn't reactivate the account.");
  }
  refresh();
  return { ok: true, data: null };
}

/** End every session the user has, everywhere (lost laptop, suspicious activity). */
export async function endSessionsAction(id: unknown): Promise<ActionResult> {
  const admin = await requirePermission({ session: ["revoke"] });
  const parsed = userId.safeParse(id);
  if (!parsed.success) return actionError("Account not found.");
  const problem = await checkTarget(admin, parsed.data);
  if (problem) return actionError(problem);
  try {
    await auth.api.revokeUserSessions({ body: { userId: parsed.data }, headers: await headers() });
  } catch (error) {
    return failure(error, "Couldn't end the sessions.");
  }
  refresh();
  return { ok: true, data: null };
}

/** Clear a lockout after the admin has checked the person is who they say. */
export async function unlockAction(id: unknown): Promise<ActionResult> {
  const admin = await requirePermission({ user: ["ban"] });
  const parsed = userId.safeParse(id);
  if (!parsed.success) return actionError("Account not found.");
  const problem = await checkTarget(admin, parsed.data);
  if (problem) return actionError(problem);
  await db.$transaction([
    db.user.update({ where: { id: parsed.data }, data: { failedLoginCount: 0, lockedUntil: null } }),
    db.twoFactor.updateMany({ where: { userId: parsed.data }, data: { failedVerificationCount: 0, lockedUntil: null } }),
  ]);
  await auditAdmin(admin, parsed.data, "unlock");
  refresh();
  return { ok: true, data: null };
}

/** Lost phone: remove MFA and end the user's sessions. They must set MFA up again at next sign-in. */
export async function resetMfaAction(id: unknown): Promise<ActionResult> {
  const admin = await requirePermission({ user: ["update"] });
  const parsed = userId.safeParse(id);
  if (!parsed.success) return actionError("Account not found.");
  const problem = await checkTarget(admin, parsed.data);
  if (problem) return actionError(problem);
  await db.$transaction([
    db.twoFactor.deleteMany({ where: { userId: parsed.data } }),
    db.user.update({ where: { id: parsed.data }, data: { twoFactorEnabled: false } }),
    db.session.deleteMany({ where: { userId: parsed.data } }),
  ]);
  await auditAdmin(admin, parsed.data, "reset-mfa");
  refresh();
  return { ok: true, data: null };
}

/** Forgotten password: a new one-time password; the user must change it at next sign-in. */
export async function resetPasswordAction(id: unknown): Promise<ActionResult<{ tempPassword: string }>> {
  const admin = await requirePermission({ user: ["set-password"] });
  const parsed = userId.safeParse(id);
  if (!parsed.success) return actionError("Account not found.");
  const problem = await checkTarget(admin, parsed.data);
  if (problem) return actionError(problem);
  const tempPassword = generateTempPassword();
  try {
    await auth.api.setUserPassword({ body: { userId: parsed.data, newPassword: tempPassword }, headers: await headers() });
  } catch (error) {
    return failure(error, "Couldn't reset the password.");
  }
  await db.$transaction([
    db.user.update({ where: { id: parsed.data }, data: { passwordChangeRequired: true } }),
    db.session.deleteMany({ where: { userId: parsed.data } }),
  ]);
  refresh();
  return { ok: true, data: { tempPassword } };
}
