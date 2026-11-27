// Staff accounts for the System Admin (UC-19). Account data only: no patient information.
import "server-only";
import { auditUserAction } from "../audit";
import { db } from "../db";
import { isDemoAccount } from "../demo";
import { assertCan, type CurrentUser } from "../session";

export async function listStaffAccounts(user: CurrentUser) {
  assertCan(user, { user: ["list"] });
  const now = new Date();
  const users = await db.user.findMany({
    orderBy: [{ banned: "asc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      banned: true,
      banReason: true,
      lockedUntil: true,
      twoFactorEnabled: true,
      passwordChangeRequired: true,
      createdAt: true,
      sessions: { where: { expiresAt: { gt: now } }, select: { id: true } },
    },
  });
  const lastSignIns = await db.auditLog.groupBy({
    by: ["userId"],
    where: { action: "LOGIN", userId: { in: users.map((u) => u.id) } },
    _max: { occurredAt: true },
  });
  const lastSignIn = new Map(lastSignIns.map((row) => [row.userId, row._max.occurredAt]));
  await auditUserAction(user, { action: "VIEW", entityType: "UserList", details: { resultCount: users.length } });
  return users.map(({ sessions, ...u }) => ({
    ...u,
    activeSessions: sessions.length,
    locked: Boolean(u.lockedUntil && u.lockedUntil > now),
    demo: isDemoAccount(u.email),
    lastSignIn: lastSignIn.get(u.id) ?? null,
  }));
}

export type StaffAccount = Awaited<ReturnType<typeof listStaffAccounts>>[number];
