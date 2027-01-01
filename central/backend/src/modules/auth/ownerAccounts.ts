import { z } from "zod";
import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";
import { hashPassword, passwordRule, usernameRule } from "./passwords";

const createSchema = z.object({ username: usernameRule, displayName: z.string().trim().min(2).max(100), password: passwordRule });

/**
 * Creates the FIRST owner account (used by `npm run owner:create`; there is no sign-up page or API).
 * If an owner already exists nothing is created.
 */
export async function createFirstOwner(input: { username: string; displayName: string; password: string }) {
  const data = createSchema.parse(input);
  if ((await prisma.ownerUser.count()) > 0) throw ApiError.conflict("از قبل یک حساب مالک وجود دارد. برای تغییر رمز از دستور owner:password استفاده کنید.");
  const owner = await prisma.ownerUser.create({ data: { username: data.username, displayName: data.displayName, passwordHash: await hashPassword(data.password), passwordChangedAt: new Date() } });
  return { id: owner.id, username: owner.username };
}

/** Sets a new password from the terminal. Old login cookies stop working and any lock is cleared. */
export async function resetOwnerPassword(usernameInput: string, newPassword: string) {
  const username = usernameRule.parse(usernameInput);
  const password = passwordRule.parse(newPassword);
  const owner = await prisma.ownerUser.findUnique({ where: { username } });
  if (!owner) throw ApiError.notFound("حساب مالک با این نام کاربری وجود ندارد");
  await prisma.ownerUser.update({ where: { id: owner.id }, data: { passwordHash: await hashPassword(password), passwordChangedAt: new Date(), failedLoginCount: 0, lockedUntil: null } });
  return { id: owner.id, username };
}
