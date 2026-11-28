import "server-only";
import { db } from "../db";
import { can, type PermissionRequest } from "../permissions";
import type { CurrentUser } from "../session";

export type DashboardStatKey =
  | "patients"
  | "inDepartment"
  | "awaitingCoding"
  | "readyToBill"
  | "openDenials"
  | "remitsToMatch"
  | "writeOffsToApprove"
  | "activePayers"
  | "chargeMasterItems"
  | "staffAccounts"
  | "auditEvents";

/** "queue" = work waiting for someone (links to the queue); "reference" = a plain count. */
export type DashboardStat = {
  key: DashboardStatKey;
  kind: "queue" | "reference";
  label: string;
  value: number;
  hint: string;
  href?: string;
};

type StatDefinition = Omit<DashboardStat, "value"> & {
  permission: PermissionRequest;
  count: () => Promise<number>;
};

// Counts only, no patient details: safe for any role that has the permission.
const STATS: StatDefinition[] = [
  {
    key: "patients",
    kind: "reference",
    label: "Patients",
    hint: "Registered patients",
    permission: { patient: ["read"] },
    count: () => db.patient.count(),
  },
  {
    key: "inDepartment",
    kind: "queue",
    href: "/encounters?view=active",
    label: "In department now",
    hint: "Encounters not yet discharged",
    permission: { encounter: ["read"] },
    count: () => db.encounter.count({ where: { status: "ARRIVED" } }),
  },
  {
    key: "awaitingCoding",
    kind: "queue",
    href: "/coding",
    label: "Waiting for coding",
    hint: "Discharged, not yet coded",
    permission: { coding: ["read"] },
    count: () => db.encounter.count({ where: { status: "DISCHARGED" } }),
  },
  {
    key: "readyToBill",
    kind: "queue",
    href: "/claims",
    label: "Ready to bill",
    hint: "Coded visits without claims yet",
    permission: { claim: ["read"] },
    count: () => db.encounter.count({ where: { status: "CODED" } }),
  },
  {
    key: "openDenials",
    kind: "queue",
    href: "/denials",
    label: "Open denials",
    hint: "Denied or partly paid claims to work",
    permission: { denial: ["read"] },
    count: () => db.claim.count({ where: { status: { in: ["DENIED", "PARTIALLY_PAID"] } } }),
  },
  {
    key: "remitsToMatch",
    kind: "queue",
    href: "/payments?view=matching",
    label: "835 lines to match",
    hint: "Remittance lines that need a person",
    permission: { payment: ["read"] },
    count: () => db.remittanceClaim.count({ where: { postingStatus: { in: ["UNMATCHED", "EXCEPTION"] } } }),
  },
  {
    key: "writeOffsToApprove",
    kind: "queue",
    href: "/denials?view=writeoffs",
    label: "Write-offs to approve",
    hint: "Above the requester's limit",
    permission: { adjustment: ["approve"] },
    count: () => db.adjustmentRequest.count({ where: { status: "PENDING" } }),
  },
  {
    key: "activePayers",
    kind: "reference",
    label: "Active payers",
    hint: "Insurance payers set up",
    permission: { payer: ["read"] },
    count: () => db.payer.count({ where: { active: true } }),
  },
  {
    key: "chargeMasterItems",
    kind: "reference",
    label: "Charge master items",
    hint: "Current prices in the CDM",
    permission: { chargeMaster: ["read"] },
    count: () => db.chargeMasterItem.count({ where: { effectiveTo: null } }),
  },
  {
    key: "staffAccounts",
    kind: "reference",
    label: "Staff accounts",
    hint: "Users who can sign in",
    permission: { user: ["list"] },
    count: () => db.user.count({ where: { banned: { not: true } } }),
  },
  {
    key: "auditEvents",
    kind: "reference",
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
  return visible.map((stat, i) => ({
    key: stat.key,
    kind: stat.kind,
    label: stat.label,
    hint: stat.hint,
    href: stat.href,
    value: values[i],
  }));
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
