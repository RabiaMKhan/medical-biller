// One-time passwords an admin hands to new staff. The user must replace it at first sign-in.
// Letters and digits that can't be confused when read aloud or typed (no 0/O, 1/l/I).
const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** 16 random characters in 4 groups (xxxx-xxxx-xxxx-xxxx): about 92 bits, no modulo bias. */
export function generateTempPassword(random: (bytes: Uint8Array) => Uint8Array = (b) => crypto.getRandomValues(b)): string {
  const limit = 256 - (256 % ALPHABET.length); // reject bytes that would favour some characters
  const chars: string[] = [];
  while (chars.length < 16) {
    for (const byte of random(new Uint8Array(32))) {
      if (byte < limit && chars.length < 16) chars.push(ALPHABET[byte % ALPHABET.length]);
    }
  }
  return chars.join("").match(/.{4}/g)!.join("-");
}
