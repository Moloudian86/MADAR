import { z } from "zod";
import { checkUsername, cleanUsername, parseLoginIdentifier } from "../../utils/identifiers";
import { mobileSchema } from "../../utils/validators";

export const IDENTIFIER_HINT = "نام کاربری را وارد کنید";

/**
 * ONE box for both kinds of login:
 *   mobile number  -> admin / teacher / parent
 *   student code   -> student
 * The client never says which ROLE it wants; the role always comes from the database (see auth.service).
 */
export const loginSchema = z
  .object({ identifier: z.string().trim().min(1, IDENTIFIER_HINT).max(100), password: z.string().min(1).max(200) })
  .transform((v) => ({
    /** the usual kinds (national code / mobile / student code), or null when the text is none of them (then it can only be an admin username) */
    identifier: parseLoginIdentifier(v.identifier),
    /** the same text as an ADMIN username candidate (any text; looked up FIRST by the login) */
    username: cleanUsername(v.identifier),
    password: v.password,
  }));

/** Free admin login name (see checkUsername). Returns the cleaned name; the message says exactly what is wrong. */
export const usernameSchema = z.string().max(200, "نام کاربری نباید بیشتر از ۵۰ کاراکتر باشد").transform((raw, ctx) => {
  const r = checkUsername(raw);
  if (!r.ok) { ctx.addIssue({ code: z.ZodIssueCode.custom, message: r.message }); return z.NEVER; }
  return r.value;
});

/** Password rule: 8–64 characters, at least one letter and one digit. */
export const newPasswordRule = z
  .string()
  .min(8, "رمز جدید باید حداقل ۸ کاراکتر باشد")
  .max(64, "رمز جدید نباید بیشتر از ۶۴ کاراکتر باشد")
  .regex(/[A-Za-z]/, "رمز جدید باید حداقل یک حرف انگلیسی داشته باشد")
  .regex(/\d/, "رمز جدید باید حداقل یک عدد داشته باشد");

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "رمز عبور فعلی را وارد کنید").max(200),
    newPassword: newPasswordRule,
    confirmPassword: z.string().max(200),
  })
  .refine((v) => v.newPassword === v.confirmPassword, { path: ["confirmPassword"], message: "تکرار رمز با رمز جدید یکی نیست" });

/**
 * "My account". `.strict()` means any other field (role, permissions, isActive, passwordHash ...) is refused with 400,
 * so nobody can change them by sending extra data.
 */
export const updateProfileSchema = z
  .object({
    firstName: z.string().trim().min(2, "نام باید حداقل ۲ حرف باشد").max(100).optional(),
    lastName: z.string().trim().min(2, "نام خانوادگی باید حداقل ۲ حرف باشد").max(100).optional(),
    /** "" = clear the contact number (admin only; the service refuses it for everybody else) */
    phone: z.union([z.literal(""), mobileSchema]).optional(),
    username: usernameSchema.optional(),
    currentPassword: z.string().max(200).optional(),
  })
  .strict()
  .refine((v) => v.firstName !== undefined || v.lastName !== undefined || v.phone !== undefined || v.username !== undefined, "هیچ تغییری ارسال نشده است");
