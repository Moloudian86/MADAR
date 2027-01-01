import { prisma } from "../../config/prisma";
import { product } from "../../config/product";
import { isInternalLogoUrl } from "./brand.logo";
import { resolveTheme, Theme } from "./theme";

/**
 * Who this installation is. The website reads EVERY displayed name from here, so nothing in the code has to contain a school's name.
 * Display only: it never touches students, parents, teachers or any record.
 *
 * Defaults (safe + compatible):
 *  - no school_info row yet           -> the school is shown under the product name, no logo
 *  - short_name empty                 -> the full school name is used
 *  - school_type / logo_url empty     -> nothing extra is shown / the default mark is used
 *  - logo_url is not an internal upload ("/uploads/x.png") -> ignored (the default mark is used), even if it was written straight into the database
 *  - primary_color / accent_color empty, malformed or unreadable -> the product default colour (#1E3A8A / #F59E0B), see theme.ts
 */
export interface Brand {
  product: { name: string };
  /** colours of the website (tokens that the browser turns into CSS variables) */
  theme: Theme;
  school: {
    /** full name, e.g. "مدرسه نمونه" */
    name: string;
    /** short name used in logos and sentences, e.g. "نمونه" */
    shortName: string;
    /** the line under the logo, e.g. "دبستان" (null = none) */
    schoolType: string | null;
    /** header slogan line (owner-managed in Central; empty = none) */
    slogan: string;
    /** schoolType + shortName, used for the browser tab title, e.g. "دبستان نمونه" */
    displayName: string;
    /** uploaded logo picture (null = the default mark) */
    logoUrl: string | null;
    /** false = the school has not entered its identity yet (the product name is shown instead) */
    configured: boolean;
  };
}

export interface BrandRow { name: string; shortName: string | null; schoolType: string | null; logoUrl: string | null; primaryColor?: string | null; accentColor?: string | null; slogan?: string | null }

const clean = (v: string | null | undefined) => (v ?? "").trim();

/** Pure function (no database): easy to test. */
export function resolveBrand(row: BrandRow | null): Brand {
  const theme = resolveTheme(row);
  if (!row || !clean(row.name)) {
    return { product: { name: product.name }, theme, school: { name: product.name, shortName: product.name, schoolType: null, slogan: "", displayName: product.name, logoUrl: null, configured: false } };
  }
  const name = clean(row.name);
  const shortName = clean(row.shortName) || name;
  const schoolType = clean(row.schoolType) || null;
  return {
    product: { name: product.name },
    theme,
    school: { name, shortName, schoolType, slogan: clean(row.slogan), displayName: [schoolType, shortName].filter(Boolean).join(" "), logoUrl: isInternalLogoUrl(clean(row.logoUrl)) ? clean(row.logoUrl) : null, configured: true },
  };
}

/** The school has exactly one info row (same rule as GET /school-info). */
export async function getBrand(): Promise<Brand> {
  const row = await prisma.schoolInfo.findFirst({ orderBy: { id: "asc" }, select: { name: true, shortName: true, schoolType: true, logoUrl: true, primaryColor: true, accentColor: true, slogan: true } });
  return resolveBrand(row);
}
