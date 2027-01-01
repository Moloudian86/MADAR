import { randomInt } from "crypto";

const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // no I, O (they look like 1, 0)
const LOWER = "abcdefghjkmnpqrstuvwxyz"; // no i, l, o
const DIGITS = "23456789"; // no 0, 1
const ALL = UPPER + LOWER + DIGITS;

const pick = (chars: string) => chars[randomInt(chars.length)];

/**
 * A random temporary password: 10 characters that are easy to read aloud (no 0/O/1/l/I),
 * always containing an upper-case letter, a lower-case letter and a digit.
 * Uses Node's crypto generator (not Math.random). It is hashed with bcrypt before it is stored.
 */
export function generateTempPassword(): string {
  const chars = [pick(UPPER), pick(LOWER), pick(DIGITS)];
  while (chars.length < 10) chars.push(pick(ALL));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1); // shuffle, so the pattern "Upper, lower, digit" is not always at the start
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}
