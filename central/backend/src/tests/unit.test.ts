/** Unit tests of MADAR Central (no database needed):  npm run test:unit */
import { spawnSync } from "child_process";
import fs from "fs";
import path from "path";

process.env.CENTRAL_JWT_SECRET = "unit-jwt-secret-0123456789-0123456789-abcdef";
process.env.ACTIVATION_CODE_PEPPER = "unit-pepper-0123456789-0123456789-abcdefgh";
process.env.CENTRAL_CLIENT_URL = "http://localhost:5174";
process.env.DATABASE_URL = "mysql://x:x@127.0.0.1:1/never_used_unit"; // never connected

let failed = 0, passed = 0;
const ok = (name: string, cond: boolean, detail = "") => { if (cond) { passed++; console.log(`✔ ${name}`); } else { failed++; console.log(`✘ ${name}${detail ? "  → " + detail : ""}`); } };
const root = path.resolve(__dirname, "..", "..");
/* eslint-disable @typescript-eslint/no-var-requires */
const catalog = require("../config/catalog");
const codes = require("../utils/activationCode");
const dates = require("../utils/dates");
const v = require("../utils/validators");
const sub = require("../modules/schools/subscriptionStatus");
const act = require("../modules/activity/activity.service");
const pw = require("../modules/auth/passwords");
const { originGuard } = require("../middlewares/originGuard");

// ---- catalogue
const keys = catalog.MODULE_CATALOG.map((m: any) => m.key);
ok("catalogue: 20 modules, unique keys", keys.length === 20 && new Set(keys).size === 20);
ok("catalogue: every role of every module is one of the 5 School roles", catalog.MODULE_CATALOG.every((m: any) => m.roles.length > 0 && m.roles.every((r: string) => catalog.FEATURE_ROLES.includes(r))));
ok("catalogue: TOTAL_FEATURE_PAIRS is the sum of roles", catalog.TOTAL_FEATURE_PAIRS === catalog.MODULE_CATALOG.reduce((n: number, m: any) => n + m.roles.length, 0));
ok("catalogue: keys are the real School keys (spot check)", ["enrollments", "people", "classes", "schedule", "subjects", "exams", "onlineSessions", "videoLibrary", "staff", "news", "events", "gallery", "facilities", "homepage", "messages", "grades", "reportCard", "homework", "attendance", "announcements"].every((k) => keys.includes(k)));
const school = path.resolve(root, "..", "..", "MADAR", "backend", "src", "utils", "featureModules.ts");
if (fs.existsSync(school)) { const r = spawnSync(process.execPath, [require.resolve("tsx/cli"), path.join(root, "src", "scripts", "catalogCheck.ts")], { encoding: "utf8" }); ok("catalogue is identical to the School project next to it (catalog:check)", r.status === 0, r.stdout); }
else console.log("• catalog:check skipped (MADAR School folder not found next to central/)");

// ---- activation codes
const g = codes.generateActivationCode();
ok("code format MADAR-XXXX x6 from the readable alphabet", /^MADAR(-[A-HJ-NP-Z2-9]{4}){6}$/.test(g.code));
ok("hint = last 4 characters", g.hint === g.code.replace(/-/g, "").slice(-4));
const set = new Set<string>(); for (let i = 0; i < 5000; i++) set.add(codes.generateActivationCode().code);
ok("5000 generated codes are all different", set.size === 5000);
const used = new Set<string>(); for (let i = 0; i < 2000; i++) for (const ch of codes.generateActivationCode().code.replace(/MADAR|-/g, "")) used.add(ch);
ok("all 32 symbols appear (no bias, no look-alike 0/O/1/I)", used.size === 32 && !["0", "O", "1", "I"].some((x) => used.has(x)));
ok("normalize: case, dashes, spaces, prefix are all ignored", codes.normalizeActivationCode(g.code) === codes.normalizeActivationCode(g.code.toLowerCase().replace(/-/g, " ")) && codes.normalizeActivationCode(g.code).length === 24);
ok("hash is hex SHA-256 length, deterministic, code-dependent", codes.hashActivationCode(g.code).length === 64 && codes.hashActivationCode(g.code) === codes.hashActivationCode(g.code.toLowerCase()) && codes.hashActivationCode(g.code) !== codes.hashActivationCode(codes.generateActivationCode().code));
const now = new Date("2026-12-22T10:00:00Z");
ok("status: ACTIVE / USED / REVOKED / EXPIRED (used wins over revoked, revoked over expired)", [
  codes.codeStatus({ usedAt: null, revokedAt: null, expiresAt: new Date("2026-12-23T00:00:00Z") }, now) === "ACTIVE",
  codes.codeStatus({ usedAt: now, revokedAt: now, expiresAt: now }, now) === "USED",
  codes.codeStatus({ usedAt: null, revokedAt: now, expiresAt: new Date("2020-01-01") }, now) === "REVOKED",
  codes.codeStatus({ usedAt: null, revokedAt: null, expiresAt: new Date("2026-12-22T10:00:00Z") }, now) === "EXPIRED",
].every(Boolean));

