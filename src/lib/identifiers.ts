// US healthcare identifier rules. Used by the seed now and the claim scrubber later.

/**
 * NPI check digit: Luhn over the 9 base digits, with the "80840" prefix
 * (the NPI's issuer ID) counted as 24.
 */
function npiCheckDigit(base9: string): number {
  let sum = 24;
  for (let i = 0; i < 9; i++) {
    let digit = Number(base9[8 - i]);
    if (i % 2 === 0) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return (10 - (sum % 10)) % 10;
}

export function isValidNpi(npi: string): boolean {
  if (!/^[12]\d{9}$/.test(npi)) return false;
  return npiCheckDigit(npi.slice(0, 9)) === Number(npi[9]);
}

/** Build a valid NPI from 9 base digits (the first must be 1 or 2). */
export function npiFromBase(base9: string): string {
  if (!/^[12]\d{8}$/.test(base9)) throw new Error("NPI base must be 9 digits starting with 1 or 2");
  return base9 + npiCheckDigit(base9);
}

// Medicare Beneficiary Identifier (MBI): 11 characters, fixed pattern.
// Letters exclude S, L, O, I, B, Z so they can't be mistaken for digits.
const MBI_LETTER = "[AC-HJKMNP-RT-Y]";
const MBI_ALNUM = "[AC-HJKMNP-RT-Y0-9]";
const MBI_PATTERN = new RegExp(
  `^[1-9]${MBI_LETTER}${MBI_ALNUM}\\d${MBI_LETTER}${MBI_ALNUM}\\d${MBI_LETTER}${MBI_LETTER}\\d\\d$`,
);

export function isValidMbi(mbi: string): boolean {
  return MBI_PATTERN.test(mbi.replaceAll("-", "").toUpperCase());
}

/** ICD-10-CM codes are stored without the dot (R079) and shown with it (R07.9). */
export function formatIcd10(code: string): string {
  return code.length > 3 ? `${code.slice(0, 3)}.${code.slice(3)}` : code;
}
