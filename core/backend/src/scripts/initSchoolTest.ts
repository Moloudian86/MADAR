/**
 * Fresh-installation rules (no database needed):  npm run init:test
 * Checks: the first school_info row comes only from the owner's input (name required, texts empty, nothing invented),
 * and the sample seed makes login accounts ONLY with an explicit --demo (never in production).
 */
import fs from "node:fs";
import path from "node:path";
import { NAME_REQUIRED_MESSAGE, initialSchoolInfoData } from "../modules/school-info/initialInfo";
import { ownerBrandSchema } from "../modules/owner/ownerBrand";
import { parseSeedOptions } from "../../prisma/seedOptions";

let failed = 0;
const eq = (name: string, actual: unknown, expected: unknown) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "✔" : "✘"} ${name}`);
  if (!ok) { failed++; console.log("   expected:", JSON.stringify(expected), "\n   actual:  ", JSON.stringify(actual)); }
};

// ---- B1: the first school_info row
const none = initialSchoolInfoData({});
eq("no name -> refused with the clear message", none, { ok: false, message: NAME_REQUIRED_MESSAGE });
eq("blank name -> refused", initialSchoolInfoData({ name: "   " }), { ok: false, message: NAME_REQUIRED_MESSAGE });
eq("only colours, no name -> refused", initialSchoolInfoData({ primaryColor: "#0B6E4F" }).ok, false);
const only = initialSchoolInfoData({ name: "  مدرسهٔ نمونه  " });
eq("name only: trimmed, generic default texts with the school name, no invented contact info", only.ok && [only.data.name, only.data.slogan.includes("مدرسهٔ نمونه"), only.data.about.length > 20, only.data.storyText?.includes("|"), only.data.heroImageUrl, only.data.phone, only.data.email, only.data.address], ["مدرسهٔ نمونه", true, true, true, "/uploads/school.jpg", "", "", ""]);
const full = initialSchoolInfoData({ name: "X", shortName: "ایکس", schoolType: "دبیرستان", logoUrl: "/uploads/l.png", primaryColor: "#0B6E4F", accentColor: null });
eq("optional owner fields are kept; an explicit null stays null", full.ok && [full.data.shortName, full.data.schoolType, full.data.logoUrl, full.data.primaryColor, full.data.accentColor], ["ایکس", "دبیرستان", "/uploads/l.png", "#0B6E4F", null]);
eq("fields the owner did not give are not in the row at all", only.ok && ["shortName", "schoolType", "logoUrl", "primaryColor", "accentColor"].some((k) => k in only.data), false);
const parsed = ownerBrandSchema.parse({ name: "مدرسه", primaryColor: "#0b6e4f" });
const viaSchema = initialSchoolInfoData(parsed);
eq("owner input validated by the owner schema flows into the row (colour in capitals)", viaSchema.ok && [viaSchema.data.name, viaSchema.data.primaryColor], ["مدرسه", "#0B6E4F"]);
eq("the row never contains a phone, e-mail, address or a person", only.ok && [only.data.phone, only.data.email, only.data.address], ["", "", ""]);

// ---- B3: the sample seed and demo accounts
eq("no option -> sample content only, NO demo accounts", parseSeedOptions([], "development"), { demo: false });
eq("no option, NODE_ENV unset -> no demo accounts", parseSeedOptions([]), { demo: false });
eq("--demo + NODE_ENV=development -> allowed", parseSeedOptions(["--demo"], "development"), { demo: true });
eq("--demo + NODE_ENV=test -> allowed", parseSeedOptions(["--demo"], "test"), { demo: true });
const refusedFor = (env: string | undefined) => { const r = parseSeedOptions(["--demo"], env); return [r.demo, typeof r.error]; };
eq("--demo + NODE_ENV=production -> REFUSED", refusedFor("production"), [false, "string"]);
eq("--demo + NODE_ENV not set (undefined) -> REFUSED", refusedFor(undefined), [false, "string"]);
eq("--demo + NODE_ENV empty -> REFUSED", refusedFor(""), [false, "string"]);
eq("--demo + NODE_ENV only spaces -> REFUSED", refusedFor("  "), [false, "string"]);
for (const bad of ["staging", "prod", "Production", "PRODUCTION", "Development", "TEST", " development", "development ", "dev", "testing", "local", "null", "undefined"]) eq(`--demo + NODE_ENV=${JSON.stringify(bad)} -> REFUSED (exact match only)`, refusedFor(bad), [false, "string"]);
const msgUnset = parseSeedOptions(["--demo"]).error ?? "", msgProd = parseSeedOptions(["--demo"], "production").error ?? "";
eq("the error says what is wrong, what is allowed and that nothing was created", [/REFUSED/.test(msgUnset), /"development" or "test"/.test(msgUnset), /empty or not set/.test(msgUnset), /Nothing was created/.test(msgUnset)], [true, true, true, true]);
eq("the error names the actual NODE_ENV value", /NODE_ENV is "production"/.test(msgProd), true);
eq("a refused --demo never reports demo = true", [parseSeedOptions(["--demo"], "production").demo, parseSeedOptions(["--demo"]).demo, parseSeedOptions(["--demo"], "staging").demo], [false, false, false]);
eq("no --demo: sample content is allowed in any environment (it creates no account)", ["production", "development", "test", "", undefined, "staging"].map((x) => parseSeedOptions([], x).demo), [false, false, false, false, false, false]);
eq("no --demo + any NODE_ENV never gives an error", ["production", undefined, "staging"].map((x) => parseSeedOptions([], x).error), [undefined, undefined, undefined]);
eq("a typo like --demos is refused instead of being ignored", [parseSeedOptions(["--demos"]).demo, typeof parseSeedOptions(["--demos"]).error], [false, "string"]);

// ---- B3: the seed file itself only creates accounts inside the --demo branch
const seedSrc = fs.readFileSync(path.join(__dirname, "../../prisma/seed.ts"), "utf8");
const mainBody = seedSrc.slice(seedSrc.indexOf("async function main()"));
const demoBlock = mainBody.slice(mainBody.indexOf("if (options.demo) {"), mainBody.indexOf("} else {"));
const outsideDemo = mainBody.replace(demoBlock, "");
eq("seed.ts: seedUsers() / seedAcademic() are called only inside `if (options.demo)`", [demoBlock.includes("seedUsers()"), demoBlock.includes("seedAcademic("), /seedUsers\(\)|seedAcademic\(/.test(outsideDemo)], [true, true, false]);
eq("seed.ts: nothing outside the demo branch creates a user", /prisma\.user\.(create|upsert|update)|bcrypt\.hash/.test(seedSrc.slice(0, seedSrc.indexOf("async function seedUsers()"))), false);

// ---- stage 3.3: neutrality and "sample data only by an explicit command" (static checks of the real source files)
const backendRoot = path.join(__dirname, "../..");
const repoRoot = path.join(backendRoot, "..");
const listFiles = (dir: string, accept: (f: string) => boolean): string[] => {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === "dist" || e.name === "uploads" || e.name === "private-uploads") continue;
    const f = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(f, accept)); else if (accept(f)) out.push(f);
  }
  return out;
};
const rel = (f: string) => path.relative(repoRoot, f).split(path.sep).join("/");
const read = (f: string) => fs.readFileSync(f, "utf8");

// (1) the running code (backend src without tests, frontend src, index.html, public files) names no school. Tests, seed, migrations and docs are checked separately.
const runtimeFiles = [
  ...listFiles(path.join(backendRoot, "src"), (f) => /\.ts$/.test(f) && !/(Test|IntegrationTest)\.ts$/.test(f)),
  ...listFiles(path.join(repoRoot, "frontend/src"), (f) => /\.(tsx?|css)$/.test(f)),
  ...listFiles(path.join(repoRoot, "frontend/public"), () => true),
  path.join(repoRoot, "frontend/index.html"),
].filter((f) => fs.existsSync(f));
const schoolNameHits = runtimeFiles.filter((f) => /farhang|فرهنگ(?!ی)/i.test(read(f))).map(rel);
eq(`runtime code names no specific school (${runtimeFiles.length} files scanned: no Farhang / فرهنگ)`, schoolNameHits, []);
const homeSrc = read(path.join(repoRoot, "frontend/src/pages/Home.tsx"));
eq("home page has no invented statistics fallback", /SAFE_STATS|HomepageStat/.test(homeSrc), false);

// (2) init:school writes only through the owner service and imports nothing demo-like
const initSrc = read(path.join(backendRoot, "src/scripts/initSchool.ts"));
eq("init:school: no direct database write, no seed / demo / password code", [/\.(create|createMany|upsert|update|delete)\(/.test(initSrc), /seed|demoAccounts|bcrypt|createUser|passwordHash/i.test(initSrc.replace(/\/\*[\s\S]*?\*\//g, ""))], [false, false]);
const ownerSrc = read(path.join(backendRoot, "src/modules/owner/owner.service.ts"));
eq("owner service creates only school record, installation id and the experience statistic", (ownerSrc.match(/prisma\.(\w+)\.create\(/g) ?? []).sort(), ["prisma.installation.create(", "prisma.schoolInfo.create(", "prisma.schoolStatistic.create("]);

// (3) sample / demo data: only prisma/seed.ts + seedAcademic.ts + demoAccounts.ts, started by hand; Prisma never runs them by itself
const pkg = JSON.parse(read(path.join(backendRoot, "package.json")));
eq("package.json has no Prisma seed hook (migrate reset / dev never creates sample data)", pkg.prisma?.seed, undefined);
eq("sample data has exactly two explicit npm commands", [pkg.scripts["seed:sample"], pkg.scripts["seed:demo"]], ["tsx prisma/seed.ts", "tsx prisma/seed.ts --demo"]);
const importsDemo = runtimeFiles.filter((f) => /^\s*import[^;]*from\s+["'][^"']*(demoAccounts|seedAcademic|prisma\/seed)[^"']*["']/m.test(read(f))).map(rel);
eq("no running code imports the seed or the demo accounts", importsDemo, []);
eq("no real street / city in the demo data", /اصفهان|چهارباغ|تهران|شیراز|مشهد/.test(read(path.join(backendRoot, "prisma/seedAcademic.ts")) + read(path.join(backendRoot, "prisma/seed.ts"))), false);

console.log(failed === 0 ? "\nAll fresh-installation checks passed." : `\n${failed} check(s) FAILED.`);
process.exit(failed === 0 ? 0 : 1);
