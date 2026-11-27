# Medical Biller: Requirements (v1)

Hospital revenue cycle app for **outpatient and emergency department (ED)** billing in the US.
It is a portfolio project, built as if a real hospital billing office used it. **All data is fake.**

## 1. Scope

| In v1 | Later | Not planned |
|---|---|---|
| Outpatient + ED encounters | Inpatient stays (admissions, room and board, MS-DRG grouping) | Real clearinghouse or payer connections |
| Eligibility (270/271) against a mock payer | Secondary claims built automatically from the primary 835 | Real patient data (PHI) |
| Facility claims: UB-04 / X12 837I | Prior authorisation tracking | |
| Professional claims: CMS-1500 / X12 837P | Patient portal and online payments | EHR clinical documentation |
| Charge master (CDM) | Patient merge (two charts for one person) | |
| Claim scrubber (edits) | HL7/FHIR charge import from an EHR | |
| 835 remittance import and payment posting | AI coding suggestions | |
| Denial work queue (CARC/RARC codes) | | |
| Patient statements (PDF) | | |
| Reports and KPIs | | |
| Audit log of all patient record access | | |

## 2. Roles

Hospital staff accounts only. No public sign-up: a System Admin creates every account.

| Role | Job | Main permissions |
|---|---|---|
| Patient Access | Registration desk | Create and update patients, insurance coverage and encounters, check eligibility |
| Coder | Turns documentation into codes | Assign ICD-10-CM and CPT/HCPCS codes, add charges |
| Biller | Gets claims paid | Build, scrub and submit claims, post payments, work denials |
| Revenue Cycle Manager | Runs the billing office | Reports, approve write-offs, oversee work queues |
| Compliance Auditor | Checks who accessed what | Read-only access plus the audit log |
| System Admin | IT | Users, roles, sessions, charge master, payers. **No patient records** (minimum necessary) |

## 3. Revenue cycle flow

```
Register patient → add coverage → eligibility / prior auth
→ encounter (ED or outpatient) → charge capture from CDM → coding (ICD-10-CM, CPT/HCPCS)
→ build claim (837I facility + 837P professional) → scrub → submit
→ 835 remittance → post payments and adjustments → work denials → resubmit / appeal
→ bill next payer → patient statement → close account
```

## 4. Use cases

| ID | Use case | Role | Acceptance criteria |
|---|---|---|---|
| UC-01 | Search patients | All except Admin | Search by MRN, name, date of birth. Each patient chart opened is logged (VIEW) |
| UC-02 | Register patient | Patient Access | MRN assigned automatically. Duplicate warning on same name + DOB |
| UC-03 | Add insurance coverage | Patient Access | Primary / secondary / tertiary. Only one active coverage per priority. Subscriber details when the patient is not the subscriber |
| UC-04 | Record eligibility check | Patient Access, Biller | Stores result, date and who checked (mock response in v1) |
| UC-05 | Create encounter | Patient Access | ED or outpatient. Unique hospital account number. Arrival time, attending provider, UB-04 admission type and point of origin |
| UC-06 | Discharge encounter | Patient Access | Discharge time and patient status code. Encounter moves to the coding queue |
| UC-07 | Capture charges | Coder | Charges come from the CDM (price, revenue code, CPT/HCPCS). Quantity and service date per line |
| UC-08 | Code encounter | Coder | Principal diagnosis required. Up to 12 diagnoses on 837P and 25 on 837I. Modifiers per line |
| UC-09 | Build claims | Biller | One 837I (facility) and one 837P per professional provider. Bill type 0131 for hospital outpatient |
| UC-10 | Scrub claim | Biller | Rules in section 5 run. Errors block submission, warnings do not |
| UC-11 | Submit claim | Biller | Generates a valid X12 837 file and a UB-04 / CMS-1500 PDF. Status → Submitted |
| UC-12 | Import 835 remittance | Biller | Parses payments, contractual adjustments, patient responsibility and CARC/RARC codes |
| UC-13 | Post payments | Biller | Auto-match to claims. Unmatched lines go to a queue. Ledger entries are created, never edited |
| UC-14 | Work denials | Biller | Queue by reason and age. Correct and resubmit (frequency code 7), or appeal with a note |
| UC-15 | Approve write-off | Revenue Cycle Manager | Adjustments over a limit need manager approval |
| UC-16 | Patient statement | Biller | PDF of patient balance after insurance |
| UC-17 | Reports | Revenue Cycle Manager | KPIs in section 7, filter by payer and date |
| UC-18 | Audit log | Compliance Auditor | Filter by user, patient, action and date. Export to CSV (the export is logged too) |
| UC-19 | Manage users | System Admin | Create user with a role, change role, deactivate, **revoke all sessions at once** |
| UC-20 | Manage CDM and payers | System Admin | Price changes keep history (effective date), never overwrite old prices |