// ---- subscriptions
const mkSub = (status: string, endsAt: string) => ({ status, planName: null, startsAt: new Date("2026-01-01T00:00:00Z"), endsAt: new Date(endsAt + "T00:00:00Z"), notes: null });
ok("effective status: ACTIVE past its end = EXPIRED, last day itself is still ACTIVE", sub.effectiveStatus(mkSub("ACTIVE", "2026-12-21"), now) === "EXPIRED" && sub.effectiveStatus(mkSub("ACTIVE", "2026-12-22"), now) === "ACTIVE" && sub.effectiveStatus(mkSub("CANCELLED", "2020-01-01"), now) === "CANCELLED");
ok("days left and ending soon (0..30 days, only ACTIVE/TRIAL)", sub.subscriptionView(mkSub("ACTIVE", "2026-12-22"), now).daysLeft === 0 && sub.subscriptionView(mkSub("ACTIVE", "2027-01-21"), now).endingSoon === true && sub.subscriptionView(mkSub("ACTIVE", "2027-01-22"), now).endingSoon === false && sub.subscriptionView(mkSub("TRIAL", "2026-12-25"), now).endingSoon === true && sub.subscriptionView(mkSub("CANCELLED", "2026-12-25"), now).endingSoon === false && sub.subscriptionView(mkSub("ACTIVE", "2026-12-20"), now).endingSoon === false);

// ---- dates, validators
ok("parseDay accepts real days only", dates.formatDay(dates.parseDay("2026-02-28")) === "2026-02-28" && ["2026-02-30", "2026-13-01", "26-1-1", "2026-01-01T00:00", ""].every((s) => { try { dates.parseDay(s); return false; } catch { return true; } }));
ok("normalizeDigits: Persian and Arabic digits", v.normalizeDigits("۰۹۱۲۳۴۵۶۷۸۹ ٠١٢") === "09123456789 012");
ok("escapeLike escapes % _ and \\", v.escapeLike("a%b_c\\d") === "a\\%b\\_c\\\\d");
ok("phone rule", v.phone.safeParse("۰۲۱-۱۲۳۴۵۶۷۸").success && !v.phone.safeParse("abc").success && !v.phone.safeParse("12").success);

// ---- passwords / usernames
ok("password rule: 10+ chars with a letter and a digit", pw.passwordRule.safeParse("abcdefghi1").success && !pw.passwordRule.safeParse("abcdefghij").success && !pw.passwordRule.safeParse("1234567890").success && !pw.passwordRule.safeParse("a1").success);
ok("username rule: lower-cased, 3-50 of a-z 0-9 . _ -", pw.usernameRule.parse(" Owner ") === "owner" && !pw.usernameRule.safeParse("a b").success && !pw.usernameRule.safeParse("ab").success && !pw.usernameRule.safeParse("مالک").success);

// ---- log safety
ok("safeDetails drops secret-looking keys at any depth and keeps plain values", JSON.stringify(act.safeDetails({ a: 1, passwordHash: "x", deep: { token: "t", b: [1, { secret: 2, c: 3 }] }, code: "RAW" })) === JSON.stringify({ a: 1, deep: { b: [1, { c: 3 }] } }));

// ---- origin guard
const run = (method: string, headers: Record<string, string>) => { let err: any = "pending"; originGuard({ method, headers } as any, {} as any, (e?: unknown) => { err = e ?? null; }); return err; };
ok("origin guard: GET always passes; change requests from the Central site, with no headers, pass", run("GET", { origin: "https://evil.example" }) === null && run("POST", { origin: "http://localhost:5174" }) === null && run("POST", {}) === null && run("DELETE", { referer: "http://localhost:5174/schools" }) === null);
ok("origin guard: change requests from another site (Origin or Referer) are refused (403 BAD_ORIGIN)", [run("POST", { origin: "https://evil.example" }), run("PUT", { referer: "https://evil.example/x" }), run("PATCH", { referer: "not a url" })].every((e) => e?.statusCode === 403 && e.code === "BAD_ORIGIN"));

// ---- environment safety (separate processes)
const tsx = require.resolve("tsx/cli");
const env = (over: Record<string, string | undefined>) => { const r = spawnSync(process.execPath, [tsx, "-e", "require('./src/config/env')"], { cwd: root, encoding: "utf8", env: { ...process.env, DATABASE_URL: "mysql://x:x@127.0.0.1:1/x", ...over } }); return { code: r.status, err: r.stderr }; };
const good = { CENTRAL_JWT_SECRET: "g".repeat(40), ACTIVATION_CODE_PEPPER: "p".repeat(40) };
ok("env: good settings start", env(good).code === 0);
ok("env: a missing or short JWT secret stops the program (no default secret)", env({ ...good, CENTRAL_JWT_SECRET: "" }).code !== 0 && env({ ...good, CENTRAL_JWT_SECRET: "short" }).code !== 0);
ok("env: a missing or short pepper stops the program", env({ ...good, ACTIVATION_CODE_PEPPER: "" }).code !== 0 && env({ ...good, ACTIVATION_CODE_PEPPER: "short" }).code !== 0);
ok("env: the two secrets must differ", env({ CENTRAL_JWT_SECRET: "s".repeat(40), ACTIVATION_CODE_PEPPER: "s".repeat(40) }).code !== 0);
ok("env: production refuses the example values", env({ ...good, NODE_ENV: "production", CENTRAL_JWT_SECRET: "change-this-" + "x".repeat(30) }).code !== 0 && env({ ...good, NODE_ENV: "production" }).code === 0);

