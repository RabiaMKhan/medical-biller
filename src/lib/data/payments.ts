// Data access for the payments screens and the account ledger. Role check + VIEW audit.
import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { auditUserAction } from "../audit";
import { db } from "../db";
import { ledgerBalances } from "../payments/posting";
import { assertCan, type CurrentUser } from "../session";

export const PAYMENTS_PAGE_SIZE = 25;

export async function getPaymentCounts(user: CurrentUser) {
  assertCan(user, { payment: ["read"] });
  const [remittances, needsMatching, waiting] = await Promise.all([
    db.remittance.count(),
    db.remittanceClaim.count({ where: { postingStatus: { in: ["UNMATCHED", "EXCEPTION"] } } }),
    db.claim.count({ where: { status: { in: ["SUBMITTED", "ACCEPTED", "APPEALED"] } } }),
  ]);
  return { remittances, needsMatching, waiting };
}

export async function listRemittances(user: CurrentUser, page: number) {
  assertCan(user, { payment: ["read"] });
  const [rows, total] = await Promise.all([
    db.remittance.findMany({
      orderBy: { importedAt: "desc" },
      skip: (page - 1) * PAYMENTS_PAGE_SIZE,
      take: PAYMENTS_PAGE_SIZE,
      select: {
        id: true,
        fileName: true,
        source: true,
        payerName: true,
        traceNumber: true,
        paymentMethod: true,
        paymentCents: true,
        paymentDate: true,
        importedAt: true,
        importedBy: { select: { name: true } },
        payer: { select: { name: true } },
        claims: { select: { postingStatus: true } },
      },
    }),
    db.remittance.count(),
  ]);
  await auditUserAction(user, { action: "VIEW", entityType: "RemittanceList", details: { page, resultCount: rows.length } });
  return {
    rows: rows.map(({ claims, ...row }) => ({
      ...row,
      claimCount: claims.length,
      openCount: claims.filter((c) => c.postingStatus === "UNMATCHED" || c.postingStatus === "EXCEPTION").length,
    })),
    pageCount: Math.max(1, Math.ceil(total / PAYMENTS_PAGE_SIZE)),
  };
}

const patientSelect = { select: { id: true, mrn: true, firstName: true, middleName: true, lastName: true } } as const;

export async function getRemittanceDetail(user: CurrentUser, remittanceId: string) {
  assertCan(user, { payment: ["read"] });
  const remittance = await db.remittance.findUnique({
    where: { id: remittanceId },
    select: {
      id: true,
      fileName: true,
      source: true,
      payerName: true,
      payerIdentifier: true,
      traceNumber: true,
      paymentMethod: true,
      paymentCents: true,
      paymentDate: true,
      providerAdjustments: true,
      importedAt: true,
      importedBy: { select: { name: true } },
      payer: { select: { name: true, ediPayerId: true } },
      claims: {
        orderBy: { sequence: "asc" },
        include: {
          adjustments: true,
          lines: { orderBy: { sequence: "asc" } },
          postedBy: { select: { name: true } },
          claim: { select: { id: true, claimNumber: true, type: true, status: true, encounter: { select: { accountNumber: true, patient: patientSelect } } } },
        },
      },
    },
  });
  if (!remittance) return null;
  await auditUserAction(user, { action: "VIEW", entityType: "Remittance", entityId: remittanceId, details: { claims: remittance.claims.length } });
  return remittance;
}

export type RemittanceDetail = NonNullable<Awaited<ReturnType<typeof getRemittanceDetail>>>;

