import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { auth } from "./auth";
import { db } from "./db";
import { can, isRoleName, type PermissionRequest, type RoleName } from "./permissions";

/** Even an active session ends after 12 hours (one shift). */
const ABSOLUTE_SESSION_LIMIT_MS = 12 * 60 * 60 * 1000;

export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  role: RoleName;
  sessionId: string;
  sessionCreatedAt: Date;
};

/**
 * Data access layer entry point: the signed-in staff member, or null.
 * Cached per request, so many components can call it with one DB read.
 *
 * Page renders read the session without refreshing it. The session is
 * extended by the client's activity ping (see IdleTimer), so idle time
 * is measured from the user's real activity.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await auth.api.getSession({
    headers: await headers(),
    query: { disableRefresh: true },
  });
  if (!session) return null;

  const createdAt = new Date(session.session.createdAt);
  if (Date.now() - createdAt.getTime() > ABSOLUTE_SESSION_LIMIT_MS) {
    await db.session.deleteMany({ where: { id: session.session.id } });
    return null;
  }

  const role = session.user.role;
  if (!isRoleName(role) || session.user.banned) return null;

  return {
    id: session.user.id,
    name: session.user.name,
    email: session.user.email,
    role,
    sessionId: session.session.id,
    sessionCreatedAt: createdAt,
  };
});

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/** Use at the top of every page, server action and route handler that touches data. */
export async function requirePermission(request: PermissionRequest): Promise<CurrentUser> {
  const user = await requireUser();
  if (!can(user.role, request)) redirect("/forbidden");
  return user;
}

/**
 * Second line of defence, used inside the data layer. It throws instead of
 * redirecting, so even a page that forgot requirePermission() can't read the data.
 */
export function assertCan(user: CurrentUser, request: PermissionRequest): void {
  if (!can(user.role, request)) throw new Error("Forbidden: this role does not have the required permission");
}
