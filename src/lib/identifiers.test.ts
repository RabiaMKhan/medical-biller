/** @jest-environment node */
import { formatIcd10, isValidMbi, isValidNpi, npiFromBase } from "./identifiers";

describe("NPI", () => {
  it("accepts the CMS example NPI", () => {
    expect(isValidNpi("1234567893")).toBe(true);
  });

  it("rejects a wrong check digit, wrong length or wrong first digit", () => {
    expect(isValidNpi("1234567890")).toBe(false);
    expect(isValidNpi("123456789")).toBe(false);
    expect(isValidNpi("3234567893")).toBe(false);
    expect(isValidNpi("12345678a3")).toBe(false);
  });

  it("builds valid NPIs from 9 base digits", () => {
    expect(npiFromBase("123456789")).toBe("1234567893");
    for (const base of ["100000000", "198765432", "212345678"]) {
      expect(isValidNpi(npiFromBase(base))).toBe(true);
    }
  });
});

describe("Medicare Beneficiary Identifier", () => {
  it("accepts the CMS example format, with or without dashes", () => {
    expect(isValidMbi("1EG4TE5MK73")).toBe(true);
    expect(isValidMbi("1EG4-TE5-MK73")).toBe(true);
  });

  it("rejects letters that look like digits and wrong lengths", () => {
    expect(isValidMbi("1SG4TE5MK73")).toBe(false); // S not allowed
    expect(isValidMbi("0EG4TE5MK73")).toBe(false); // first digit can't be 0
    expect(isValidMbi("1EG4TE5MK7")).toBe(false);
  });
});

describe("ICD-10-CM display", () => {
  it("adds the dot after the third character", () => {
    expect(formatIcd10("R079")).toBe("R07.9");
    expect(formatIcd10("S93401A")).toBe("S93.401A");
    expect(formatIcd10("I10")).toBe("I10");
  });
});
