import { z } from "zod";

/** Persian / Arabic digits -> English digits (people type phone numbers either way). */
export const normalizeDigits = (s: string): string =>
  s.replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0)).replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));

export const idParam = z.coerce.number().int().positive();
export const parseId = (v: unknown) => idParam.parse(v);

/** Optional text: empty text = "not set" (null). */
export const optionalText = (max: number) =>
  z.string().trim().max(max).nullish().transform((v) => (v ? v : null));

export const optionalEmail = z
  .string().trim().toLowerCase().max(191).nullish()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || z.string().email().safeParse(v).success, "ایمیل معتبر نیست");

const phoneShape = /^[0-9+\-() ]{5,30}$/;
export const phone = z.string().trim().transform(normalizeDigits).refine((v) => phoneShape.test(v), "شمارهٔ تماس معتبر نیست");
export const optionalPhone = z
  .string().trim().transform(normalizeDigits).nullish()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || phoneShape.test(v), "شمارهٔ تماس معتبر نیست");

export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

/** The search box is plain text: % _ and \\ must not act as LIKE wildcards. */
export const escapeLike = (s: string): string => s.replace(/[\\%_]/g, "\\$&");
