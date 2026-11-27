import { allocatePayment, isStatementDue, looksLikeCardNumber, noticeLabel, statementDueDate, summarizeVisit, type LedgerRow } from "./rules";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe("allocatePayment", () => {
  const visits = [
    { encounterId: "old", balanceCents: 4_000 },
    { encounterId: "paid", balanceCents: 0 },
    { encounterId: "new", balanceCents: 25_000 },
  ];

  it("pays the oldest visit first and skips visits with nothing owed", () => {
    expect(allocatePayment(visits, 10_000)).toEqual([
      { encounterId: "old", amountCents: 4_000 },
      { encounterId: "new", amountCents: 6_000 },
    ]);
  });

  it("refuses more than the patient owes, zero or fractions", () => {
    expect(() => allocatePayment(visits, 29_001)).toThrow();
    expect(() => allocatePayment(visits, 0)).toThrow();
    expect(() => allocatePayment(visits, 10.5)).toThrow();
    expect(allocatePayment(visits, 29_000)).toHaveLength(2);
  });
});

describe("statements", () => {
  it("is due when money is owed and the last statement is 28+ days old", () => {
    expect(isStatementDue(5_000, null, day("2026-11-27"))).toBe(true);
    expect(isStatementDue(5_000, day("2026-11-10"), day("2026-11-27"))).toBe(false);
    expect(isStatementDue(5_000, day("2026-10-30"), day("2026-11-27"))).toBe(true);
    expect(isStatementDue(0, null, day("2026-11-27"))).toBe(false);
  });

  it("escalates the notice and gives 30 days to pay", () => {
    expect([1, 2, 3, 4].map(noticeLabel)).toEqual(["Statement", "Second notice", "Final notice", "Final notice"]);
    expect(statementDueDate(day("2026-11-27"))).toEqual(day("2026-12-27"));
  });
});

describe("summarizeVisit", () => {
  // $1,510 billed: payer paid $520, wrote down $740, patient owes $250 copay and paid $100.
  const rows: LedgerRow[] = [
    { bucket: "INSURANCE", type: "CHARGE", amountCents: 151_000 },
    { bucket: "INSURANCE", type: "INSURANCE_PAYMENT", amountCents: -52_000 },
    { bucket: "INSURANCE", type: "CONTRACTUAL_ADJUSTMENT", amountCents: -74_000 },
    { bucket: "INSURANCE", type: "TRANSFER", amountCents: -25_000 },
    { bucket: "PATIENT", type: "TRANSFER", amountCents: 25_000 },
    { bucket: "PATIENT", type: "PATIENT_PAYMENT", amountCents: -10_000 },
  ];

  it("splits a visit into what insurance did and what the patient owes", () => {
    expect(summarizeVisit(rows)).toEqual({
      insurancePaidCents: 52_000,
      insuranceAdjustedCents: 74_000,
      insurancePendingCents: 0,
      patientShareCents: 25_000,
      patientPaidCents: 10_000,
      balanceCents: 15_000,
    });
  });

  it("shows self-pay charges as the patient's share", () => {
    expect(summarizeVisit([{ bucket: "PATIENT", type: "CHARGE", amountCents: 42_000 }])).toMatchObject({ patientShareCents: 42_000, balanceCents: 42_000, insurancePaidCents: 0 });
  });
});

describe("looksLikeCardNumber", () => {
  it("catches card numbers with spaces or dashes, not check numbers", () => {
    expect(looksLikeCardNumber("4111 1111 1111 1111")).toBe(true);
    expect(looksLikeCardNumber("4111-1111-1111-1111")).toBe(true);
    expect(looksLikeCardNumber("Check 10442")).toBe(false);
    expect(looksLikeCardNumber("AUTH 83KD92")).toBe(false);
  });
});
