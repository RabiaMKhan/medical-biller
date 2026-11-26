/** @jest-environment node */
import { dollarsToCents, formatCents, sumCents } from "./money";

describe("money", () => {
  it("formats cents as US dollars", () => {
    expect(formatCents(123456)).toBe("$1,234.56");
    expect(formatCents(5)).toBe("$0.05");
    expect(formatCents(-0)).toBe("$0.00"); // a negated zero total
    expect(formatCents(-2500)).toBe("-$25.00");
  });

  it("parses dollar input into exact cents", () => {
    expect(dollarsToCents("1,234.56")).toBe(123456);
    expect(dollarsToCents("$99.99")).toBe(9999);
    expect(dollarsToCents("0.1")).toBe(10);
    expect(dollarsToCents("12")).toBe(1200);
    expect(dollarsToCents("-$40.5")).toBe(-4050);
  });

  it("avoids floating point errors that would unbalance a ledger", () => {
    expect(0.1 + 0.2).not.toBe(0.3); // why we never use floats
    expect(sumCents([dollarsToCents("0.10"), dollarsToCents("0.20")])).toBe(30);
  });

  it("rejects invalid amounts", () => {
    for (const bad of ["", "abc", "1.234", "1,23.00", "12.3.4"]) {
      expect(() => dollarsToCents(bad)).toThrow();
    }
    expect(() => formatCents(10.5)).toThrow();
    expect(() => sumCents([100, 0.5])).toThrow();
  });
});
