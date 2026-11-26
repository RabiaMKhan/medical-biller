// Data access for the claims screens. Role check + VIEW audit, like the other modules.
import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { ClaimType } from "@/generated/prisma/enums";
import { auditUserAction } from "../audit";
import { addDays, hospitalToday } from "../dates";
import { db } from "../db";
import { assertCan, type CurrentUser } from "../session";

export const CLAIMS_PAGE_SIZE = 25;

export const CLAIM_VIEWS = {
  ready: { label: "Ready to bill" }, // coded encounters, no claims yet
  attention: { label: "Needs attention" }, // DRAFT: scrubber errors
  submit: { label: "Ready to submit" }, // SCRUBBED
  submitted: { label: "Submitted" },
} as const;
export type ClaimView = keyof typeof CLAIM_VIEWS;

const CLAIM_STATUS_FOR_VIEW: Record<Exclude<ClaimView, "ready">, Prisma.ClaimWhereInput> = {
  attention: { status: "DRAFT" },
  submit: { status: "SCRUBBED" },
  submitted: { status: { notIn: ["DRAFT", "SCRUBBED"] } },
};

export async function getClaimCounts(user: CurrentUser) {
  assertCan(user, { claim: ["read"] });
  const [ready, attention, submit, submitted] = await Promise.all([
    db.encounter.count({ where: { status: "CODED" } }),
    db.claim.count({ where: CLAIM_STATUS_FOR_VIEW.attention }),
    db.claim.count({ where: CLAIM_STATUS_FOR_VIEW.submit }),
    db.claim.count({ where: CLAIM_STATUS_FOR_VIEW.submitted }),
  ]);
  return { ready, attention, submit, submitted };
}

/** Coded encounters waiting for claims, oldest coding first, with the payer that will be billed. */
export async function listReadyToBill(user: CurrentUser, page: number) {
  assertCan(user, { claim: ["read"] });
  const rows = await db.encounter.findMany({
    where: { status: "CODED" },
    orderBy: [{ codedAt: "asc" }],
    skip: (page - 1) * CLAIMS_PAGE_SIZE,
    take: CLAIMS_PAGE_SIZE,
    select: {
      id: true,
      accountNumber: true,
      type: true,
      arrivedAt: true,
      codedAt: true,
      patient: {
        select: {
          id: true,
          mrn: true,
          firstName: true,
          middleName: true,
          lastName: true,
          coverages: {
            where: { priority: "PRIMARY" },
            select: { effectiveFrom: true, effectiveTo: true, payer: { select: { name: true } } },
          },
        },
      },
      charges: { select: { chargeType: true, totalCents: true } },
    },
  });

  await auditUserAction(user, { action: "VIEW", entityType: "ClaimQueue", details: { view: "ready", page, resultCount: rows.length } });

  return rows.map(({ patient: { coverages, ...patient }, charges, ...row }) => {
    const serviceDate = hospitalToday(row.arrivedAt);
    const coverage = coverages.find(
      (c) => c.effectiveFrom <= serviceDate && (!c.effectiveTo || c.effectiveTo >= serviceDate),
    );
    const sum = (type: "FACILITY" | "PROFESSIONAL") =>
      charges.filter((c) => c.chargeType === type).reduce((total, c) => total + c.totalCents, 0);
    return { ...row, patient, payerName: coverage?.payer.name ?? null, facilityCents: sum("FACILITY"), professionalCents: sum("PROFESSIONAL") };
  });
}