/** 835 claims a person has to look at: no matching claim, or something unusual. */
export async function listNeedsMatching(user: CurrentUser) {
  assertCan(user, { payment: ["read"] });
  const rows = await db.remittanceClaim.findMany({
    where: { postingStatus: { in: ["UNMATCHED", "EXCEPTION"] } },
    orderBy: [{ remittance: { importedAt: "asc" } }, { sequence: "asc" }],
    take: 200,
    select: {
      id: true,
      patientControlNumber: true,
      patientName: true,
      statusCode: true,
      chargeCents: true,
      paidCents: true,
      postingStatus: true,
      exceptionReason: true,
      claim: { select: { id: true, claimNumber: true } },
      remittance: { select: { id: true, payerName: true, traceNumber: true, paymentDate: true } },
    },
  });
  await auditUserAction(user, { action: "VIEW", entityType: "RemittanceQueue", details: { resultCount: rows.length } });
  return rows;
}

/** The 835 file as received, for download (the route logs it as an EXPORT). */
export async function getRemittanceFile(user: CurrentUser, remittanceId: string) {
  assertCan(user, { payment: ["read"] });
  return db.remittance.findUnique({ where: { id: remittanceId }, select: { id: true, fileName: true, content: true, claims: { select: { claimId: true } } } });
}

const ledgerSelect = {
  id: true,
  bucket: true,
  type: true,
  amountCents: true,
  groupCode: true,
  reasonCode: true,
  description: true,
  postedAt: true,
  reversesEntryId: true,
  claim: { select: { id: true, claimNumber: true } },
  postedBy: { select: { name: true } },
} satisfies Prisma.LedgerEntrySelect;

/** The hospital account ledger for one visit, with balances computed from the rows. */
export async function getEncounterAccount(user: CurrentUser, encounterId: string) {
  assertCan(user, { payment: ["read"] });
  const entries = await db.ledgerEntry.findMany({ where: { encounterId }, orderBy: [{ postedAt: "asc" }, { id: "asc" }], select: ledgerSelect });
  return { entries, ...ledgerBalances(entries) };
}

/** Payments, ledger, notes and write-offs for one claim (claim page). */
export async function getClaimFollowUp(user: CurrentUser, claimId: string) {
  assertCan(user, { payment: ["read"] });
  const [entries, remittances, notes, writeOffs] = await Promise.all([
    db.ledgerEntry.findMany({ where: { claimId }, orderBy: [{ postedAt: "asc" }, { id: "asc" }], select: ledgerSelect }),
    db.remittanceClaim.findMany({
      where: { claimId, postingStatus: "POSTED" },
      orderBy: [{ remittance: { importedAt: "asc" } }, { sequence: "asc" }],
      include: { adjustments: true, lines: { orderBy: { sequence: "asc" } }, remittance: { select: { id: true, traceNumber: true, paymentDate: true } } },
    }),
    db.claimNote.findMany({ where: { claimId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, kind: true, text: true, createdAt: true, author: { select: { name: true } } } }),
    db.adjustmentRequest.findMany({
      where: { claimId },
      orderBy: { requestedAt: "asc" },
      select: { id: true, amountCents: true, reasonCode: true, note: true, status: true, requestedAt: true, decidedAt: true, decisionNote: true, requestedBy: { select: { name: true } }, decidedBy: { select: { name: true } } },
    }),
  ]);
  const balances = ledgerBalances(entries);
  const reversed = new Set(entries.map((e) => e.reversesEntryId).filter(Boolean));
  // The payer decision in force: the latest one that hasn't been reversed.
  const decisions = remittances.filter((r) => r.statusCode !== "22");
  const inForce = decisions.length > remittances.length - decisions.length ? decisions[decisions.length - 1] : null;
  const deniedReasons = inForce ? [...new Set(inForce.adjustments.filter((a) => a.category === "DENIAL").map((a) => a.reasonCode))] : [];
  const pendingWriteOffCents = writeOffs.filter((w) => w.status === "PENDING").reduce((sum, w) => sum + w.amountCents, 0);
  return { entries, reversed, remittances, notes, writeOffs, inForce, deniedReasons, pendingWriteOffCents, ...balances };
}

export type ClaimFollowUp = Awaited<ReturnType<typeof getClaimFollowUp>>;
