// Role-based access control (RBAC) for hospital billing staff.
// Shared by the server (auth checks) and the client (hiding UI).
// The server check is the real one: hiding a button never protects data.
import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements } from "better-auth/plugins/admin/access";

export const statements = {
  ...defaultStatements, // user + session management (admin plugin)
  patient: ["read", "create", "update"],
  coverage: ["read", "create", "update", "verify"],
  encounter: ["read", "create", "update"],
  coding: ["read", "update"],
  charge: ["read", "create"],
  claim: ["read", "create", "update", "submit"],
  payment: ["read", "post"],
  denial: ["read", "work"],
  adjustment: ["create", "approve"],
  report: ["read"],
  auditLog: ["read"],
  chargeMaster: ["read", "update"],
  payer: ["read", "update"],
} as const;

export const ac = createAccessControl(statements);

export const roles = {
  patient_access: ac.newRole({
    patient: ["read", "create", "update"],
    coverage: ["read", "create", "update", "verify"],
    encounter: ["read", "create", "update"],
    payer: ["read"],
  }),
  coder: ac.newRole({
    patient: ["read"],
    coverage: ["read"],
    encounter: ["read"],
    coding: ["read", "update"],
    charge: ["read", "create"],
    chargeMaster: ["read"],
  }),
  biller: ac.newRole({
    patient: ["read"],
    coverage: ["read", "verify"],
    encounter: ["read"],
    coding: ["read"],
    charge: ["read"],
    claim: ["read", "create", "update", "submit"],
    payment: ["read", "post"],
    denial: ["read", "work"],
    adjustment: ["create"],
    payer: ["read"],
    chargeMaster: ["read"],
  }),
  revenue_manager: ac.newRole({
    patient: ["read"],
    coverage: ["read"],
    encounter: ["read"],
    coding: ["read"],
    charge: ["read"],
    claim: ["read"],
    payment: ["read"],
    denial: ["read", "work"],
    adjustment: ["create", "approve"],
    report: ["read"],
    payer: ["read"],
    chargeMaster: ["read"],
  }),
  compliance_auditor: ac.newRole({
    patient: ["read"],
    encounter: ["read"],
    claim: ["read"],
    payment: ["read"],
    report: ["read"],
    auditLog: ["read"],
  }),
  // IT admin: manages accounts and reference data, but has no access to
  // patient records (HIPAA "minimum necessary").
  admin: ac.newRole({
    ...adminAc.statements,
    chargeMaster: ["read", "update"],
    payer: ["read", "update"],
  }),
};

export type RoleName = keyof typeof roles;

export const ROLE_NAMES = Object.keys(roles) as RoleName[];

export const ROLE_LABELS: Record<RoleName, string> = {
  patient_access: "Patient Access",
  coder: "Coder",
  biller: "Biller",
  revenue_manager: "Revenue Cycle Manager",
  compliance_auditor: "Compliance Auditor",
  admin: "System Admin",
};

export const ROLE_DESCRIPTIONS: Record<RoleName, string> = {
  patient_access: "Registers patients, insurance and encounters",
  coder: "Assigns ICD-10-CM and CPT/HCPCS codes",
  biller: "Builds, submits and follows up claims",
  revenue_manager: "Reports, write-off approvals, work queues",
  compliance_auditor: "Read-only access and the audit log",
  admin: "Users, sessions, charge master and payers",
};

type Statements = typeof statements;
export type Resource = keyof Statements;
export type PermissionRequest = {
  [R in Resource]?: Statements[R][number][];
};

export function isRoleName(value: unknown): value is RoleName {
  return typeof value === "string" && value in roles;
}

/** True when the role has every action in the request. Unknown roles get nothing. */
export function can(role: string | null | undefined, request: PermissionRequest): boolean {
  if (!isRoleName(role)) return false;
  return roles[role].authorize(request).success;
}
