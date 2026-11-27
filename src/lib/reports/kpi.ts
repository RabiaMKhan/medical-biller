// Revenue cycle KPIs (requirements section 7). Pure functions over plain numbers, so each
// formula has a unit test and can be explained in one line.
import { hospitalToday } from "../dates";

export const AGING_BUCKETS = [
  { key: "0-30", label: "0–30 days", min: 0, max: 30 },
  { key: "31-60", label: "31–60", min: 31, max: 60 },
  { key: "61-90", label: "61–90", min: 61, max: 90 },
  { key: "91-120", label: "91–120", min: 91, max: 120 },
  { key: "120+", label: "Over 120", min: 121, max: Number.POSITIVE_INFINITY },
] as const;

const DAY_MS = 86_400_000;

/** Which aging bucket a balance falls in, counted from the date of service. */
export function agingBucketIndex(serviceDate: Date, today: Date): number {
  const days = Math.max(0, Math.round((today.getTime() - serviceDate.getTime()) / DAY_MS));
  return AGING_BUCKETS.findIndex((b) => days >= b.min && days <= b.max);
}

export type AgingItem = { group: string; serviceDate: Date; cents: number };
export type AgingRow = { group: string; buckets: number[]; totalCents: number };

/** A/R aging: open balances by group (payer) and age, biggest group first. */
export function agingTable(items: readonly AgingItem[], today: Date): { rows: AgingRow[]; totals: number[]; totalCents: number } {
  const groups = new Map<string, number[]>();
  for (const item of items) {
    const buckets = groups.get(item.group) ?? AGING_BUCKETS.map(() => 0);
    buckets[agingBucketIndex(item.serviceDate, today)] += item.cents;
    groups.set(item.group, buckets);
  }
  const rows = [...groups.entries()]
    .map(([group, buckets]) => ({ group, buckets, totalCents: buckets.reduce((a, b) => a + b, 0) }))
    .filter((row) => row.totalCents !== 0)
    .sort((a, b) => b.totalCents - a.totalCents);
  const totals = AGING_BUCKETS.map((_, i) => rows.reduce((sum, row) => sum + row.buckets[i], 0));
  return { rows, totals, totalCents: totals.reduce((a, b) => a + b, 0) };
}

/** Days in A/R = total A/R ÷ average daily charges over the window. */
export function daysInAR(arCents: number, chargesCents: number, windowDays: number): number | null {
  if (chargesCents <= 0 || windowDays <= 0) return null;
  return arCents / (chargesCents / windowDays);
}

export const rate = (numerator: number, denominator: number): number | null => (denominator > 0 ? numerator / denominator : null);

export type ClaimOutcome = { decided: boolean; denials: { reasonCode: string; cents: number }[] };

/**
 * From each claim's FIRST payer decision:
 * clean claim rate = decided with no denial ÷ decided; denial rate = decided with a denial ÷ decided.
 */
export function claimOutcomeStats(claims: readonly ClaimOutcome[]) {
  const decided = claims.filter((c) => c.decided);
  const denied = decided.filter((c) => c.denials.length > 0);
  const byReason = new Map<string, { reasonCode: string; claims: number; cents: number }>();
  for (const claim of denied) {
    const seen = new Set<string>();
    for (const d of claim.denials) {
      const row = byReason.get(d.reasonCode) ?? { reasonCode: d.reasonCode, claims: 0, cents: 0 };
      row.cents += d.cents;
      if (!seen.has(d.reasonCode)) row.claims += 1;
      seen.add(d.reasonCode);
      byReason.set(d.reasonCode, row);
    }
  }
  return {
    submitted: claims.length,
    decided: decided.length,
    clean: decided.length - denied.length,
    denied: denied.length,
    cleanClaimRate: rate(decided.length - denied.length, decided.length),
    denialRate: rate(denied.length, decided.length),
    byReason: [...byReason.values()].sort((a, b) => b.claims - a.claims || b.cents - a.cents),
  };
}

/**
 * Net collection rate = payments ÷ (charges − contractual adjustments).
 * Denial write-offs stay in the denominator: they are money the hospital should have collected.
 */
export function netCollectionRate(paymentsCents: number, chargesCents: number, contractualCents: number): number | null {
  return rate(paymentsCents, chargesCents - contractualCents);
}

export type BenchmarkKey = "daysInAR" | "cleanClaimRate" | "denialRate" | "netCollectionRate";

/** Common industry targets (HFMA/MGMA-style rules of thumb), shown next to each KPI. */
export const BENCHMARKS: Record<BenchmarkKey, { target: number; better: "lower" | "higher"; label: string }> = {
  daysInAR: { target: 50, better: "lower", label: "Target: under 50 days" },
  cleanClaimRate: { target: 0.95, better: "higher", label: "Target: 95% or more" },
  denialRate: { target: 0.05, better: "lower", label: "Target: under 5%" },
  netCollectionRate: { target: 0.95, better: "higher", label: "Target: 95% or more" },
};

export function meetsBenchmark(key: BenchmarkKey, value: number | null): boolean | null {
  if (value === null) return null;
  const { target, better } = BENCHMARKS[key];
  return better === "lower" ? value < target : value >= target;
}

/** DNFB threshold: a visit discharged more than this many days ago and not billed is late. */
export const DNFB_LATE_DAYS = 4;

export const daysSince = (date: Date, today: Date = hospitalToday()) => Math.max(0, Math.round((today.getTime() - hospitalToday(date).getTime()) / DAY_MS));
