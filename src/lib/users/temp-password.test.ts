import { generateTempPassword } from "./temp-password";

describe("generateTempPassword", () => {
  it("makes 4 groups of 4 unambiguous characters", () => {
    const password = generateTempPassword();
    expect(password).toMatch(/^[a-km-np-zA-HJ-NP-Z2-9]{4}(-[a-km-np-zA-HJ-NP-Z2-9]{4}){3}$/);
    expect(password).toHaveLength(19); // above the 12-character minimum
  });

  it("is different every time", () => {
    const seen = new Set(Array.from({ length: 200 }, () => generateTempPassword()));
    expect(seen.size).toBe(200);
  });

  it("skips random bytes that would bias the alphabet", () => {
    // Only bytes ≥ 220 at first (all rejected for a 55-character alphabet), then usable ones.
    let call = 0;
    const random = (bytes: Uint8Array) => bytes.fill(call++ === 0 ? 250 : 0);
    expect(generateTempPassword(random)).toBe("aaaa-aaaa-aaaa-aaaa");
  });
});
