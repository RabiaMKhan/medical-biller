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

const DEMO_EMAILS = new Set(Object.values(DEMO_USERS).map((u) => u.email));

/**
 * The six shared one-click accounts, only while DEMO_MODE is on. They are public, so
 * lockout, MFA and admin changes would only let strangers block each other.
 * Accounts an admin creates are never demo accounts, even on the demo domain.
 */
export function isDemoAccount(email: string): boolean {
  return isDemoMode() && DEMO_EMAILS.has(email.trim().toLowerCase());
}

/** On the public demo, new accounts must use a reserved .example address, so no real person's email is stored. */
export const isReservedExampleEmail = (email: string) => /\.example$/i.test(email.trim());
