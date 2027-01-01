import jwt from "jsonwebtoken";
import { prisma } from "../../config/prisma";
import { env } from "../../config/env";
import { ApiError } from "../../utils/ApiError";
import { DUMMY_HASH, verifyPassword } from "./passwords";

export const MAX_FAILED_LOGINS = 5;
export const LOCK_MINUTES = 15;
const ISSUER = "madar-central";
const AUDIENCE = "madar-central-owner";
/** One message for every kind of failure (wrong password, unknown user, disabled or locked account). */
const LOGIN_FAILED = "نام کاربری یا رمز عبور اشتباه است، یا حساب موقتاً قفل شده است";

export interface OwnerSession { id: number; username: string; displayName: string }

/** Signs the login token. `pc` = when the password last changed: a token from before that moment is refused. */
export function signOwnerToken(owner: { id: number; passwordChangedAt: Date | null }): string {
  return jwt.sign({ pc: owner.passwordChangedAt ? Math.floor(owner.passwordChangedAt.getTime() / 1000) : 0 }, env.jwtSecret, {
    subject: String(owner.id), issuer: ISSUER, audience: AUDIENCE, expiresIn: env.jwtExpiresIn as jwt.SignOptions["expiresIn"], algorithm: "HS256",
  });
}

export function readOwnerToken(token: string): { id: number; pc: number; exp: number } | null {
  try {
    const p = jwt.verify(token, env.jwtSecret, { issuer: ISSUER, audience: AUDIENCE, algorithms: ["HS256"] }) as jwt.JwtPayload;
    const id = Number(p.sub);
    if (!Number.isInteger(id) || id <= 0 || typeof p.exp !== "number") return null;
    return { id, pc: typeof p.pc === "number" ? p.pc : 0, exp: p.exp };
  } catch {
    return null;
  }
}

/** The account behind a valid token (active, token newer than the last password change), or null. */
export async function ownerFromToken(token: string): Promise<(OwnerSession & { exp: number }) | null> {
  const t = readOwnerToken(token);
  if (!t) return null;
  const owner = await prisma.ownerUser.findUnique({ where: { id: t.id } });
  if (!owner || !owner.isActive) return null;
  const pc = owner.passwordChangedAt ? Math.floor(owner.passwordChangedAt.getTime() / 1000) : 0;
  if (t.pc !== pc) return null;
  return { id: owner.id, username: owner.username, displayName: owner.displayName, exp: t.exp };
}

export async function login(usernameInput: string, password: string, now: Date = new Date()): Promise<{ token: string; owner: OwnerSession }> {
  const username = usernameInput.trim().toLowerCase();
  const owner = await prisma.ownerUser.findUnique({ where: { username } });
  const locked = !!owner?.lockedUntil && owner.lockedUntil > now;
  const passwordOk = await verifyPassword(password, owner?.passwordHash ?? DUMMY_HASH); // always run: same time for every case
  if (!owner || !owner.isActive || locked || !passwordOk) {
    if (owner && owner.isActive && !locked) {
      const failed = owner.failedLoginCount + 1;
      const lock = failed >= MAX_FAILED_LOGINS;
      await prisma.ownerUser.update({ where: { id: owner.id }, data: lock ? { failedLoginCount: 0, lockedUntil: new Date(now.getTime() + LOCK_MINUTES * 60_000) } : { failedLoginCount: failed } });
    }
    throw ApiError.unauthorized(LOGIN_FAILED, "LOGIN_FAILED");
  }
  await prisma.ownerUser.update({ where: { id: owner.id }, data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: now } });
  return { token: signOwnerToken(owner), owner: { id: owner.id, username: owner.username, displayName: owner.displayName } };
}
