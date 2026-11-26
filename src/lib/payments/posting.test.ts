import { adjustmentCategory } from "./codes";
import { ledgerBalances, planPosting, type PostingAdjustment } from "./posting";

const adj = (groupCode: string, reasonCode: string, amountCents: number): PostingAdjustment => ({
  groupCode,
  reasonCode,
  amountCents,
  category: adjustmentCategory(groupCode, reasonCode),
});

describe("adjustmentCategory", () => {
  it("posts contract codes, moves PR to the patient, and leaves denials open", () => {
    expect(adjustmentCategory("CO", "45")).toBe("CONTRACTUAL");
    expect(adjustmentCategory("CO", "253")).toBe("CONTRACTUAL");
    expect(adjustmentCategory("PR", "1")).toBe("PATIENT");
    expect(adjustmentCategory("CO", "50")).toBe("DENIAL");
    expect(adjustmentCategory("OA", "18")).toBe("DENIAL");
  });
});

describe("planPosting", () => {
  // Billed $1,510: paid $520, contract write-down $740, copay $250.
  const paid = {
    statusCode: "1",
    paidCents: 52_000,
    patientResponsibilityCents: 25_000,
    adjustments: [adj("CO", "45", 55_200), adj("CO", "45", 18_800), adj("PR", "3", 25_000)],
    replaced: false,
  };

  it("posts payment, one contractual line per reason, and a transfer pair", () => {
    const plan = planPosting(paid);
    expect(plan.status).toBe("PAID");
    expect(plan.deniedCents).toBe(0);
    expect(plan.entries.map((e) => [e.bucket, e.type, e.amountCents])).toEqual([
      ["INSURANCE", "INSURANCE_PAYMENT", -52_000],
      ["INSURANCE", "CONTRACTUAL_ADJUSTMENT", -74_000],
      ["INSURANCE", "TRANSFER", -25_000],
      ["PATIENT", "TRANSFER", 25_000],
    ]);
    // With the $1,510 charge, insurance owes nothing and the patient owes the copay.
    const balances = ledgerBalances([{ bucket: "INSURANCE", amountCents: 151_000 }, ...plan.entries]);
    expect(balances).toEqual({ insuranceCents: 0, patientCents: 25_000, totalCents: 25_000 });
  });

  it("leaves a denied line open and marks the claim partially paid", () => {
    const plan = planPosting({ ...paid, adjustments: [...paid.adjustments, adj("CO", "97", 9_500)] });
    expect(plan.status).toBe("PARTIALLY_PAID");
    expect(plan.deniedCents).toBe(9_500);
    expect(plan.entries.some((e) => e.reasonCode === "97")).toBe(false);
  });

  it("marks a fully denied claim DENIED and posts nothing", () => {
    const plan = planPosting({ statusCode: "4", paidCents: 0, patientResponsibilityCents: 0, adjustments: [adj("CO", "22", 151_000)], replaced: false });
    expect(plan).toEqual({ entries: [], deniedCents: 151_000, status: "DENIED" });
  });

  it("undoes an earlier posting exactly when the payer reverses it", () => {
    const original = planPosting(paid);
    const reversal = planPosting({
      statusCode: "22",
      paidCents: -paid.paidCents,
      patientResponsibilityCents: -paid.patientResponsibilityCents,
      adjustments: paid.adjustments.map((a) => ({ ...a, amountCents: -a.amountCents })),
      replaced: false,
    });
    expect(reversal.status).toBe("ACCEPTED");
    expect(ledgerBalances([...original.entries, ...reversal.entries])).toEqual({ insuranceCents: 0, patientCents: 0, totalCents: 0 });
    expect(planPosting({ ...paid, statusCode: "22", replaced: true }).status).toBe("CLOSED");
  });
});
