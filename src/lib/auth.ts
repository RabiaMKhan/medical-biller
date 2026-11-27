import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthMiddleware, getSessionFromCtx, isAPIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { admin } from "better-auth/plugins/admin";
import { twoFactor } from "better-auth/plugins/two-factor";
import { recordAudit, requestMeta } from "./audit";
import { db } from "./db";
import { isDemoAccount, isDemoMode } from "./demo";
import { anonymizeIp } from "./ip";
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
    maxPasswordLength: 128,
  },

  user: {
    additionalFields: {
      // Set when an admin creates the account: the user picks their own password first.
      passwordChangeRequired: { type: "boolean", defaultValue: false, input: false },
    },
  },

  // Server-side sessions stored in Postgres, so an admin can revoke them instantly.
  // Every request older than `updateAge` pushes the expiry forward again,
  // which turns `expiresIn` into an idle timeout.
  session: {
    expiresIn: IDLE_TIMEOUT_SECONDS,
    updateAge: 60,
    freshAge: 5 * 60, // sensitive actions need a sign-in from the last 5 minutes
  },

  databaseHooks: {
    session: {
      create: {
        // On the public demo, sessions belong to real visitors: keep only their network and no
        // browser string (the audit log does the same). Rate limits read the live request, not this.
        before: async (session) =>
          isDemoMode() ? { data: { ...session, ipAddress: session.ipAddress ? anonymizeIp(session.ipAddress) : null, userAgent: null } } : undefined,
      },
    },
  },

  rateLimit: {
    enabled: true,
    storage: "database", // works across serverless instances and restarts
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: 10 },
      // A 6-digit code has a million values: allow only a few guesses a minute
      // (the plugin also locks the account after 10 wrong codes in a row).
      "/two-factor/verify-totp": { window: 60, max: 5 },
      "/two-factor/verify-backup-code": { window: 60, max: 5 },
      "/two-factor/enable": { window: 60, max: 5 },
      "/change-password": { window: 60, max: 5 },
    },
  },

  plugins: [
    admin({ ac, roles, defaultRole: "patient_access", adminRoles: ["admin"] }),
    // MFA with an authenticator app (TOTP, RFC 6238). Secrets and backup codes are stored
    // encrypted. The user must prove the app works (one valid code) before MFA is on.
    twoFactor({
      issuer: "Maple Ridge Medical Biller",
      skipVerificationOnEnable: false,
      backupCodeOptions: { amount: 10, length: 10 },
      accountLockout: { maxFailedAttempts: 5, durationSeconds: 15 * 60 },
    }),
    nextCookies(), // must stay last: lets server actions set the session cookie
  ],

  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path.startsWith("/admin/")) {
        // The Users screen calls these through auth.api from server actions, which add the app's
        // rules (temporary password + forced change, .example emails on the demo, sessions ended on
        // a reset). A direct HTTP call would skip all of that, and Better Auth's admin update could
        // even mark MFA as set up. So the browser can't call them at all (ctx.request is only set
        // for HTTP calls), and the checks below still guard the server's own calls.
        if (ctx.request) {
          throw new APIError("FORBIDDEN", { message: "Admin actions are only available on the Users screen." });
        }
        if (ctx.path.startsWith("/admin/impersonate") || ctx.path === "/admin/remove-user") {
          // Acting as someone else breaks "who did what" in the audit trail; staff are deactivated, never deleted.
          throw new APIError("FORBIDDEN", { message: "This action is turned off: staff are deactivated, never deleted or impersonated." });
        }
        const targetId = typeof ctx.body?.userId === "string" ? ctx.body.userId : null;
        if (targetId) {
          const session = await getSessionFromCtx(ctx).catch(() => null);
          const target = await db.user.findUnique({ where: { id: targetId }, select: { email: true } });
          if (target && isDemoAccount(target.email)) {
            throw new APIError("FORBIDDEN", { message: "Shared demo accounts can't be changed on the public demo. Create your own staff account to try this." });
          }
          if (session?.user.id === targetId && (ctx.path === "/admin/set-role" || ctx.path === "/admin/ban-user")) {
            throw new APIError("FORBIDDEN", { message: "You can't change your own role or deactivate yourself. Ask another administrator." });
          }
        }
      }

      // Staff names come from HR through an admin: nobody renames their own account
      // (the name is copied into every audit row they write).
      if (ctx.path === "/update-user") {
        throw new APIError("FORBIDDEN", { message: "Ask an administrator to change your name." });
      }

      // Shared demo accounts: visitors must not see each other's sessions or sign each other out.
      const demoSessionPaths = ["/list-sessions", "/revoke-sessions", "/revoke-other-sessions", "/revoke-session"];
      if (demoSessionPaths.includes(ctx.path)) {
        const session = await getSessionFromCtx(ctx).catch(() => null);
        if (session && isDemoAccount(session.user.email)) {
          throw new APIError("FORBIDDEN", { message: "Session lists are turned off for shared demo accounts." });
        }
      }

      if (ctx.path === "/change-password" && ctx.body?.newPassword === ctx.body?.currentPassword) {
        // The admin knows the one-time password: "changing" it to itself must not count.
        throw new APIError("BAD_REQUEST", { message: "Choose a password different from the one you were given." });
      }

      if (ctx.path === "/two-factor/enable" || ctx.path === "/two-factor/disable" || ctx.path === "/change-password") {
        const session = await getSessionFromCtx(ctx).catch(() => null);
        // Shared demo accounts: one visitor must never lock the others out.
        if (session && isDemoAccount(session.user.email)) {
          throw new APIError("FORBIDDEN", { message: "Shared demo accounts can't change their password or MFA. Ask the admin to create your own account to try it." });
        }
        if (ctx.path === "/two-factor/disable") {
          throw new APIError("FORBIDDEN", { message: "MFA is required for staff accounts. If you lost your phone, ask an administrator to reset it." });
        }
      }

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
          // The password was right, so the password lockout counter resets.
          await db.user.update({
            where: { id: newSession.user.id },
            data: { failedLoginCount: 0, lockedUntil: null },
          });
          // Our hook runs before the two-factor plugin's: with MFA on, this session is about to be
          // replaced by a code challenge, so the LOGIN is recorded only once the code is accepted.
          if (!(newSession.user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled) {
            await recordAudit({
              action: "LOGIN",
              userId: newSession.user.id,
              userName: newSession.user.name,
              userRole: (newSession.user as { role?: string }).role,
              ...meta,
            });
          }
        }
      }

      if (ctx.path === "/two-factor/verify-totp" || ctx.path === "/two-factor/verify-backup-code") {
        const meta = requestMeta(ctx.headers);
        const method = ctx.path.endsWith("totp") ? "authenticator_app" : "backup_code";
        const enrolling = Boolean(ctx.context.session); // already signed in: proving the app during setup
        const returned = ctx.context.returned;
        if (isAPIError(returned)) {
          // At sign-in there's no session yet: the pending sign-in cookie says whose code it was,
          // so repeated wrong codes on one account show up in the audit log.
          let user: { id: string; name: string; role: string | null } | null = ctx.context.session?.user
            ? { id: ctx.context.session.user.id, name: ctx.context.session.user.name, role: (ctx.context.session.user.role as string | undefined) ?? null }
            : null;
          if (!user) {
            const pending = await ctx.getSignedCookie(ctx.context.createAuthCookie("two_factor").name, ctx.context.secret).catch(() => null);
            const verification = pending ? await ctx.context.internalAdapter.findVerificationValue(pending).catch(() => null) : null;
            user = verification ? await db.user.findUnique({ where: { id: verification.value }, select: { id: true, name: true, role: true } }) : null;
          }
          await recordAudit({
            action: "LOGIN_FAILED",
            userId: user?.id,
            userName: user?.name,
            userRole: user?.role ?? undefined,
            details: { reason: enrolling ? "bad_mfa_code_during_setup" : "bad_mfa_code", method },
            ...meta,
          });
          return;
        }
        const user = ctx.context.newSession?.user ?? ctx.context.session?.user;
        if (user) {
          await recordAudit({
            action: enrolling ? "UPDATE" : "LOGIN",
            userId: user.id,
            userName: user.name,
            userRole: (user as { role?: string }).role,
            entityType: enrolling ? "User" : undefined,
            entityId: enrolling ? user.id : undefined,
            details: enrolling ? { mfa: "enabled" } : { mfa: method },
            ...meta,
          });
        }
      }

      if (ctx.path === "/change-password" && !isAPIError(ctx.context.returned)) {
        const session = ctx.context.session ?? (await getSessionFromCtx(ctx).catch(() => null));
        if (session) {
          await db.user.update({ where: { id: session.user.id }, data: { passwordChangeRequired: false } });
          await recordAudit({
            action: "UPDATE",
            userId: session.user.id,
            userName: session.user.name,
            userRole: session.user.role as string | undefined,
            entityType: "User",
            entityId: session.user.id,
            details: { passwordChanged: true },
            ...requestMeta(ctx.headers),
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
