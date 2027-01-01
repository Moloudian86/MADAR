import { createHmac, randomBytes } from "crypto";
import { env } from "../config/env";

/** 32 symbols without look-alikes (no 0/O, 1/I): easy to read aloud and type. 24 symbols = 120 bits of randomness. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const BODY_LENGTH = 24;
const PREFIX = "MADAR";

/** A new random code, e.g.  MADAR-7KQ2-XH4P-9WZD-M3TB-C8VN-52FA. Show it once; store only its hash. */
export function generateActivationCode(): { code: string; hint: string } {
  const bytes = randomBytes(BODY_LENGTH);
  let body = "";
  for (const b of bytes) body += ALPHABET[b & 31]; // 256 is a multiple of 32: no bias
  const groups = body.match(/.{4}/g) as string[];
  return { code: `${PREFIX}-${groups.join("-")}`, hint: body.slice(-4) };
}

/** What a person may type: any case, with or without dashes / spaces / the MADAR prefix. */
export function normalizeActivationCode(input: string): string {
  let c = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (c.startsWith(PREFIX) && c.length === PREFIX.length + BODY_LENGTH) c = c.slice(PREFIX.length);
  return c;
}

/** Keyed hash (HMAC-SHA256 with ACTIVATION_CODE_PEPPER): a copy of the database alone cannot be used to guess or check codes. */
export const hashActivationCode = (input: string): string => createHmac("sha256", env.activationCodePepper).update(normalizeActivationCode(input)).digest("hex");

export type ActivationCodeStatus = "ACTIVE" | "USED" | "REVOKED" | "EXPIRED";
export function codeStatus(c: { usedAt: Date | null; revokedAt: Date | null; expiresAt: Date }, now: Date = new Date()): ActivationCodeStatus {
  if (c.usedAt) return "USED";
  if (c.revokedAt) return "REVOKED";
  if (c.expiresAt <= now) return "EXPIRED";
  return "ACTIVE";
}
