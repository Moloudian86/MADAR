import type { Theme } from "../types";

/**
 * Theme system (Task 4, stage 2). The site contains NO brand colour of its own: every primary / accent shade is a CSS variable
 * (`--color-<token>`, value = "R G B" so Tailwind can still add opacity, e.g. `bg-primary/10`). The owner chooses two base colours;
 * the shades are derived from them here. Defaults for the variables are also written in styles/index.css, so the very first paint is already correct.
 *
 * Future full palette: add a key to `Theme.palette` (backend theme.ts), one entry in BASE_TOKENS / the shade list below and one line in tailwind.config.ts.
 * Nothing else has to change.
 *
 * Product defaults reproduce the previous look EXACTLY: for #1E3A8A / #F59E0B the shades are the fixed legacy values (LEGACY_*), not computed ones.
 */
export const DEFAULT_PALETTE = { primary: "#1E3A8A", accent: "#F59E0B" } as const;
export const DEFAULT_THEME: Theme = { version: 1, mode: "light", palette: { ...DEFAULT_PALETTE }, customized: false };

/** The exact shades the site always used with the product colours. */
export const LEGACY_PRIMARY = { "": "#1E3A8A", soft: "#3B82F6", tint: "#E8EEFB", mid: "#2547A8", strong: "#1E40AF", deep: "#0F1F55", deeper: "#172A6B", night: "#0A1230" } as const;
export const LEGACY_ACCENT = { "": "#F59E0B", dark: "#B45309", deep: "#78350F", light: "#FCD34D", pale: "#FDE68A" } as const;

const HEX6 = /^#[0-9A-Fa-f]{6}$/;
export const isHex = (v: unknown): v is string => typeof v === "string" && HEX6.test(v);

type RGB = [number, number, number];
const toRgb = (hex: string): RGB => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
export const channels = (hex: string): string => toRgb(hex).join(" ");
const toHex = ([r, g, b]: RGB) => "#" + [r, g, b].map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, "0")).join("").toUpperCase();

function rgbToHsl([r0, g0, b0]: RGB): [number, number, number] {
  const r = r0 / 255, g = g0 / 255, b = b0 / 255, max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function hslToRgb(h: number, s: number, l: number): RGB {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const withL = (hex: string, l: number, sMin = 0): string => { const [h, s] = rgbToHsl(toRgb(hex)); return toHex(hslToRgb(h, Math.max(s, sMin), clamp(l))); };
const lum = (hex: string) => { const f = (c: number) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; const [r, g, b] = toRgb(hex); return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
export const contrast = (a: string, b: string) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

/** Shades of the primary colour: same hue, only the lightness changes (these factors give the legacy shades for the default blue, within a few units). */
export function primaryShades(primary: string): Record<keyof typeof LEGACY_PRIMARY, string> {
  const [, , L] = rgbToHsl(toRgb(primary));
  return {
    "": primary.toUpperCase(),
    soft: withL(primary, 0.6, 0.85),
    tint: withL(primary, 0.94),
    mid: withL(primary, L + 0.07),
    strong: withL(primary, L + 0.07),
    deep: withL(primary, L * 0.6),
    deeper: withL(primary, L * 0.77),
    night: withL(primary, L * 0.345),
  };
}

/** Shades of the accent colour. `dark` is darkened until it can be read as TEXT on white (4.5:1), like the legacy #B45309. */
export function accentShades(accent: string): Record<keyof typeof LEGACY_ACCENT, string> {
  const [, , L] = rgbToHsl(toRgb(accent));
  let dl = Math.min(L - 0.13, 0.4), dark = withL(accent, dl);
  while (contrast(dark, "#FFFFFF") < 4.5 && dl > 0.05) { dl -= 0.02; dark = withL(accent, dl); }
  return { "": accent.toUpperCase(), dark, deep: withL(dark, rgbToHsl(toRgb(dark))[2] - 0.11), light: withL(accent, Math.min(0.92, L + 0.14)), pale: withL(accent, Math.min(0.95, L + 0.27)) };
}

/** CSS variable name -> "R G B", for every token of the theme. Unknown / malformed colours fall back to the product default. */
export function themeVariables(theme: Theme | null | undefined): Record<string, string> {
  const p = theme && isHex(theme.palette?.primary) ? theme.palette.primary.toUpperCase() : DEFAULT_PALETTE.primary;
  const a = theme && isHex(theme.palette?.accent) ? theme.palette.accent.toUpperCase() : DEFAULT_PALETTE.accent;
  const ps = p === DEFAULT_PALETTE.primary ? LEGACY_PRIMARY : primaryShades(p);
  const as = a === DEFAULT_PALETTE.accent ? LEGACY_ACCENT : accentShades(a);
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(ps)) out[`--color-primary${k ? "-" + k : ""}`] = channels(v);
  for (const [k, v] of Object.entries(as)) out[`--color-accent${k ? "-" + k : ""}`] = channels(v);
  return out;
}

/** Writes the theme into the page (CSS variables + the browser bar colour). Only numbers are ever written, so a bad value cannot inject CSS. */
export function applyTheme(theme: Theme | null | undefined, root: HTMLElement = document.documentElement): void {
  for (const [name, value] of Object.entries(themeVariables(theme))) root.style.setProperty(name, value);
  const meta = document.querySelector('meta[name="theme-color"]');
  const p = theme && isHex(theme.palette?.primary) ? theme.palette.primary.toUpperCase() : DEFAULT_PALETTE.primary;
  if (meta) meta.setAttribute("content", p);
}
