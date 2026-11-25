# Medical Biller

A hospital revenue cycle app for **US outpatient and emergency department (ED) billing**, built the way a real hospital billing office would use it: registration, coding, claims, remittances and denials.

> **Demo project.** Every patient, payer, provider and staff member is fictional. Don't enter real patient data.

## Status

| Milestone | Status |
|---|---|
| 1. Setup, database, auth with 6 roles, app shell, seed data, audit log | ✅ Done |
| 2. Patients, insurance coverage, eligibility (mock), encounters | Next |
| 3. Charge master, charge capture, coding | Planned |
| 4. Claims: build, scrub, X12 837I/837P files, UB-04 / CMS-1500 PDFs | Planned |
| 5. 835 remittance import, payment posting, ledger, denials | Planned |
| 6. Patient statements, KPI reports, audit log screen | Planned |
| 7. MFA, tests, deploy | Planned |

Full requirements, use cases and business rules: [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md).

## Roles

| Role | Can do |
|---|---|
| Patient Access | Register patients, insurance and encounters |
| Coder | Assign ICD-10-CM and CPT/HCPCS codes |
| Biller | Build, submit and follow up claims, post payments, work denials |
| Revenue Cycle Manager | Reports, approve write-offs |
| Compliance Auditor | Read-only access plus the audit log |
| System Admin | Users, sessions, charge master, payers. **No patient records** |

Permissions live in one file, [src/lib/permissions.ts](src/lib/permissions.ts), and are checked on the server for every page and action.

## Security design

Designed around the HIPAA Security Rule technical safeguards (45 CFR 164.312). It is a demo and is **not** HIPAA compliant.

| Safeguard | Implementation |
|---|---|
| Unique user IDs | One staff account per person. No public sign-up |
| Automatic logoff | 15-minute idle timeout on the server, a warning in the browser, and a 12-hour maximum session |
| Session revocation | Sessions are stored in Postgres, so an admin can end them instantly (no long-lived JWTs) |
| Minimum necessary | Role-based access control. The System Admin can't see patient data |
| Audit controls | Logins, failed logins, logouts and admin actions are logged. A **database trigger** blocks UPDATE, DELETE and TRUNCATE on the audit log |
| Person authentication | Hashed passwords (scrypt), lockout after 5 failed attempts, sign-in rate limit |
| No PHI caching | Next.js Cache Components is off. Pages render per request with `Cache-Control: no-store` |
| Transmission | Secure, httpOnly cookies. HSTS, `X-Frame-Options: DENY`, `no-referrer` |

## Tech stack

Next.js 16 (App Router) · TypeScript · PostgreSQL 18 · Prisma 7 · Better Auth · Tailwind CSS 4 · shadcn/ui · React Hook Form + Zod · Jest + React Testing Library

## Getting started

Requirements: Node.js 22+, PostgreSQL 16+.

```bash
npm install
cp .env.example .env        # then fill in the values
npm run db:migrate          # create tables
npm run db:seed             # fictional hospital, staff, patients, encounters
npm run dev                 # http://localhost:3010
```

On the sign-in page, pick a demo role to sign in with one click.

| Script | What it does |
|---|---|
| `npm run dev` | Dev server on port 3010 |
| `npm test` | Unit and component tests |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | ESLint |
| `npm run db:reset` | Drop everything, migrate and seed again |

## Project structure

```
prisma/
  schema.prisma        data model (money in integer cents)
  migrations/          SQL migrations, including the audit log trigger
  seed.ts              fictional hospital data
src/
  proxy.ts             redirects signed-out users (optimistic check)
  lib/
    auth.ts            Better Auth: sessions, lockout, rate limit, audit hooks
    session.ts         data access layer: requireUser(), requirePermission()
    permissions.ts     roles and permissions
    audit.ts           append-only audit log writer
    money.ts           cents formatting and parsing
    identifiers.ts     NPI (Luhn), Medicare MBI and ICD-10 helpers
  app/
    login/             sign-in form and demo role buttons
    (app)/             signed-in area: sidebar, idle timer, dashboard
docs/REQUIREMENTS.md   scope, use cases, business rules, KPIs
```

## Data and code sets

- ICD-10-CM and HCPCS Level II codes are public. CPT codes use the app's own short labels, because official CPT descriptors are copyrighted by the AMA.
- Phone numbers use the reserved 555-01xx range and emails use the reserved `.example` and `example.com` domains.
