import bcrypt from "bcryptjs";
import { PrismaClient, Role } from "@prisma/client";
import { checkUsername, normalizeMobile } from "../../utils/identifiers";
import { newPasswordRule } from "./auth.schema";

/**
 * The FIRST admin of the school. Used only by the terminal command  npm run admin:create  (there is no web route for it).
 *
 *  - Works only while the database has NO admin at all. If there is one (active or not), nothing is created and nothing is changed.
 *  - The login name is FREE (Persian / English letters, digits, . _ - ; a national code is fine; see checkUsername). The mobile number is optional contact information.
 *  - The password is stored with bcrypt (cost 10, like every other account). It is never returned and never logged.
 */
export type AdminInput = { firstName: string; lastName: string; username: string; phone?: string; password: string; confirmPassword: string; /** true = the admin must choose a new password at the first login (used with a temporary password). Default false = the old behaviour. */ mustChangePassword?: boolean };
export type AdminResult =
  | { ok: true; id: number; username: string }
  | { ok: false; reason: "EXISTS" | "INVALID" | "PHONE_USED" | "USERNAME_USED"; message: string };

const name = (v: string) => v.trim().replace(/\s+/g, " ");

export async function createFirstAdmin(db: Pick<PrismaClient, "user" | "$transaction">, input: AdminInput): Promise<AdminResult> {
  const firstName = name(input.firstName), lastName = name(input.lastName);
  if (firstName.length < 2 || firstName.length > 100) return { ok: false, reason: "INVALID", message: "نام باید بین ۲ تا ۱۰۰ حرف باشد" };
  if (lastName.length < 2 || lastName.length > 100) return { ok: false, reason: "INVALID", message: "نام خانوادگی باید بین ۲ تا ۱۰۰ حرف باشد" };
  const un = checkUsername(input.username ?? "");
  if (!un.ok) return { ok: false, reason: "INVALID", message: un.message };
  const username = un.value;
  const rawPhone = (input.phone ?? "").trim();
  const phone = rawPhone ? normalizeMobile(rawPhone) : null; // optional contact number
  if (rawPhone && !phone) return { ok: false, reason: "INVALID", message: "شمارهٔ موبایل معتبر نیست (مثل 09121234567) یا آن را خالی بگذارید" };
  const rule = newPasswordRule.safeParse(input.password);
  if (!rule.success) return { ok: false, reason: "INVALID", message: rule.error.issues[0].message };
  if (input.password !== input.confirmPassword) return { ok: false, reason: "INVALID", message: "تکرار رمز عبور با رمز یکی نیست" };

  const passwordHash = await bcrypt.hash(input.password, 10);
  return db.$transaction(async (tx) => {
    if ((await tx.user.count({ where: { role: Role.ADMIN } })) > 0) {
      return { ok: false, reason: "EXISTS", message: "در این سیستم از قبل یک مدیر وجود دارد؛ چیزی ساخته یا تغییر داده نشد" } as const;
    }
    if (await tx.user.findUnique({ where: { username }, select: { id: true } })) {
      return { ok: false, reason: "USERNAME_USED", message: "این نام کاربری قبلاً استفاده شده است" } as const;
    }
    if (phone && (await tx.user.findUnique({ where: { phone }, select: { id: true } }))) {
      return { ok: false, reason: "PHONE_USED", message: "این شمارهٔ موبایل برای حساب دیگری ثبت شده است" } as const;
    }
    const user = await tx.user.create({ data: { username, phone, passwordHash, role: Role.ADMIN, firstName, lastName, mustChangePassword: input.mustChangePassword ?? false }, select: { id: true } });
    return { ok: true, id: user.id, username } as const;
  });
}
