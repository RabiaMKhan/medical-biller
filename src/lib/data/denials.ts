// Data access for the denials work queue (UC-14) and write-off approvals (UC-15).
import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { ClaimStatus } from "@/generated/prisma/enums";
import { auditUserAction } from "../audit";
import { db } from "../db";
import { hospitalToday } from "../dates";
import { DENIAL_STATUSES } from "../payments/codes";
import { assertCan, type CurrentUser } from "../session";

export const DENIAL_VIEWS = {
  open: { label: "Open denials" },
  appealed: { label: "Appealed" },
  writeoffs: { label: "Write-off approvals" },
} as const;
export type DenialView = keyof typeof DENIAL_VIEWS;

const STATUS_FOR_VIEW: Record<Exclude<DenialView, "writeoffs">, ClaimStatus[]> = {
  open: [...DENIAL_STATUSES],
  appealed: ["APPEALED"],
};

export const AGE_BUCKETS = { "0-30": [0, 30], "31-60": [31, 60], "61-90": [61, 90], "90+": [91, 100_000] } as const;
export type AgeBucket = keyof typeof AGE_BUCKETS;

const DAY_MS = 86_400_000;

export async function getDenialCounts(user: CurrentUser) {
  assertCan(user, { denial: ["read"] });
  const [open, appealed, writeoffs] = await Promise.all([
    db.claim.count({ where: { status: { in: STATUS_FOR_VIEW.open } } }),
    db.claim.count({ where: { status: "APPEALED" } }),
    db.adjustmentRequest.count({ where: { status: "PENDING" } }),
  ]);
  return { open, appealed, writeoffs };
}

/** Denied claims with their reasons, open balance and age (days since the payer's decision). */
export async function listDenials(user: CurrentUser, options: { view: Exclude<DenialView, "writeoffs">; reason: string | null; age: AgeBucket | null }) {
  assertCan(user, { denial: ["read"] });
  const today = hospitalToday();
  const where: Prisma.ClaimWhereInput = { status: { in: STATUS_FOR_VIEW[options.view] } };
  if (options.age) {
    const [min, max] = AGE_BUCKETS[options.age];
    where.adjudicatedAt = { lte: new Date(today.getTime() - min * DAY_MS), gte: new Date(today.getTime() - max * DAY_MS) };
  }

  const claims = await db.claim.findMany({
    where,
    orderBy: { adjudicatedAt: "asc" },
    take: 500,
    select: {
      id: true,
      claimNumber: true,
      type: true,
      status: true,
      frequencyCode: true,
      adjudicatedAt: true,
      totalChargeCents: true,
      payer: { select: { name: true } },
      encounter: { select: { accountNumber: true, patient: { select: { mrn: true, firstName: true, middleName: true, lastName: true } } } },
      replacedBy: { select: { id: true, claimNumber: true, status: true } },
      remittanceClaims: {
        where: { postingStatus: "POSTED" },
        orderBy: [{ remittance: { importedAt: "desc" } }, { sequence: "desc" }],
        take: 1,
        select: { adjustments: { where: { category: "DENIAL" }, select: { groupCode: true, reasonCode: true, amountCents: true } } },
      },
    },
  });
  const balances = await db.ledgerEntry.groupBy({
    by: ["claimId"],
    where: { claimId: { in: claims.map((c) => c.id) }, bucket: "INSURANCE" },
    _sum: { amountCents: true },
  });
  const balanceOf = new Map(balances.map((b) => [b.claimId, b._sum.amountCents ?? 0]));

  const rows = claims.map(({ remittanceClaims, ...claim }) => {
    const adjustments = remittanceClaims[0]?.adjustments ?? [];
    const reasons = new Map<string, { groupCode: string; reasonCode: string; amountCents: number }>();
    for (const a of adjustments) {
      const current = reasons.get(a.reasonCode);
      reasons.set(a.reasonCode, current ? { ...current, amountCents: current.amountCents + a.amountCents } : { ...a });
    }
    return {
      ...claim,
      reasons: [...reasons.values()],
      openCents: balanceOf.get(claim.id) ?? 0,
      ageDays: claim.adjudicatedAt ? Math.max(0, Math.round((today.getTime() - claim.adjudicatedAt.getTime()) / DAY_MS)) : null,
    };
  });

  // Reason chips count claims, before the reason filter is applied.
  const reasonCounts = new Map<string, number>();
  for (const row of rows) for (const r of row.reasons) reasonCounts.set(r.reasonCode, (reasonCounts.get(r.reasonCode) ?? 0) + 1);
  const filtered = options.reason ? rows.filter((row) => row.reasons.some((r) => r.reasonCode === options.reason)) : rows;

  await auditUserAction(user, { action: "VIEW", entityType: "DenialQueue", details: { view: options.view, reason: options.reason, age: options.age, resultCount: filtered.length } });
  return {
    rows: filtered,
    reasonCounts: [...reasonCounts.entries()].sort((a, b) => b[1] - a[1]),
    totalOpenCents: filtered.reduce((sum, row) => sum + row.openCents, 0),
  };
}

export async function listPendingWriteOffs(user: CurrentUser) {
  assertCan(user, { denial: ["read"] });
  const rows = await db.adjustmentRequest.findMany({
    where: { status: "PENDING" },
    orderBy: { requestedAt: "asc" },
    select: {
      id: true,
      amountCents: true,
      reasonCode: true,
      note: true,
      requestedAt: true,
      requestedById: true,
      requestedBy: { select: { name: true } },
      claim: {
        select: {
          id: true,
          claimNumber: true,
          status: true,
          payer: { select: { name: true } },
          encounter: { select: { patient: { select: { mrn: true, firstName: true, middleName: true, lastName: true } } } },
        },
      },
    },
  });
  await auditUserAction(user, { action: "VIEW", entityType: "WriteOffQueue", details: { resultCount: rows.length } });
  return rows;
}
