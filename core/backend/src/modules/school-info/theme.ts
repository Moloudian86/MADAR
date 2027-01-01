/**
 * Theme of THIS installation (Task 4, stage 2). Pure functions, no database and no imports: easy to test, shared by the owner tool and GET /brand.
 *
 * Today the owner chooses TWO colours (primary + accent). The shape of `Theme` is already the future one: `palette` is a map of named colour tokens,
 * so a full palette (secondary, surface, success ...) or several themes later only ADDS keys / `mode`s; nothing that exists today has to change.
 * The browser turns every token into a CSS variable (frontend/src/lib/theme.ts); no component contains a brand colour of its own.
 *
 * Defaults (NULL in the database = "not chosen"): the colours the product has always used, so an installation that never sets a colour looks exactly as before.
 */
export const THEME_DEFAULTS = { primary: "#1E3A8A", accent: "#F59E0B" } as const;

/** Text colour that the site puts ON each brand colour. The owner may only choose colours that keep this text readable (WCAG AA, 4.5:1). */
export const TEXT_ON_PRIMARY = "#FFFFFF"; // headers, hero, buttons on the primary colour
export const TEXT_ON_ACCENT = "#0F172A"; // accent buttons use DARK text (white on yellow is hard to read)
export const MIN_CONTRAST = 4.5;

export interface Theme {
  /** shape version of this object (so a client can tell what it received) */
  version: 1;
  /** only "light" exists today; "dark" or others can be added later without breaking this */
  mode: "light";
  /** colour tokens, always "#RRGGBB" in capitals. Today exactly two; new tokens are added here later. */
  palette: { primary: string; accent: string };
  /** true when at least one colour differs from the product default */
  customized: boolean;
}

const HEX6 = /^#[0-9A-Fa-f]{6}$/;
export const isHexColor = (v: unknown): v is string => typeof v === "string" && HEX6.test(v);
export const normalizeHex = (v: string): string => v.toUpperCase();

const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

/** WCAG relative luminance of a "#RRGGBB" colour. */
export function relativeLuminance(hex: string): number {
  return 0.2126 * lin(channel(hex, 0)) + 0.7152 * lin(channel(hex, 1)) + 0.0722 * lin(channel(hex, 2));
}

/** WCAG contrast ratio (1 .. 21) between two "#RRGGBB" colours. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a), lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** null = acceptable; otherwise the (Persian) reason it is refused. Input must already be a valid #RRGGBB. */
export const primaryColorProblem = (hex: string): string | null =>
  contrastRatio(hex, TEXT_ON_PRIMARY) >= MIN_CONTRAST ? null : "رنگ اصلی بیش از حد روشن است؛ متن سفید روی آن خوانا نیست (حداقل کنتراست ۴٫۵ به ۱)";
export const accentColorProblem = (hex: string): string | null =>
  contrastRatio(hex, TEXT_ON_ACCENT) >= MIN_CONTRAST ? null : "رنگ تأکیدی بیش از حد تیره است؛ متن تیره روی آن خوانا نیست (حداقل کنتراست ۴٫۵ به ۱)";

/**
 * The colours this installation shows. A missing, malformed or unreadable (low-contrast) stored value is ignored and the default is used,
 * even if somebody wrote it straight into the database (same safety rule as the logo address).
 */
export function resolveTheme(row: { primaryColor?: string | null; accentColor?: string | null } | null | undefined): Theme {
  const p = row?.primaryColor?.trim(), a = row?.accentColor?.trim();
  const primary = isHexColor(p) && !primaryColorProblem(p) ? normalizeHex(p) : THEME_DEFAULTS.primary;
  const accent = isHexColor(a) && !accentColorProblem(a) ? normalizeHex(a) : THEME_DEFAULTS.accent;
  return { version: 1, mode: "light", palette: { primary, accent }, customized: primary !== THEME_DEFAULTS.primary || accent !== THEME_DEFAULTS.accent };
}
