import bcrypt from "bcryptjs";
import { z } from "zod";

export const BCRYPT_COST = 12;
export const hashPassword = (plain: string) => bcrypt.hash(plain, BCRYPT_COST);
export const verifyPassword = (plain: string, hash: string) => bcrypt.compare(plain, hash);

/** Used so that "unknown user" takes as long as "wrong password" (no hint about which usernames exist). */
export const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", BCRYPT_COST);

/** Owner password rule: at least 10 characters, with a letter and a digit. */
export const passwordRule = z
  .string()
  .min(10, "رمز عبور حداقل ۱۰ نویسه باشد")
  .max(128, "رمز عبور حداکثر ۱۲۸ نویسه باشد")
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), "رمز عبور باید هم حرف انگلیسی و هم عدد داشته باشد");

export const usernameRule = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{3,50}$/, "نام کاربری ۳ تا ۵۰ نویسه (حرف انگلیسی کوچک، عدد، نقطه، خط تیره یا زیرخط) باشد");
