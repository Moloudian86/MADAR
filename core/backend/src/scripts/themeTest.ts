/**
 * Theme rules (no database, no packages needed):  npm run theme:test
 * Checks: defaults, #RRGGBB only, readability (WCAG AA) rules, and that a bad stored value can never reach the website.
 */
import { accentColorProblem, contrastRatio, isHexColor, primaryColorProblem, resolveTheme, THEME_DEFAULTS } from "../modules/school-info/theme";

let failed = 0;
const eq = (name: string, actual: unknown, expected: unknown) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "✔" : "✘"} ${name}`);
  if (!ok) { failed++; console.log("   expected:", expected, "\n   actual:  ", actual); }
};

eq("product defaults", THEME_DEFAULTS, { primary: "#1E3A8A", accent: "#F59E0B" });
eq("contrast: black on white is 21", Math.round(contrastRatio("#000000", "#FFFFFF")), 21);
eq("the default primary is readable under white text", primaryColorProblem(THEME_DEFAULTS.primary), null);
eq("the default accent is readable under dark text", accentColorProblem(THEME_DEFAULTS.accent), null);

for (const good of ["#1E3A8A", "#f59e0b", "#000000", "#FFFFFF"]) eq(`isHexColor accepts ${good}`, isHexColor(good), true);
for (const bad of ["1E3A8A", "#1E3A8", "#1E3A8AA", "#123", "red", "rgb(1,2,3)", "#GGGGGG", "", null, 5, "#1E3A8A;"]) eq(`isHexColor refuses ${JSON.stringify(bad)}`, isHexColor(bad), false);

eq("a very light primary is refused (white text unreadable)", typeof primaryColorProblem("#FFFF00"), "string");
eq("a dark navy primary is accepted", primaryColorProblem("#0B1F4D"), null);
eq("a very dark accent is refused (dark text unreadable)", typeof accentColorProblem("#111111"), "string");
eq("a bright orange accent is accepted", accentColorProblem("#FB923C"), null);

const none = resolveTheme(null);
eq("no row -> defaults, not customized", [none.palette, none.customized, none.version, none.mode], [{ primary: "#1E3A8A", accent: "#F59E0B" }, false, 1, "light"]);
eq("NULL columns -> defaults", resolveTheme({ primaryColor: null, accentColor: null }).customized, false);
const custom = resolveTheme({ primaryColor: "#0b6e4f", accentColor: " #fb923c " });
eq("custom colours are kept, in capitals", [custom.palette, custom.customized], [{ primary: "#0B6E4F", accent: "#FB923C" }, true]);
eq("only one colour set: the other stays default", resolveTheme({ primaryColor: "#0B6E4F" }).palette, { primary: "#0B6E4F", accent: "#F59E0B" });
eq("same as default is not 'customized'", resolveTheme({ primaryColor: "#1e3a8a", accentColor: "#f59e0b" }).customized, false);
eq("junk written into the database is ignored", resolveTheme({ primaryColor: "javascript:alert(1)", accentColor: "red" }).palette, { primary: "#1E3A8A", accent: "#F59E0B" });
eq("an unreadable stored colour is ignored", resolveTheme({ primaryColor: "#FFFF00", accentColor: "#111111" }).palette, { primary: "#1E3A8A", accent: "#F59E0B" });

console.log(failed === 0 ? "\nAll theme checks passed." : `\n${failed} check(s) FAILED.`);
process.exit(failed === 0 ? 0 : 1);
