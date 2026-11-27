# Medical Biller

A hospital revenue cycle app for **US outpatient and emergency department (ED) billing**, built the way a real hospital billing office would use it: registration, coding, claims, remittances and denials.

> **Demo project.** Every patient, payer, provider and staff member is fictional. Don't enter real patient data.

**Live demo: [medical-biller.vercel.app](https://medical-biller.vercel.app)**. Pick a role on the sign-in page to sign in with one click. The demo database resets every night.

## Status

| Milestone | Status |
|---|---|
| 1. Setup, database, auth with 6 roles, app shell, seed data, audit log | ✅ Done |
| 2. Patients, insurance coverage, eligibility (mock 270/271), encounters | ✅ Done |
| 3. Charge master, charge capture, coding | ✅ Done |
| 4. Claims: build, scrub, X12 837I/837P files, UB-04 / CMS-1500 PDFs | ✅ Done |
| 5. 835 remittance import, payment posting, ledger, denials, write-offs | ✅ Done |
| 6. Patient statements and payments, self-pay, KPI reports, audit log screen | ✅ Done |
| 7. MFA, staff accounts, security pass, CI, deploy | ✅ Done |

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
| Audit controls | Logins, failed logins, logouts and admin actions are logged. A **database trigger** blocks UPDATE, DELETE and TRUNCATE on the audit log. The Compliance Auditor's audit log screen filters by date, staff, action and patient; reading it and exporting it are logged too |
| Audit of PHI access | Every patient search, chart view and change writes an audit row from the **data layer**, so no page can forget. A change and its audit row commit in **one transaction**. Each row names who acted (staff name as it was at the time, role, user ID, IP). Details hold IDs and counts, never patient names or search text |
| Defence in depth | Pages call `requirePermission()`, and the data layer checks the role again (`assertCan()`), so a page that forgets its check still can't read data |
| No PHI in URLs or logs | Patient search text goes in the POST body of a server action, not the URL. Records are opened by ID. The audit log's patient filter takes an MRN in a POST and puts only the patient ID in the URL. Dev logging of server action arguments is turned off |
| Person authentication | Hashed passwords (scrypt), 12+ characters, lockout after 5 failed attempts, sign-in rate limit |
| MFA | Required for every staff account: a 6-digit code from an authenticator app (TOTP, RFC 6238) at each sign-in, with 10 one-time backup codes. Secrets are stored encrypted. The session only starts after the code; 5 code guesses a minute, and 5 wrong codes lock the account for 15 minutes. Users can't turn MFA off; an admin resets it if a phone is lost |
| First sign-in | Admins create accounts with a one-time password. The user must choose their own password, then set up MFA, before any page, action or download works (enforced in `requireUser()`, not just the menu) |
| Account lifecycle | One account per person. Deactivating ends every session at once. No deletion and no impersonation (both blocked in the auth layer), so the audit trail always shows the real person. Staff can't rename themselves (the name is copied into every audit row) |
| Admin API is server-only | Better Auth's admin endpoints refuse calls from the browser: the Users screen reaches them only through server actions, which add the app's rules (one-time password, forced change, `.example` emails on the demo). A direct call could otherwise mark MFA as set up |
| No PHI caching | Next.js Cache Components is off. Pages render per request with `Cache-Control: no-store` |
| Transmission | Secure, httpOnly cookies. HSTS, `X-Frame-Options: DENY`, `no-referrer` |
| Content Security Policy | A fresh nonce per request: only scripts the server rendered can run, which blocks injected scripts (XSS). No framing, no plugins, forms post only to this site |
| Public demo safeguards | The six one-click demo accounts are exempt from MFA and lockout, and nobody can change them (role, password, MFA, deactivation), so one visitor can't lock out the others. New accounts must use a reserved `.example` email, so no real address is stored. Visitor IPs are cut to their network part and browser strings aren't kept, in the audit log and in the sessions table (GDPR data minimisation). Visitors on a shared demo account can't list or end each other's sessions, and payers can't be deactivated. The database resets every night |

## Data integrity

| Rule | How |
|---|---|
| Unique MRN and hospital account numbers | Postgres **sequences**, not `MAX()+1`, so two registrations at the same moment never get the same number |
| One active coverage per billing order | **Partial unique index** `(patientId, priority) WHERE active` |
| Two people discharging the same visit | Status changes use `updateMany` with the expected status in the `WHERE`. The second one gets a "changed by someone else" message instead of overwriting |
| One ED visit at a time per patient | Checked before registering a new ED encounter |
| Duplicate patients | Same last name + first initial + DOB shows a warning before a second chart is created |
| Time zones | Dates of birth and coverage dates are date-only (UTC). Arrival and discharge times are typed and shown in hospital time (America/Chicago), daylight saving handled |
| Charges are a ledger | A **database trigger** blocks UPDATE and DELETE on charge lines. Mistakes are cancelled with a reversal line (negative quantity), which can happen only once per line |
| Charge math | CHECK constraints: total = quantity × unit price, at most 4 modifiers, reversal lines must be negative |
| Price history | A CDM price change closes the old row and adds a new one from a future date. A Postgres **exclusion constraint** (`btree_gist`) stops two prices for one charge code covering the same day. Each charge copies the price in effect on its service date |
| Facility vs doctor charges | CHECK constraints: hospital (facility) lines need a revenue code; doctor (professional) lines need a rendering provider |
| Submitted claims | A **trigger** stops a submitted claim from being deleted and its lines from changing. Corrections go out as a replacement claim (frequency 7, `REF*F8` = the payer's claim number); sending it closes the original and moves its charges with reversal rows |
| Account ledger | Charges, payments, adjustments and write-offs are **append-only** ledger rows (trigger), split into a payer and a patient balance. Balances are always summed, never stored. A trigger checks that a reversal cancels its original exactly |
| 835 import | A file must pass envelope checks and **balancing** (billed − paid = adjustments for every claim and line; check amount = claim payments − PLB) before anything posts. The same file or trace number can't be imported twice |
| Payment posting | Contract write-downs (CO-45) post automatically, PR amounts move to the patient balance, **denials stay open** on the claim. Each claim row is locked (`SELECT … FOR UPDATE`) while posting; a second payment without a reversal becomes an exception, not a double posting |
| 835 data | The received file is kept as-is; a trigger stops anyone changing what the payer sent |
| Write-offs | Within the user's limit ($250 biller) they post at once; above it a Revenue Cycle Manager approves. The limit counts everything that person already wrote off on the claim without a manager, so splitting a large write-off into small ones doesn't work. A CHECK constraint stops anyone approving their own request |
| Patient payments | Each payment is a receipt (number from a sequence) applied to the oldest open visit first. The patient row is locked (`SELECT … FOR UPDATE`) while it posts, so two clerks can't spend the same balance. Overpayments are refused (no credit balances yet) |
| No card numbers | Receipts are append-only (trigger). A CHECK constraint refuses any reference with 12+ digits in a row, so a card number can't be stored even by a bug or a direct SQL insert (PCI DSS) |
| Patient statements | The header is a snapshot; the lines are rebuilt "as of" the statement time from the append-only ledger, so a later payment never changes an old statement. Statement, second notice, final notice every 28 days while a balance is open |
| Self-pay visits | A coded visit with no insurance on the date of service is billed to the patient (a PATIENT ledger charge, no claim) |
| CSV export | The audit log CSV quotes every cell (RFC 4180) and prefixes cells that start with `= + - @` with `'`, so a value can't run as a spreadsheet formula (CSV injection, CWE-1236). The export is itself an EXPORT row in the audit log |
| X12 files | Every 837 passes an envelope check (ISA/IEA, GS/GE, ST/SE counts, HL tree) before it is saved; ISA13 comes from a sequence |
| Coding rules | Principal diagnosis required and never an external cause code (V00–Y99); up to 25 diagnoses (837I), first 12 used on the 837P; coding locks when complete and can be reopened until billed |

## Tech stack

Next.js 16 (App Router) · TypeScript · PostgreSQL 18 · Prisma 7 · Better Auth · Tailwind CSS 4 · shadcn/ui · React Hook Form + Zod · pdf-lib · Jest + React Testing Library

## Getting started

Requirements: Node.js 22+, PostgreSQL 16+.

```bash
npm install
cp .env.example .env        # then fill in the values
npm run db:migrate          # create tables
npm run db:seed             # fictional hospital, staff, patients, encounters
npm run dev                 # http://localhost:3010
```

On the sign-in page, pick a demo role to sign in with one click. To see the full MFA flow, sign in as the System Admin, add a staff member (with a `.example` email), sign out, and sign in as them: you choose a password, scan the QR code with an authenticator app and enter a code.

| Script | What it does |
|---|---|
| `npm run dev` | Dev server on port 3010 |
| `npm test` | Unit and component tests |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | ESLint |
| `npm run db:reset` | Drop everything, migrate and seed again |

## Deployment

| Piece | Setup |
|---|---|
| Hosting | Vercel, region `iad1` (US East), next to the database |
| Database | Neon Postgres (US East). The app uses the pooled connection; migrations and the seed use the direct one |
| Secrets | Vercel **sensitive** variables: they can't be read back, even with the CLI. `.env*` files are never uploaded (`.vercelignore`) |
| CI | GitHub Actions on every push: lint, types, tests, build, and a fresh Postgres 18 install (all migrations, seed run twice, schema drift check) |
| Nightly reset | A scheduled GitHub Action drops the demo database, applies every migration and seeds it again at 07:00 UTC, so each day starts clean. It has its own GitHub secrets (`DEMO_DATABASE_URL` = direct Neon URL, `DEMO_PASSWORD`) |

| Variable | Production |
|---|---|
| `DATABASE_URL` | Neon pooled URL, set by the Vercel Neon integration |
| `BETTER_AUTH_URL` | `https://medical-biller.vercel.app` |
| `BETTER_AUTH_SECRET` | 32 random bytes |
| `DEMO_MODE` | `true`: one-click role logins, demo accounts exempt from MFA and lockout, masked IPs. Use `false` for a real hospital |
| `DEMO_PASSWORD` | random, shared by the six demo accounts |

## Project structure

```
prisma/
  schema.prisma        data model (money in integer cents)
  migrations/          SQL migrations, including the audit log trigger
  seed.ts              fictional hospital data
src/
  proxy.ts             Content Security Policy nonce, redirects signed-out users (optimistic check)
  lib/
    auth.ts            Better Auth: sessions, MFA, lockout, rate limit, admin API rules, audit hooks
    session.ts         data access layer: requireUser(), requirePermission()
    permissions.ts     roles and permissions
    audit.ts           append-only audit log writer
    money.ts           cents formatting and parsing
    identifiers.ts     NPI (Luhn), Medicare MBI and ICD-10 helpers
    dates.ts           date-only values and the hospital wall clock (DST-safe)
    codes.ts           UB-04 codes (FL 14/15/17), X12 service types, labels
    patient-search.ts  parses "smith 03/14/1980", MRNs and account numbers
    eligibility.ts     mock payer for 270/271 eligibility checks
    coding.ts          coding checklist, modifiers, ICD-10 rules, revenue code totals
    claims/            build (837I + one 837P per doctor), scrubber rules, UB-04 / CMS-1500 PDFs
    x12/               X12 837I / 837P writer, 835 parser + writer, envelope and balancing checks
    payments/          posting rules, CARC/RARC codes, demo payer, 835 import service
    denials/           appeal, replacement claim, write-off with approval
    patient-billing/   self-pay, patient payments (oldest visit first), statements and statement PDF
    reports/           KPI formulas: days in A/R, aging, clean claim and denial rates, net collection rate
    csv.ts             CSV writer that blocks formula injection
    validation/        Zod schemas shared by forms and server actions
    data/              data access layer: role check + audit on every PHI read
  app/
    login/             sign-in form (password, then the MFA code) and demo role buttons
    account/           first sign-in: choose your own password, set up MFA
    (app)/             signed-in area: sidebar, idle timer, dashboard
      patients/        search, register, chart, coverage, eligibility
      encounters/      work queues, register, discharge, cancel
      coding/          coding queue (DNFB), coding workspace, charge capture
      admin/charge-master/  price list with history and scheduled price changes
      admin/users/     staff accounts: add, role, deactivate, end sessions, unlock, reset password or MFA
      admin/payers/    payer rules the scrubber uses (timely filing, prior auth)
      claims/          ready to bill, scrubber results, submit, PDF and 837 downloads, payments and follow-up
      payments/        835 remittances, import, needs-matching queue, 835 downloads
      denials/         denial queue by reason and age, write-off approvals
      statements/      patient balances, statement run, statement PDFs, post a patient payment
      reports/         KPI dashboard: A/R aging chart, denials by reason, collections, DNFB
      audit-log/       audit log screen and CSV export (Compliance Auditor)
docs/REQUIREMENTS.md   scope, use cases, business rules, KPIs
.github/workflows/     CI (lint, types, tests, build, fresh database) and the nightly demo reset
```

## Data and code sets

- ICD-10-CM and HCPCS Level II codes are public. CPT codes use the app's own short labels, because official CPT descriptors are copyrighted by the AMA.
- Phone numbers use the reserved 555-01xx range and emails use the reserved `.example` and `example.com` domains.
- `npm run db:seed` is safe to run again: it adds new ICD-10 codes, and seeds charges ("charge drops" from department systems) and finished coding for older visits only once.
- The seed also creates **billing history** once, so the reports have real numbers: coded visits older than 3 weeks are billed with past dates, sent, and paid or denied by the demo payer (weekly 835 files per payer), and patients get statements and pay or don't. It uses the same pure rules as the app (claim builder, scrubber, demo payer, 835 writer, posting rules). Seeded history has no 837 files.
- Net collection rate is measured on **settled visits** (no claim still waiting for the payer): a claim in process has charges but no payment yet and would make the rate look worse than it is.
- Claim PDFs are data facsimiles with the UB-04 form locator (FL) and CMS-1500 item numbers, not copies of the official red forms (NUBC and NUCC own those layouts). 837 files are marked as test (ISA15 = T) and go to a demo clearinghouse.
- Eligibility checks use a mock payer. To see the error cases: a Medicare member ID that isn't a valid MBI returns AAA 72, and any member ID ending in `000` returns AAA 75 (subscriber not found).
- Payer responses come from a **demo payer** (Payments → "Get payer responses"). It acknowledges new claims (277CA), then sends real X12 835 files that go through the same import and posting code as an uploaded file. Results are repeatable per claim: contract rates by payer type, copay/deductible/coinsurance from the mock 271, 2% Medicare sequestration, CO-4 or CO-16 on lines the scrubber warned about, and about 15% typical denials (CO-22, CO-50, CO-97). About 1 claim in 8 stays "in process" for one more run, and 1 in 25 comes back with a mangled claim number for the needs-matching queue.
