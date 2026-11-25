import "server-only";
import type { AuditAction } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "./db";

export type AuditEntry = {
  action: AuditAction;
  userId?: string | null;
  userRole?: string | null;
  entityType?: string;
  entityId?: string;
  patientId?: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  // Never put PHI (names, DOB, diagnoses) in details. IDs only.
  details?: Prisma.InputJsonValue;
};

/** Append one row to the audit log. The table is append-only (database trigger). */
export async function recordAudit(entry: AuditEntry): Promise<void> {
  await db.auditLog.create({
    data: {
      action: entry.action,
      userId: entry.userId ?? null,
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

/** Client IP and user agent from request headers (first hop of x-forwarded-for). */
export function requestMeta(headers?: Headers | null) {
  const forwarded = headers?.get("x-forwarded-for")?.split(",")[0]?.trim();
  return {
    ipAddress: forwarded || headers?.get("x-real-ip") || null,
    userAgent: headers?.get("user-agent") ?? null,
  };
}
