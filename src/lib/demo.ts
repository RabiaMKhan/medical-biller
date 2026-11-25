import type { RoleName } from "./permissions";

// Demo staff accounts, one per role. The domain uses the reserved
// ".example" TLD so no email can ever reach a real inbox.
export const DEMO_EMAIL_DOMAIN = "mapleridge.example";

export const DEMO_USERS: Record<RoleName, { name: string; email: string }> = {
  patient_access: { name: "Maria Lopez", email: `maria.lopez@${DEMO_EMAIL_DOMAIN}` },
  coder: { name: "James Carter", email: `james.carter@${DEMO_EMAIL_DOMAIN}` },
  biller: { name: "Priya Shah", email: `priya.shah@${DEMO_EMAIL_DOMAIN}` },
  revenue_manager: { name: "Daniel Brooks", email: `daniel.brooks@${DEMO_EMAIL_DOMAIN}` },
  compliance_auditor: { name: "Grace Kim", email: `grace.kim@${DEMO_EMAIL_DOMAIN}` },
  admin: { name: "Sam Taylor", email: `sam.taylor@${DEMO_EMAIL_DOMAIN}` },
};

export const HOSPITAL_NAME = "Maple Ridge General Hospital";

export function isDemoMode(): boolean {
  return process.env.DEMO_MODE === "true";
}

/** Demo accounts are public through the demo buttons, so lockout would only let strangers block them. */
export function isDemoAccount(email: string): boolean {
  return isDemoMode() && email.toLowerCase().endsWith(`@${DEMO_EMAIL_DOMAIN}`);
}