## 5. Business rules

**Claim scrubber (v1 edits)**

| Rule | Level |
|---|---|
| Patient demographics complete (name, DOB, sex, address) | Error |
| Active coverage on the date of service, member ID present | Error |
| Principal diagnosis present and a valid ICD-10-CM code | Error |
| Every line has a revenue code (837I) or CPT/HCPCS (837P) | Error |
| Valid NPI (Luhn check) for billing and attending provider | Error |
| Prior authorisation number present when the payer requires it | Error |
| Service date not in the future and inside the encounter dates | Error |
| Past the payer's timely filing limit | Error |
| Close to the timely filing limit (under 15 days left) | Warning |
| Total charge equals the sum of line charges | Error |

**Money and records**
- All amounts are stored as **integer cents**. No floats.
- The patient account is a **ledger**: charges, payments and adjustments are append-only transactions. Mistakes are fixed with a reversal entry.
- Account balance = sum of ledger entries. It is never stored on its own.
- Coverage order: primary is billed first, then secondary with the primary's payment, then the patient.

**Claim statuses**
`Draft → Scrubbed → Submitted → Accepted | Rejected → Paid | Partially paid | Denied → Appealed → Closed`

## 6. Security and privacy (designed around the HIPAA Security Rule technical safeguards)

| Safeguard (45 CFR 164.312) | How the app handles it |
|---|---|
| Access control: unique user IDs | One account per person. No shared logins |
| Access control: automatic logoff | 15-minute idle timeout (server-side session), 12-hour absolute limit |
| Access control: minimum necessary | Role-based permissions. Admin cannot see patient records |
| Audit controls | Append-only audit log (a database trigger blocks UPDATE and DELETE) of logins, logouts, patient chart views, creates, updates and exports |
| Integrity | Ledger is append-only. Database constraints and transactions for money |
| Person authentication | Hashed passwords, login rate limiting, account lockout, MFA (TOTP) |
| Transmission security | HTTPS only in production, secure + httpOnly + SameSite cookies |

Other rules:
- No public sign-up.
- No PHI in URLs, logs or error messages. Records are referenced by ID only.
- Store only the last 4 digits of an SSN, never the full number.
- Session revoke: when a user is deactivated, all their sessions end at once.

> This is a demo. It is **not** HIPAA compliant: compliance also needs administrative and physical safeguards, risk analysis and business associate agreements.

## 7. Reports and KPIs

| KPI | Meaning |
|---|---|
| Days in A/R | Total A/R ÷ average daily charges |
| A/R aging | Balance in 0–30, 31–60, 61–90, 91–120, 120+ days, by payer |
| Clean claim rate | Claims paid on the first payer decision without a denial ÷ claims decided (the demo has no clearinghouse rejections, so "accepted on first submission" would always be 100%) |
| Denial rate | Claims with a denial on the first payer decision ÷ claims decided, by CARC reason |
| DNFB | Discharged, not final billed: encounters and dollars waiting to be billed |
| Net collection rate | Payments ÷ (charges − contractual adjustments), for settled visits (no claim still with the payer). Write-offs stay in the denominator |

## 8. Standards used

| Standard | Used for |
|---|---|
| ICD-10-CM | Diagnosis codes (public domain, CDC/CMS) |
| CPT / HCPCS Level II | Procedure and supply codes. CPT descriptions are AMA-copyrighted, so the app uses its own short labels |
| UB-04 revenue codes, bill type, admission type, point of origin, patient status | Facility claims |
| X12 837I / 837P (005010) | Claim files |
| X12 835 (005010) | Remittance files |
| CARC / RARC | Denial and adjustment reasons |
| NPI | Provider IDs, 10 digits with a Luhn check digit |

## 9. Milestones

| # | Milestone |
|---|---|
| 1 | Project setup, database, auth with 6 roles, app shell, seed data, audit log of logins |
| 2 | Patients, coverage, eligibility (mock), encounters |
| 3 | CDM, charge capture, coding |
| 4 | Claims: build, scrub, 837 files, UB-04 / CMS-1500 PDFs |
| 5 | 835 import, payment posting, ledger, denials queue |
| 6 | Statements, reports and KPI dashboard, audit log screen |
| 7 | Security pass (MFA, lockout), tests, README, deploy |
