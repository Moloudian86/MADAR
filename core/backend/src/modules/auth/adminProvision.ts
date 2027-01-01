import { randomInt } from "crypto";
import { PrismaClient, Role } from "@prisma/client";
import { createFirstAdmin } from "./adminBootstrap";

/**
 * Non-interactive creation of the FIRST admin of ONE installation (for the future provisioning of new schools; also usable by hand).
 *
 *   npm run admin:provision -- --first-name "..." --last-name "..." --username "..." [--phone 0912...] [--json]
 *
 *  - Uses createFirstAdmin: same rules as  npm run admin:create  (username / phone checks, password rule, bcrypt).
 *  - The password is RANDOM (16 characters, no look-alike characters) and is shown exactly ONCE, in the output of the command. It is never stored in plain text,
 *    never written to a log and there is no default or shared password anywhere.
 *  - The account is created with mustChangePassword = true: the first login must choose a new password.
 *  - If an admin already exists (active or not) NOTHING is created or changed, and no password is generated.
 *  - It works on the database of the installation it is started in (DATABASE_URL of that installation's .env). It has no demo accounts and no seed.
 */
const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ", LOWER = "abcdefghijkmnopqrstuvwxyz", DIGITS = "23456789"; // no I, O, l, 0, 1
const ALL = UPPER + LOWER + DIGITS;

/** A random password with at least one capital letter, one small letter and one digit. `rnd(n)` returns an integer 0..n-1 (crypto.randomInt by default). */
export function generateTemporaryPassword(length = 16, rnd: (n: number) => number = (n) => randomInt(n)): string {
  if (length < 12 || length > 64) throw new Error("the temporary password length must be 12-64");
  const chars = [UPPER[rnd(UPPER.length)], LOWER[rnd(LOWER.length)], DIGITS[rnd(DIGITS.length)]];
  while (chars.length < length) chars.push(ALL[rnd(ALL.length)]);
  for (let i = chars.length - 1; i > 0; i--) { const j = rnd(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; } // Fisher-Yates
  return chars.join("");
}

export interface ProvisionInput { firstName: string; lastName: string; username: string; phone?: string }
export type ProvisionResult =
  | { status: "CREATED"; username: string; temporaryPassword: string }
  | { status: "EXISTS" | "INVALID" | "CONFLICT"; message: string };

export async function provisionFirstAdmin(db: Pick<PrismaClient, "user" | "$transaction">, input: ProvisionInput, generate: () => string = () => generateTemporaryPassword()): Promise<ProvisionResult> {
  // quick look first: when an admin exists we do not even generate a password
  if ((await db.user.count({ where: { role: Role.ADMIN } })) > 0) return { status: "EXISTS", message: "در این سیستم از قبل یک مدیر وجود دارد؛ چیزی ساخته یا تغییر داده نشد" };
  const temporaryPassword = generate();
  const r = await createFirstAdmin(db, { ...input, password: temporaryPassword, confirmPassword: temporaryPassword, mustChangePassword: true });
  if (r.ok) return { status: "CREATED", username: r.username, temporaryPassword };
  return { status: r.reason === "EXISTS" ? "EXISTS" : r.reason === "INVALID" ? "INVALID" : "CONFLICT", message: r.message };
}

export type ProvisionArgs = { ok: true; input: ProvisionInput; json: boolean } | { ok: false; message: string };
/** Reads  --first-name --last-name --username [--phone] [--json]  (values are checked again by createFirstAdmin). */
export function parseProvisionArgs(values: { "first-name"?: string; "last-name"?: string; username?: string; phone?: string; json?: boolean }): ProvisionArgs {
  const missing = (["first-name", "last-name", "username"] as const).filter((k) => !values[k]?.trim());
  if (missing.length) return { ok: false, message: `missing: ${missing.map((m) => "--" + m).join(", ")}` };
  return { ok: true, json: !!values.json, input: { firstName: values["first-name"]!, lastName: values["last-name"]!, username: values.username!, phone: values.phone } };
}