// ---- independence from MADAR School
const schemaText = fs.readFileSync(path.join(root, "prisma", "schema.prisma"), "utf8");
const models = [...schemaText.matchAll(/^model (\w+) \{/gm)].map((m) => m[1]).sort();
ok("central schema has only management models (no student / parent / teacher / grade / exam ... model)", JSON.stringify(models) === JSON.stringify(["ActivationCode", "ActivityLog", "ConnectionNonce", "OwnerUser", "School", "SchoolDisabledFeature", "SchoolInstallation", "SchoolProvisioning", "SchoolSubscription"]), models.join());
const tables = [...schemaText.matchAll(/@@map\("(\w+)"\)/g)].map((m) => m[1]).sort();
const mig = fs.readdirSync(path.join(root, "prisma", "migrations"), { withFileTypes: true }).filter((d) => d.isDirectory()).flatMap((d) => [...fs.readFileSync(path.join(root, "prisma", "migrations", d.name, "migration.sql"), "utf8").matchAll(/CREATE TABLE `(\w+)`/g)].map((m) => m[1])).sort();
ok("the migrations create exactly the tables of the schema", JSON.stringify(tables) === JSON.stringify(mig), `${tables} | ${mig}`);
const srcFiles = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? srcFiles(path.join(dir, d.name)) : d.name.endsWith(".ts") ? [path.join(dir, d.name)] : []));
const prodSrc = srcFiles(path.join(root, "src")).filter((f) => !f.includes(`${path.sep}tests${path.sep}`) && !f.endsWith("catalogCheck.ts"));
ok("no program code imports anything from MADAR School (only catalogCheck.ts reads it, read-only)", prodSrc.every((f) => !/from ["'][^"']*\/MADAR\//.test(fs.readFileSync(f, "utf8")) && !/require\(["'][^"']*\/MADAR\//.test(fs.readFileSync(f, "utf8"))));
ok("no program code mentions a school database or the School cookie", prodSrc.every((f) => !/farhang/i.test(fs.readFileSync(f, "utf8"))));
const example = fs.readFileSync(path.join(root, ".env.example"), "utf8");
ok(".env.example: its own database name, own port, no real secret", /madar_central/.test(example) && /PORT=5100/.test(example) && !/farhang/i.test(example) && /change-this/.test(example));
ok(".env is excluded from Git", fs.readFileSync(path.join(root, ".gitignore"), "utf8").split(/\r?\n/).some((line) => line.trim() === ".env"));
// ---- provisioning names / ports (Task 6.3)
const prov = require("../modules/provisioning/names");
ok("slug rule: lowercase latin, digits, single hyphens; 3-32 chars", ["farhang", "school-2", "a1b"].every(prov.isValidSlug) && !["Farhang", "fa", "-farhang", "farhang-", "far--hang", "far hang", "far_hang", "مدرسه", "a".repeat(33), ""].some(prov.isValidSlug));
const n1 = prov.provisioningNames(7, "farhang");
ok("derived names are isolated per school and SQL-safe", n1.databaseName === "madar_school_7_farhang" && n1.databaseUser === "ms_7_farhang" && n1.containerName === "madar-school-farhang" && n1.volumeName === "madar-school-farhang-data" && n1.cookieName === "madar_farhang_token" && prov.isSafeSqlIdentifier(n1.databaseName) && prov.isSafeSqlIdentifier(n1.databaseUser));
const nLong = prov.provisioningNames(123456, "a".repeat(32));
ok("long slug: database <=64, user <=32, cookie <=50 chars", nLong.databaseName.length <= 64 && nLong.databaseUser.length <= 32 && nLong.cookieName.length <= 50 && prov.isSafeSqlIdentifier(nLong.databaseName));
ok("two schools never share a database/container/volume name", (() => { const a = prov.provisioningNames(1, "alpha"), b = prov.provisioningNames(2, "beta"); return a.databaseName !== b.databaseName && a.containerName !== b.containerName && a.volumeName !== b.volumeName && a.cookieName !== b.cookieName; })());
ok("port allocation picks the first free port and refuses a full range", prov.allocatePort([5200, 5201, 5203], 5200, 5299) === 5202 && prov.allocatePort([], 5200, 5299) === 5200 && (() => { try { prov.allocatePort([5200, 5201], 5200, 5201); return false; } catch { return true; } })());
ok("error sanitising hides every secret value", prov.sanitizeError("failed with pw=supersecret123 and code MADAR-XXXX", ["supersecret123", "MADAR-XXXX", null]) === "failed with pw=[hidden] and code [hidden]");

console.log(failed === 0 ? `\nAll ${passed} unit checks passed.` : `\n${failed} unit check(s) FAILED (${passed} passed).`);
process.exit(failed === 0 ? 0 : 1);
