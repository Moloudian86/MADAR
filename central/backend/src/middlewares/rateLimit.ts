import rateLimit from "express-rate-limit";
import { env } from "../config/env";

const make = (max: number, message: string, extra: { skipSuccessfulRequests?: boolean } = {}) =>
  rateLimit({ windowMs: 15 * 60 * 1000, max, standardHeaders: true, legacyHeaders: false, message: { success: false, message }, ...extra });

/** Whole API: generous, only stops crazy bots. */
export const apiLimiter = make(1000, "تعداد درخواست‌ها زیاد است. کمی بعد دوباره تلاش کنید");
/** Activation with a code (public, signed): few tries per address, so a code cannot be guessed (it has 120 bits anyway). */
export const connectLimiter = make(20, "تعداد درخواست‌های فعال‌سازی زیاد است. ۱۵ دقیقه بعد دوباره تلاش کنید");
/** Login: only FAILED attempts count (10 per 15 minutes per address by default), on top of the per-account lock. */
export const loginLimiter = make(env.loginRateLimit, "تعداد تلاش‌های ناموفق زیاد است. ۱۵ دقیقه بعد دوباره تلاش کنید", { skipSuccessfulRequests: true });
