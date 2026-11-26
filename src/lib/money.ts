// Money is always integer cents. Floats can't represent 0.10 exactly,
// and a billing system must balance to the cent.

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function formatCents(cents: number): string {
  if (!Number.isSafeInteger(cents)) throw new Error(`Amount must be whole cents, got ${cents}`);
  // -0 (from negating a zero total) would print as "-$0.00".
  return usd.format((cents || 0) / 100);
}

const DOLLARS_PATTERN = /^-?(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/;

/** Parse user input like "1,234.5" or "$99.99" into cents, without float math. */
export function dollarsToCents(input: string): number {
  const cleaned = input.trim().replace(/^\$/, "").replace(/^-\$/, "-");
  if (!DOLLARS_PATTERN.test(cleaned)) throw new Error(`Not a valid dollar amount: "${input}"`);

  const negative = cleaned.startsWith("-");
  const [whole, fraction = ""] = cleaned.replace("-", "").replaceAll(",", "").split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) throw new Error(`Amount too large: "${input}"`);
  return negative ? -cents : cents;
}

/** Sum of cent amounts. Throws on non-integers so a float can't sneak into a total. */
export function sumCents(amounts: readonly number[]): number {
  return amounts.reduce((total, amount) => {
    if (!Number.isSafeInteger(amount)) throw new Error(`Amount must be whole cents, got ${amount}`);
    return total + amount;
  }, 0);
}
