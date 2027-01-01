/**
 * Brand rules (no database needed):  npm run brand:test
 * Checks: product name, the defaults of resolveBrand, a configured school keeps its look, and that a logo can ONLY be an internal upload.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { z } from "zod";
import { isInternalLogoUrl, logoFileExists, logoUrlSchema } from "../modules/school-info/brand.logo";
import { resolveBrand } from "../modules/school-info/brand.service";

let failed = 0;
const eq = (name: string, actual: unknown, expected: unknown) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "✔" : "✘"} ${name}`);
  if (!ok) { failed++; console.log("   expected:", expected, "\n   actual:  ", actual); }
};

const UUID_LOGO = "/uploads/3f2b8c1e-5d7a-4c90-9a11-0b6e2f4d8a77.png";

// ---- product vs school
const none = resolveBrand(null);
eq("no school row -> product name MADAR, not configured, no logo", [none.product.name, none.school.name, none.school.shortName, none.school.logoUrl, none.school.configured], ["MADAR", "MADAR", "MADAR", null, false]);
eq("blank name counts as not configured", resolveBrand({ name: "  ", shortName: null, schoolType: null, logoUrl: null }).school.configured, false);

const sampleSchool = resolveBrand({ name: "مدرسه الف", shortName: "الف", schoolType: "دبستان", logoUrl: null });
eq("Sample school: names", [sampleSchool.school.name, sampleSchool.school.shortName, sampleSchool.school.schoolType, sampleSchool.school.displayName], ["مدرسه الف", "الف", "دبستان", "دبستان الف"]);
eq("product name is independent of the school (stays MADAR)", sampleSchool.product.name, "MADAR");

const bare = resolveBrand({ name: "دبستان نمونه", shortName: null, schoolType: "  ", logoUrl: "" });
eq("empty short name falls back to the full name; empty type/logo -> null", [bare.school.shortName, bare.school.schoolType, bare.school.displayName, bare.school.logoUrl], ["دبستان نمونه", null, "دبستان نمونه", null]);

// ---- theme colours travel with the brand (stage 2)
eq("no school row -> default theme", [none.theme.palette, none.theme.customized], [{ primary: "#1E3A8A", accent: "#F59E0B" }, false]);
eq("a school without colours keeps the default theme", [sampleSchool.theme.palette, sampleSchool.theme.customized], [{ primary: "#1E3A8A", accent: "#F59E0B" }, false]);
const coloured = resolveBrand({ name: "X", shortName: null, schoolType: null, logoUrl: null, primaryColor: "#0b6e4f", accentColor: "#fb923c" });
eq("stored colours reach the theme (capitals)", [coloured.theme.palette, coloured.theme.customized], [{ primary: "#0B6E4F", accent: "#FB923C" }, true]);
eq("the theme does not change the school identity", [coloured.school.name, coloured.school.logoUrl], ["X", null]);

// ---- logo: internal uploads only
eq("internal upload is kept (and trimmed)", resolveBrand({ name: "X", shortName: "X", schoolType: null, logoUrl: ` ${UUID_LOGO} ` }).school.logoUrl, UUID_LOGO);
for (const bad of ["https://evil.example/p.png", "http://evil.example/p.png", "//evil.example/p.png", "javascript:alert(1)", "data:image/svg+xml,<svg/>", "/uploads/../secret.png", "/uploads/a/b.png", "/uploads/x.svg", "/uploads/x.png?x=1", "/other/x.png", "uploads/x.png"]) {
  eq(`resolveBrand ignores a stored logo "${bad}"`, resolveBrand({ name: "X", shortName: "X", schoolType: null, logoUrl: bad }).school.logoUrl, null);
  eq(`PUT schema rejects "${bad}"`, logoUrlSchema.safeParse(bad).success, false);
}
for (const good of [UUID_LOGO, "/uploads/logo.webp", "/uploads/a_b-c.JPG", "/uploads/x.jpeg"]) eq(`PUT schema accepts "${good}"`, logoUrlSchema.safeParse(good).success, true);
eq("isInternalLogoUrl: non-strings are refused", [isInternalLogoUrl(null), isInternalLogoUrl(undefined), isInternalLogoUrl(5)], [false, false, false]);
eq("clearing the logo with null is still allowed", z.object({ logoUrl: logoUrlSchema.nullish() }).safeParse({ logoUrl: null }).success, true);

// ---- the picture must really exist in the uploads folder
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "madar-logo-"));
fs.writeFileSync(path.join(dir, "real.png"), "x");
fs.mkdirSync(path.join(dir, "folder.png"));
eq("existing upload file is accepted", logoFileExists("/uploads/real.png", dir), true);
eq("missing file is refused", logoFileExists("/uploads/missing.png", dir), false);
eq("a folder is not a file", logoFileExists("/uploads/folder.png", dir), false);
fs.rmSync(dir, { recursive: true, force: true });

console.log(failed === 0 ? "\nAll brand checks passed." : `\n${failed} check(s) FAILED.`);
process.exit(failed === 0 ? 0 : 1);
