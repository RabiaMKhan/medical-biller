import "server-only";
import { headers } from "next/headers";
import type { AuditAction } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "./db";
import { isDemoMode } from "./demo";
import { anonymizeIp } from "./ip";

export type AuditEntry = {
  action: AuditAction;
  userId?: string | null;
  userName?: string | null;
  userRole?: string | null;
  entityType?: string;
  entityId?: string;
  patientId?: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  // Never put PHI (names, DOB, diagnoses, search text) in details. IDs and counts only.
  details?: Prisma.InputJsonValue;
};

/** The main client or a transaction, so a change and its audit row can commit together. */
type AuditClient = Pick<Prisma.TransactionClient, "auditLog">;

/** Append one row to the audit log. The table is append-only (database trigger). */
export async function recordAudit(entry: AuditEntry, client: AuditClient = db): Promise<void> {
  // Every row with a user also names them. Callers pass the name; if one forgets,
  // look it up, so a row can never say "someone" did something.
  const userName =
    entry.userName ??
    (entry.userId
      ? ((await db.user.findUnique({ where: { id: entry.userId }, select: { name: true } }))?.name ?? null)
      : null);

  await client.auditLog.create({
    data: {
      action: entry.action,
      userId: entry.userId ?? null,
      userName,
      userRole: entry.userRole ?? null,
      entityType: entry.entityType,
      entityId: entry.entityId,
      patientId: entry.patientId,
      ipAddress: entry.ipAddress ?? null,
      userAgent: entry.userAgent?.slice(0, 512) ?? null,
      details: entry.details,
    },
  });
}

/**
 * Audit something the signed-in user did in this request (adds their IP and browser).
 * Pass the transaction client for changes: if the audit insert fails, the change rolls back.
 */
export async function auditUserAction(
  user: { id: string; name: string; role: string },
  entry: Omit<AuditEntry, "userId" | "userName" | "userRole" | "ipAddress" | "userAgent">,
  client?: AuditClient,
): Promise<void> {
  await recordAudit(
    { ...entry, userId: user.id, userName: user.name, userRole: user.role, ...requestMeta(await headers()) },
    client,
  );
}

/**
 * Client IP and user agent from request headers (first hop of x-forwarded-for).
 * On the public demo the visitors are real people, so their IP is shortened to the network
 * part and the browser string is dropped (GDPR data minimisation). Real deployments keep both.
 */
export function requestMeta(headers?: Headers | null) {
  const forwarded = headers?.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || headers?.get("x-real-ip") || null;
  if (isDemoMode()) return { ipAddress: ip ? anonymizeIp(ip) : null, userAgent: null };
  return { ipAddress: ip, userAgent: headers?.get("user-agent") ?? null };
}
