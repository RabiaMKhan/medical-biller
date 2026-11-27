import { can, type PermissionRequest, type RoleName } from "./permissions";

export type NavIcon =
  | "dashboard"
  | "patients"
  | "encounters"
  | "coding"
  | "claims"
  | "payments"
  | "denials"
  | "statements"
  | "reports"
  | "audit"
  | "users"
  | "chargeMaster"
  | "payers";

export type NavItem = {
  label: string;
  href: string;
  icon: NavIcon;
  section: "Work" | "Insights" | "Admin";
  /** Missing = every signed-in role. */
  permission?: PermissionRequest;
  /** False until the milestone that builds the page. */
  ready: boolean;
};

export const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: "dashboard", section: "Work", ready: true },
  { label: "Patients", href: "/patients", icon: "patients", section: "Work", permission: { patient: ["read"] }, ready: true },
  { label: "Encounters", href: "/encounters", icon: "encounters", section: "Work", permission: { encounter: ["read"] }, ready: true },
  { label: "Coding queue", href: "/coding", icon: "coding", section: "Work", permission: { coding: ["read"] }, ready: true },
  { label: "Claims", href: "/claims", icon: "claims", section: "Work", permission: { claim: ["read"] }, ready: true },
  { label: "Payments", href: "/payments", icon: "payments", section: "Work", permission: { payment: ["read"] }, ready: true },
  { label: "Denials", href: "/denials", icon: "denials", section: "Work", permission: { denial: ["read"] }, ready: true },
  { label: "Statements", href: "/statements", icon: "statements", section: "Work", permission: { payment: ["read"] }, ready: true },
  { label: "Reports", href: "/reports", icon: "reports", section: "Insights", permission: { report: ["read"] }, ready: true },
  { label: "Audit log", href: "/audit-log", icon: "audit", section: "Insights", permission: { auditLog: ["read"] }, ready: true },
  { label: "Users", href: "/admin/users", icon: "users", section: "Admin", permission: { user: ["list"] }, ready: false },
  { label: "Charge master", href: "/admin/charge-master", icon: "chargeMaster", section: "Admin", permission: { chargeMaster: ["update"] }, ready: true },
  { label: "Payers", href: "/admin/payers", icon: "payers", section: "Admin", permission: { payer: ["update"] }, ready: false },
];

/** Menu items the role is allowed to see. */
export function navFor(role: RoleName): NavItem[] {
  return NAV_ITEMS.filter((item) => !item.permission || can(role, item.permission));
}
