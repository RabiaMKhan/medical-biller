import "server-only";
import { db } from "../db";
import { can, type PermissionRequest } from "../permissions";
import type { CurrentUser } from "../session";

export type DashboardStat = { label: string; value: number; hint: string };

type StatDefinition = {
  label: string;
  hint: string;
  permission: PermissionRequest;
  count: () => Promise<number>;
};

// Counts only, no patient details: safe for any role that has the permission.
const STATS: StatDefinition[] = [
  {
    label: "Patients",
    hint: "Registered patients",
    permission: { patient: ["read"] },
    count: () => db.patient.count(),
  },
  {
    label: "In department now",
    hint: "Encounters not yet discharged",
    permission: { encounter: ["read"] },
    count: () => db.encounter.count({ where: { status: "ARRIVED" } }),
  },
  {
    label: "Waiting for coding",
    hint: "Discharged, not yet coded",
    permission: { coding: ["read"] },
    count: () => db.encounter.count({ where: { status: "DISCHARGED" } }),
  },
  {
    label: "Ready to bill",
    hint: "Coded visits without claims yet",
    permission: { claim: ["read"] },
    count: () => db.encounter.count({ where: { status: "CODED" } }),
  },
  {
    label: "Open denials",
    hint: "Denied or partly paid claims to work",
    permission: { denial: ["read"] },
    count: () => db.claim.count({ where: { status: { in: ["DENIED", "PARTIALLY_PAID"] } } }),
  },
  {
    label: "835 lines to match",
    hint: "Remittance lines that need a person",
    permission: { payment: ["read"] },
    count: () => db.remittanceClaim.count({ where: { postingStatus: { in: ["UNMATCHED", "EXCEPTION"] } } }),
  },
  {
    label: "Write-offs to approve",
    hint: "Above the requester's limit",
    permission: { adjustment: ["approve"] },
    count: () => db.adjustmentRequest.count({ where: { status: "PENDING" } }),
  },
  {
    label: "Active payers",
    hint: "Insurance payers set up",
    permission: { payer: ["read"] },
    count: () => db.payer.count({ where: { active: true } }),
  },
  {
    label: "Charge master items",
    hint: "Current prices in the CDM",
    permission: { chargeMaster: ["read"] },
    count: () => db.chargeMasterItem.count({ where: { effectiveTo: null } }),
  },
  {
    label: "Staff accounts",
    hint: "Users who can sign in",
    permission: { user: ["list"] },
    count: () => db.user.count({ where: { banned: { not: true } } }),
  },
  {
    label: "Audit events (24 h)",
    hint: "Rows written to the audit log",
    permission: { auditLog: ["read"] },
    count: () =>
      db.auditLog.count({ where: { occurredAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } } }),
  },
];

export async function getDashboardStats(user: CurrentUser): Promise<DashboardStat[]> {
  const visible = STATS.filter((stat) => can(user.role, stat.permission));
  const values = await Promise.all(visible.map((stat) => stat.count()));
  return visible.map((stat, i) => ({ label: stat.label, hint: stat.hint, value: values[i] }));
}

/** The user's own recent sign-in events, so they can spot sign-ins that weren't them. */
export async function getMySignInActivity(user: CurrentUser) {
  return db.auditLog.findMany({
    where: { userId: user.id, action: { in: ["LOGIN", "LOGIN_FAILED", "LOGOUT"] } },
    orderBy: { occurredAt: "desc" },
    take: 6,
    select: { id: true, action: true, occurredAt: true, ipAddress: true, details: true },
  });
}
