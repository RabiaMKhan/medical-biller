import { agingBucketIndex, agingTable, claimOutcomeStats, daysInAR, meetsBenchmark, netCollectionRate } from "./kpi";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const today = day("2026-11-27");

describe("A/R aging", () => {
  it("puts balances in buckets by days since the date of service", () => {
    expect(agingBucketIndex(day("2026-11-27"), today)).toBe(0);
    expect(agingBucketIndex(day("2026-10-28"), today)).toBe(0); // 30 days
    expect(agingBucketIndex(day("2026-10-27"), today)).toBe(1); // 31 days
    expect(agingBucketIndex(day("2026-07-01"), today)).toBe(4);
  });

  it("groups by payer, biggest first, with column totals", () => {
    const table = agingTable(
      [
        { group: "Medicare", serviceDate: day("2026-11-20"), cents: 10_000 },
        { group: "Lakeview", serviceDate: day("2026-09-01"), cents: 50_000 },
        { group: "Medicare", serviceDate: day("2026-07-01"), cents: 5_000 },
        { group: "Paid off", serviceDate: day("2026-11-01"), cents: 0 },
      ],
      today,
    );
    expect(table.rows.map((r) => r.group)).toEqual(["Lakeview", "Medicare"]);
    expect(table.rows[1].buckets).toEqual([10_000, 0, 0, 0, 5_000]);
    expect(table.totals).toEqual([10_000, 0, 50_000, 0, 5_000]);
    expect(table.totalCents).toBe(65_000);
  });
});

describe("KPIs", () => {
  it("days in A/R = A/R ÷ average daily charges", () => {
    expect(daysInAR(450_000, 900_000, 90)).toBe(45);
    expect(daysInAR(450_000, 0, 90)).toBeNull();
  });

  it("clean claim and denial rates use the first payer decision", () => {
    const stats = claimOutcomeStats([
      { decided: true, denials: [] },
      { decided: true, denials: [] },
      { decided: true, denials: [{ reasonCode: "50", cents: 42_000 }, { reasonCode: "50", cents: 1_000 }] },
      { decided: true, denials: [{ reasonCode: "4", cents: 9_500 }, { reasonCode: "50", cents: 2_000 }] },
      { decided: false, denials: [] }, // still with the payer: not counted
    ]);
    expect(stats).toMatchObject({ submitted: 5, decided: 4, clean: 2, denied: 2, cleanClaimRate: 0.5, denialRate: 0.5 });
    expect(stats.byReason).toEqual([
      { reasonCode: "50", claims: 2, cents: 45_000 },
      { reasonCode: "4", claims: 1, cents: 9_500 },
    ]);
  });

  it("net collection rate keeps write-offs in the denominator", () => {
    // $10,000 charges, $6,000 contractual: $4,000 collectable; $3,600 collected.
    expect(netCollectionRate(360_000, 1_000_000, 600_000)).toBeCloseTo(0.9);
    expect(netCollectionRate(0, 0, 0)).toBeNull();
  });

  it("compares against the benchmark in the right direction", () => {
    expect(meetsBenchmark("daysInAR", 42)).toBe(true);
    expect(meetsBenchmark("denialRate", 0.12)).toBe(false);
    expect(meetsBenchmark("netCollectionRate", 0.97)).toBe(true);
    expect(meetsBenchmark("cleanClaimRate", null)).toBeNull();
  });
});
