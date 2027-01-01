import { z } from "zod";

/**
 * Branding that Central sends to the installation: a logo address (https) and two colours.
 * The colour rules are the same as in MADAR School (white text on the primary colour and dark text on the accent colour must stay readable, WCAG 4.5:1),
 * so a colour Central accepts is a colour the school accepts.
 */
const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const lum = (hex: string) => { const ch = (i: number) => lin(parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255); return 0.2126 * ch(0) + 0.7152 * ch(1) + 0.0722 * ch(2); };
const contrast = (a: string, b: string) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
export const TEXT_ON_PRIMARY = "#FFFFFF";
export const TEXT_ON_ACCENT = "#0F172A";
export const isHex6 = (v: string) => /^#[0-9A-Fa-f]{6}$/.test(v);

const colorField = (textOn: string, tooBright: string) =>
  z.string().trim().nullish().transform((v) => v || null).superRefine((v, ctx) => {
    if (v === null) return;
    if (!isHex6(v)) return void ctx.addIssue({ code: "custom", message: "رنگ باید به شکل #RRGGBB باشد (مثلاً #1E3A8A)" });
    if (contrast(v, textOn) < 4.5) ctx.addIssue({ code: "custom", message: tooBright });
  }).transform((v) => (v ? v.toUpperCase() : null));
export const primaryColorField = colorField(TEXT_ON_PRIMARY, "رنگ اصلی بیش از حد روشن است؛ متن سفید روی آن خوانا نیست");
export const accentColorField = colorField(TEXT_ON_ACCENT, "رنگ تأکیدی بیش از حد تیره است؛ متن تیره روی آن خوانا نیست");

export function isHttpsUrl(v: string): boolean {
  try { const u = new URL(v); return u.protocol === "https:" && !!u.hostname && !u.username && !u.password; } catch { return false; }
}
export const logoUrlField = z.string().trim().max(500).nullish().transform((v) => v || null)
  .refine((v) => v === null || isHttpsUrl(v), "آدرس لوگو باید یک نشانی https معتبر باشد");