export async function listClaims(user: CurrentUser, options: { view: Exclude<ClaimView, "ready">; type: ClaimType | null; page: number }) {
  assertCan(user, { claim: ["read"] });
  const where: Prisma.ClaimWhereInput = { ...CLAIM_STATUS_FOR_VIEW[options.view], ...(options.type ? { type: options.type } : {}) };
  const [rows, total] = await Promise.all([
    db.claim.findMany({
      where,
      orderBy: options.view === "submitted" ? [{ submittedAt: "desc" }] : [{ statementFrom: "asc" }],
      skip: (options.page - 1) * CLAIMS_PAGE_SIZE,
      take: CLAIMS_PAGE_SIZE,
      select: {
        id: true,
        claimNumber: true,
        type: true,
        status: true,
        statementFrom: true,
        totalChargeCents: true,
        submittedAt: true,
        payer: { select: { name: true, timelyFilingDays: true } },
        renderingProvider: { select: { lastName: true, credential: true } },
        encounter: { select: { accountNumber: true, patient: { select: { mrn: true, firstName: true, middleName: true, lastName: true } } } },
        edits: { select: { severity: true } },
      },
    }),
    db.claim.count({ where }),
  ]);

  await auditUserAction(user, { action: "VIEW", entityType: "ClaimQueue", details: { view: options.view, type: options.type, page: options.page, resultCount: rows.length } });

  return {
    rows: rows.map(({ edits, ...row }) => ({
      ...row,
      errors: edits.filter((e) => e.severity === "ERROR").length,
      warnings: edits.filter((e) => e.severity === "WARNING").length,
      filingDeadline: addDays(row.statementFrom, row.payer.timelyFilingDays),
    })),
    total,
    pageCount: Math.max(1, Math.ceil(total / CLAIMS_PAGE_SIZE)),
  };
}

export async function getClaimDetail(user: CurrentUser, claimId: string) {
  assertCan(user, { claim: ["read"] });
  const claim = await db.claim.findUnique({
    where: { id: claimId },
    include: {
      lines: {
        orderBy: { lineNumber: "asc" },
        include: { charge: { select: { chargeMasterItem: { select: { chargeCode: true, description: true } } } } },
      },
      edits: { orderBy: [{ severity: "asc" }, { lineNumber: "asc" }] },
      payer: { select: { name: true, type: true, ediPayerId: true, timelyFilingDays: true, requiresPriorAuth: true } },
      coverage: { select: { priority: true, memberId: true, groupNumber: true, planName: true, subscriberRelationship: true } },
      attendingProvider: { select: { firstName: true, lastName: true, credential: true, npi: true } },
      renderingProvider: { select: { firstName: true, lastName: true, credential: true, npi: true } },
      createdBy: { select: { name: true } },
      submittedBy: { select: { name: true } },
      submission: { select: { id: true, fileName: true, interchangeControlNumber: true } },
      replaces: { select: { id: true, claimNumber: true, payerClaimControlNumber: true } },
      replacedBy: { select: { id: true, claimNumber: true, status: true } },
      encounter: {
        select: {
          id: true,
          accountNumber: true,
          type: true,
          status: true,
          patient: { select: { id: true, mrn: true, firstName: true, middleName: true, lastName: true, dateOfBirth: true, sex: true } },
          claims: { select: { id: true, claimNumber: true, type: true, status: true } },
        },
      },
    },
  });
  if (!claim) return null;

  await auditUserAction(user, { action: "VIEW", entityType: "Claim", entityId: claimId, patientId: claim.encounter.patient.id });
  return claim;
}

export type ClaimDetail = NonNullable<Awaited<ReturnType<typeof getClaimDetail>>>;

/** Claims on the encounter page. */
export async function getEncounterClaims(user: CurrentUser, encounterId: string) {
  assertCan(user, { claim: ["read"] });
  return db.claim.findMany({
    where: { encounterId },
    orderBy: [{ type: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      claimNumber: true,
      type: true,
      status: true,
      totalChargeCents: true,
      payer: { select: { name: true } },
      renderingProvider: { select: { lastName: true, credential: true } },
    },
  });
}

/** Descriptions for the codes on a claim (code sets aren't PHI). */
export async function describeDiagnoses(codes: string[]) {
  const rows = await db.diagnosisCode.findMany({ where: { code: { in: codes } }, select: { code: true, description: true } });
  return new Map(rows.map((r) => [r.code, r.description]));
}
