import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthMiddleware, getSessionFromCtx, isAPIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { admin } from "better-auth/plugins/admin";
import { recordAudit, requestMeta } from "./audit";
import { db } from "./db";
import { isDemoAccount } from "./demo";
import { ac, roles } from "./permissions";

/** Session ends after 15 minutes without activity (HIPAA "automatic logoff"). */
export const IDLE_TIMEOUT_SECONDS = 15 * 60;
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MINUTES = 15;

export const auth = betterAuth({
  appName: "Medical Biller",
  database: prismaAdapter(db, { provider: "postgresql" }),

  emailAndPassword: {
    enabled: true,
    disableSignUp: true, // staff accounts are created by a System Admin only
    minPasswordLength: 12,
  },

  // Server-side sessions stored in Postgres, so an admin can revoke them instantly.
  // Every request older than `updateAge` pushes the expiry forward again,
  // which turns `expiresIn` into an idle timeout.
  session: {
    expiresIn: IDLE_TIMEOUT_SECONDS,
    updateAge: 60,
    freshAge: 5 * 60, // sensitive actions need a sign-in from the last 5 minutes
  },

  rateLimit: {
    enabled: true,
    storage: "database", // works across serverless instances and restarts
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: 10 },
    },
  },

  plugins: [
    admin({ ac, roles, defaultRole: "patient_access", adminRoles: ["admin"] }),
    nextCookies(), // must stay last: lets server actions set the session cookie
  ],

  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path === "/sign-in/email") {
        const email = String(ctx.body?.email ?? "").trim().toLowerCase();
        const user = await db.user.findUnique({
          where: { email },
          select: { id: true, name: true, role: true, lockedUntil: true },
        });
        if (user?.lockedUntil && user.lockedUntil > new Date()) {
          await recordAudit({
            action: "LOGIN_FAILED",
            userId: user.id,
            userName: user.name,
            userRole: user.role,
            details: { reason: "account_locked" },
            ...requestMeta(ctx.headers),
          });
          throw new APIError("FORBIDDEN", {
            message: "This account is locked after too many failed attempts. Try again in 15 minutes or contact your administrator.",
          });
        }
      }

      if (ctx.path === "/sign-out") {
        const session = await getSessionFromCtx(ctx).catch(() => null);
        if (session) {
          await recordAudit({
            action: "LOGOUT",
            userId: session.user.id,
            userName: session.user.name,
            userRole: session.user.role as string | undefined,
            ...requestMeta(ctx.headers),
          });
        }
      }
    }),

    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path === "/sign-in/email") {
        const meta = requestMeta(ctx.headers);
        const returned = ctx.context.returned;

        if (isAPIError(returned)) {
          const email = String(ctx.body?.email ?? "").trim().toLowerCase();
          const user = await db.user.findUnique({
            where: { email },
            select: { id: true, name: true, role: true, failedLoginCount: true, lockedUntil: true },
          });
          // Already locked: the before hook logged it.
          if (user?.lockedUntil && user.lockedUntil > new Date()) return;
          if (!user) {
            // Don't store the typed email: people sometimes type a password into it.
            await recordAudit({ action: "LOGIN_FAILED", details: { reason: "unknown_account" }, ...meta });
            return;
          }
          const attempts = user.failedLoginCount + 1;
          const lock = attempts >= MAX_FAILED_LOGINS && !isDemoAccount(email);
          await db.user.update({
            where: { id: user.id },
            data: lock
              ? { failedLoginCount: 0, lockedUntil: new Date(Date.now() + LOCKOUT_MINUTES * 60_000) }
              : { failedLoginCount: attempts },
          });
          await recordAudit({
            action: "LOGIN_FAILED",
            userId: user.id,
            userName: user.name,
            userRole: user.role,
            details: { reason: lock ? "locked_now" : "bad_credentials", attempt: attempts },
            ...meta,
          });
          return;
        }

        const newSession = ctx.context.newSession;
        if (newSession) {
          await db.user.update({
            where: { id: newSession.user.id },
            data: { failedLoginCount: 0, lockedUntil: null },
          });
          await recordAudit({
            action: "LOGIN",
            userId: newSession.user.id,
            userName: newSession.user.name,
            userRole: (newSession.user as { role?: string }).role,
            ...meta,
          });
        }
      }

      // Log every user/session admin action (create user, set role, ban, revoke sessions),
      // including refused attempts by users without the permission.
      const readOnlyAdminPath = ctx.path.startsWith("/admin/list") || ctx.path.startsWith("/admin/has-permission");
      if (ctx.path.startsWith("/admin/") && !readOnlyAdminPath) {
        const returned = ctx.context.returned;
        const denied = isAPIError(returned);
        const actor = ctx.context.session ?? (await getSessionFromCtx(ctx).catch(() => null));
        const createdUserId = (returned as { user?: { id?: string } } | undefined)?.user?.id;
        const targetUserId = typeof ctx.body?.userId === "string" ? ctx.body.userId : createdUserId;
        await recordAudit({
          action: "USER_ADMIN",
          userId: actor?.user.id,
          userName: actor?.user.name,
          userRole: actor?.user.role as string | undefined,
          entityType: "User",
          entityId: denied ? undefined : targetUserId,
          details: {
            operation: ctx.path.replace("/admin/", ""),
            outcome: denied ? "denied" : "success",
          },
          ...requestMeta(ctx.headers),
        });
      }
    }),
  },
});

export type Session = typeof auth.$Infer.Session;
