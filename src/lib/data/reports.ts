// KPI report data (UC-17). Aggregates only: no patient names leave this module.
import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { auditUserAction } from "../audit";
import { addDays, hospitalToday, parseHospitalDateTime, toDateInput } from "../dates";
import { db } from "../db";
import { agingTable, claimOutcomeStats, daysInAR, daysSince, DNFB_LATE_DAYS, netCollectionRate } from "../reports/kpi";
import { assertCan, type CurrentUser } from "../session";

export const SELF_PAY = "self-pay";
export const DAYS_IN_AR_WINDOW = 90;
export const PATIENT_GROUP = "Patients (self-pay and after insurance)";

export type ReportFilters = { payer: string | null; from: Date; to: Date };

/** Hospital-clock day boundaries for timestamp columns. */
const startOf = (day: Date) => parseHospitalDateTime(`${toDateInput(day)}T00:00`) ?? day;

export async function getRevenueReport(user: CurrentUser, filters: ReportFilters) {
  assertCan(user, { report: ["read"] });
  const today = hospitalToday();
  const selfPay = filters.payer === SELF_PAY;
  const payerId = filters.payer && !selfPay ? filters.payer : null;

  // ── A/R as of today, aged from the date of service ──
  const [insuranceSums, patientSums] = await Promise.all([
    selfPay ? [] : db.ledgerEntry.groupBy({ by: ["claimId"], where: { bucket: "INSURANCE", ...(payerId ? { claim: { payerId } } : {}) }, _sum: { amountCents: true } }),
    payerId ? [] : db.ledgerEntry.groupBy({ by: ["encounterId"], where: { bucket: "PATIENT" }, _sum: { amountCents: true } }),
  ]);
  const openClaims = insuranceSums.filter((s) => s.claimId && (s._sum.amountCents ?? 0) !== 0);
  const openVisits = patientSums.filter((s) => (s._sum.amountCents ?? 0) !== 0);
  const [claims, visits] = await Promise.all([
    db.claim.findMany({ where: { id: { in: openClaims.map((s) => s.claimId!) } }, select: { id: true, statementFrom: true, payer: { select: { name: true } } } }),
    db.encounter.findMany({ where: { id: { in: openVisits.map((s) => s.encounterId) } }, select: { id: true, arrivedAt: true } }),
  ]);
  const claimById = new Map(claims.map((c) => [c.id, c]));
  const visitById = new Map(visits.map((v) => [v.id, v]));
  const aging = agingTable(
    [
      ...openClaims.map((s) => ({ group: claimById.get(s.claimId!)!.payer.name, serviceDate: claimById.get(s.claimId!)!.statementFrom, cents: s._sum.amountCents ?? 0 })),
      ...openVisits.map((s) => ({ group: PATIENT_GROUP, serviceDate: hospitalToday(visitById.get(s.encounterId)!.arrivedAt), cents: s._sum.amountCents ?? 0 })),
    ],
    today,
  );

  // ── Days in A/R: A/R ÷ average daily charges billed in the last 90 days ──
  const scope: Prisma.LedgerEntryWhereInput = payerId ? { claim: { payerId } } : selfPay ? { bucket: "PATIENT", claimId: null } : {};
  const since = startOf(addDays(today, -DAYS_IN_AR_WINDOW));
  const [billed, moved] = await Promise.all([
    db.ledgerEntry.aggregate({ where: { ...scope, type: "CHARGE", postedAt: { gte: since } }, _sum: { amountCents: true } }),
    // Charges moved to a replacement claim are billed twice in the ledger: take the move back out.
    db.ledgerEntry.aggregate({ where: { ...scope, type: "REVERSAL", reverses: { type: "CHARGE" }, postedAt: { gte: since } }, _sum: { amountCents: true } }),
  ]);
  const chargesBilled = (billed._sum.amountCents ?? 0) + (moved._sum.amountCents ?? 0);

  // ── Clean claim and denial rates: original claims with service in the period, first payer decision ──
  const periodClaims = await db.claim.findMany({
    where: {
      frequencyCode: "1",
      statementFrom: { gte: filters.from, lte: filters.to },
      status: { notIn: ["DRAFT", "SCRUBBED"] },
      ...(payerId ? { payerId } : {}),
      ...(selfPay ? { id: { in: [] } } : {}),
    },
    select: {
      remittanceClaims: {
        where: { postingStatus: "POSTED", statusCode: { not: "22" } },
        orderBy: [{ remittance: { importedAt: "asc" } }, { sequence: "asc" }],
        take: 1,
        select: { adjustments: { where: { category: "DENIAL" }, select: { reasonCode: true, amountCents: true } } },
      },
    },
  });
  const outcomes = claimOutcomeStats(
    periodClaims.map((c) => ({
      decided: c.remittanceClaims.length > 0,
      denials: (c.remittanceClaims[0]?.adjustments ?? []).map((a) => ({ reasonCode: a.reasonCode, cents: a.amountCents })),
    })),
  );

  // ── Collections for settled visits in the period: every payer decision is in ──
  // (a claim still with the payer has charges but no payment yet, which would drag the rate down)
  const periodEntries = await db.ledgerEntry.findMany({
    where: {
      ...scope,
      encounter: {
        arrivedAt: { gte: startOf(filters.from), lt: startOf(addDays(filters.to, 1)) },
        claims: { none: { status: { in: ["DRAFT", "SCRUBBED", "SUBMITTED", "ACCEPTED", "APPEALED"] } } },
      },
    },
    select: { type: true, bucket: true, amountCents: true, reverses: { select: { type: true } } },
  });
  const sum = (filter: (e: (typeof periodEntries)[number]) => boolean) => periodEntries.filter(filter).reduce((total, e) => total + e.amountCents, 0);
  const collections = {
    chargesCents: sum((e) => e.type === "CHARGE" || (e.type === "REVERSAL" && e.reverses?.type === "CHARGE")),
    contractualCents: -sum((e) => e.type === "CONTRACTUAL_ADJUSTMENT") || 0,
    insurancePaidCents: -sum((e) => e.type === "INSURANCE_PAYMENT") || 0,
    patientPaidCents: -sum((e) => e.type === "PATIENT_PAYMENT") || 0,
    writtenOffCents: -sum((e) => e.type === "WRITE_OFF") || 0,
    // With a payer filter, the patient's share isn't the payer's to pay.
    toPatientCents: payerId ? sum((e) => e.type === "TRANSFER" && e.bucket === "PATIENT") : 0,
  };
  const paid = collections.insurancePaidCents + (payerId ? 0 : collections.patientPaidCents);
  const ncr = netCollectionRate(paid, collections.chargesCents - collections.toPatientCents, collections.contractualCents);

  // ── DNFB: discharged, not final billed (no payer yet, so not filtered by payer) ──
  const unbilled = await db.encounter.findMany({
    where: { status: { in: ["DISCHARGED", "CODED"] } },
    select: { status: true, dischargedAt: true, arrivedAt: true, charges: { select: { totalCents: true } } },
  });
  const dnfb = (["DISCHARGED", "CODED"] as const).map((status) => {
    const rows = unbilled.filter((e) => e.status === status);
    return {
      status,
      visits: rows.length,
      cents: rows.reduce((total, e) => total + e.charges.reduce((s, c) => s + c.totalCents, 0), 0),
      late: rows.filter((e) => daysSince(e.dischargedAt ?? e.arrivedAt, today) > DNFB_LATE_DAYS).length,
    };
  });

  await auditUserAction(user, {
    action: "VIEW",
    entityType: "Report",
    details: { report: "revenue-cycle", payer: filters.payer, from: toDateInput(filters.from), to: toDateInput(filters.to) },
  });

  return {
    today,
    aging,
    daysInAR: daysInAR(aging.totalCents, chargesBilled, DAYS_IN_AR_WINDOW),
    chargesBilledCents: chargesBilled,
    outcomes,
    collections: { ...collections, ncr },
    dnfb,
  };
}

export type RevenueReport = Awaited<ReturnType<typeof getRevenueReport>>;

export function listReportPayers() {
  return db.payer.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
}
