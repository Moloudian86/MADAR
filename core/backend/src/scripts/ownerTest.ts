/**
 * Rules of the owner / school split (no database needed):  npm run owner:test
 *  - every column of school_info is classified exactly once (owner / school / system)
 *  - the server-side wall rejects owner fields, accepts school fields
 *  - the owner brand rules, the installation report allow-list, version consistency
 *  - the migration safety lint (what is additive, what is refused)
 */
import fs from "fs";
import path from "path";
import { OWNER_CONTROLLED_CODE, SCHOOL_INFO_OWNER_FIELDS, SCHOOL_INFO_SCHOOL_FIELDS, SCHOOL_INFO_SYSTEM_FIELDS } from "../config/settingsOwnership";
import { PRODUCT_VERSION } from "../config/version";
import { rejectOwnerControlledFields } from "../middlewares/ownerControlled";
import { INSTALLATION_REPORT_KEYS, buildInstallationReport } from "../modules/owner/centralReport";
import { MIGRATION_BASELINE, MIGRATION_NAME, hasDestructiveAllowance, scanMigrationSql } from "../modules/owner/migrationLint";
import { ownerBrandSchema } from "../modules/owner/ownerBrand";

let failed = 0;
const ok = (name: string, cond: boolean, detail = "") => { console.log(`${cond ? "✔" : "✘"} ${name}`); if (!cond) { failed++; if (detail) console.log("   ", detail); } };
const root = path.resolve(__dirname, "..", "..");

// ---- 1. every school_info column is classified exactly once
const schema = fs.readFileSync(path.join(root, "prisma", "schema.prisma"), "utf8");
const block = schema.slice(schema.indexOf("model SchoolInfo {"));
const body = block.slice(0, block.indexOf("\n}")).split("\n").slice(1);
const columns = body.map((l) => l.trim()).filter((l) => l && !l.startsWith("//") && !l.startsWith("@@")).map((l) => l.split(/\s+/)[0]);
const owner = [...SCHOOL_INFO_OWNER_FIELDS] as string[], school = [...SCHOOL_INFO_SCHOOL_FIELDS] as string[], system = [...SCHOOL_INFO_SYSTEM_FIELDS] as string[];
const classified = [...owner, ...school, ...system];
ok(`school_info has ${columns.length} columns and each one is classified`, columns.every((c) => classified.includes(c)), "unclassified: " + columns.filter((c) => !classified.includes(c)).join(","));
ok("no column is listed twice or listed but missing from the schema", new Set(classified).size === classified.length && classified.every((c) => columns.includes(c)));
ok("owner fields are identity + main info/texts + grading (Central-managed)", JSON.stringify(owner) === JSON.stringify(["name", "shortName", "schoolType", "logoUrl", "primaryColor", "accentColor", "slogan", "shortIntro", "about", "philosophy", "storyText", "address", "phone", "email", "workingHours", "principalName", "gradingMode", "descriptiveMaxGrade"]));

// ---- 2. the server-side wall
const refuses = (body: unknown) => { try { rejectOwnerControlledFields(body, SCHOOL_INFO_OWNER_FIELDS); return null; } catch (e: any) { return e; } };
for (const f of owner) { const e = refuses({ address: "x", [f]: "y" }); ok(`wall: a body with "${f}" -> 403 ${OWNER_CONTROLLED_CODE}`, !!e && e.statusCode === 403 && e.code === OWNER_CONTROLLED_CODE); }
ok("wall: even the SAME value / null / empty is refused (no way around it)", [null, "", "same", 0].every((v) => refuses({ name: v })?.statusCode === 403));
ok("wall: every school field alone passes", school.every((f) => refuses({ [f]: "x" }) === null));
ok("wall: odd bodies (null, text, array) do not crash it", [null, undefined, "x", 5, []].every((b) => refuses(b) === null));

// ---- 3. owner brand rules
const parse = (v: unknown) => ownerBrandSchema.safeParse(v);
ok("owner brand: name must be at least 2 characters", !parse({ name: "x" }).success && parse({ name: "مدرسه" }).success);
ok("owner brand: empty short name / type become null (= not set)", (() => { const r = parse({ shortName: "", schoolType: "  " }); return r.success && r.data.shortName === null && r.data.schoolType === null; })());
ok("owner brand: logo must be an internal upload, null removes it", parse({ logoUrl: "/uploads/a.png" }).success && parse({ logoUrl: null }).success && !parse({ logoUrl: "https://evil.example/a.png" }).success);
ok("owner brand: unknown fields are refused (strict); owner texts are accepted", !parse({ name: "مدرسه", notAField: "x" }).success && parse({ name: "مدرسه", slogan: "شعار" }).success);
ok("owner brand: colours are #RRGGBB, saved in capitals", (() => { const r = parse({ primaryColor: "#0b6e4f", accentColor: "#fb923c" }); return r.success && r.data.primaryColor === "#0B6E4F" && r.data.accentColor === "#FB923C"; })());
ok("owner brand: empty / null colour = back to the product default", (() => { const r = parse({ primaryColor: "", accentColor: null }); return r.success && r.data.primaryColor === null && r.data.accentColor === null; })());
ok("owner brand: malformed colours are refused", ["red", "#123", "1E3A8A", "#GGGGGG", "rgb(1,2,3)"].every((c) => !parse({ primaryColor: c }).success && !parse({ accentColor: c }).success));
ok("owner brand: unreadable colours are refused (light primary, dark accent)", !parse({ primaryColor: "#FFFF00" }).success && !parse({ accentColor: "#111111" }).success);
ok("owner brand: grading mode + descriptive max grade are accepted, bad values refused", parse({ gradingMode: "DESCRIPTIVE", descriptiveMaxGrade: 6 }).success && !parse({ gradingMode: "SOMETIMES" }).success && !parse({ descriptiveMaxGrade: -1 }).success && !parse({ descriptiveMaxGrade: 2.5 }).success);
ok("owner brand: theme colours are owner-controlled fields", (SCHOOL_INFO_OWNER_FIELDS as readonly string[]).includes("primaryColor") && (SCHOOL_INFO_OWNER_FIELDS as readonly string[]).includes("accentColor"));

// ---- 4. what an installation may tell Central
const rep = buildInstallationReport({ installationId: "id", productName: "MADAR", productVersion: "1.1.0", schemaVersion: "m", featureOverrides: 2 });
ok("central report has exactly the allow-listed keys", JSON.stringify(Object.keys(rep)) === JSON.stringify([...INSTALLATION_REPORT_KEYS]));
ok("central report contains nothing about people, grades, passwords or accounts", !/student|parent|teacher|grade|password|phone|national|user|score|email/i.test(JSON.stringify(rep)));

// ---- 5. version has one source
const pkg = (p: string) => JSON.parse(fs.readFileSync(path.join(root, p), "utf8")).version as string;
ok(`PRODUCT_VERSION (${PRODUCT_VERSION}) = backend/package.json`, PRODUCT_VERSION === pkg("package.json"));
if (fs.existsSync(path.join(root, "..", "frontend", "package.json"))) ok("frontend/package.json has the same version", pkg("../frontend/package.json") === PRODUCT_VERSION);
ok("version looks like x.y.z", /^\d+\.\d+\.\d+$/.test(PRODUCT_VERSION));

// ---- 6. migration lint
const bad = (sql: string) => scanMigrationSql(sql).length > 0;
ok("lint refuses DROP COLUMN / DROP TABLE / TRUNCATE / DELETE FROM / RENAME / MODIFY / CHANGE", ["ALTER TABLE `a` DROP COLUMN `b`;", "DROP TABLE `a`;", "TRUNCATE `a`;", "DELETE FROM `a`;", "ALTER TABLE `a` RENAME TO `b`;", "ALTER TABLE `a` MODIFY `b` INT;", "ALTER TABLE `a` CHANGE COLUMN `b` `c` INT;", "drop index `i` on `a`;"].every(bad));
ok("lint accepts additive SQL (CREATE TABLE, ADD COLUMN NULL, ADD INDEX, INSERT, backfilling UPDATE)", !["CREATE TABLE `a` (`id` INT);", "ALTER TABLE `a` ADD COLUMN `b` INT NULL;", "CREATE INDEX `i` ON `a`(`b`);", "INSERT INTO `a` (`id`) VALUES (1);", "UPDATE `a` SET `b` = 1 WHERE `b` IS NULL;"].some(bad));
ok("lint ignores words inside comments", !bad("-- we never DROP COLUMN or DELETE FROM anything here\nALTER TABLE `a` ADD COLUMN `b` INT NULL;"));
ok("an explicit '-- allow-destructive: reason' note is recognised (and only with a reason)", hasDestructiveAllowance("-- allow-destructive: old column unused since 1.0\nDROP TABLE `a`;") && !hasDestructiveAllowance("-- allow-destructive:\nDROP TABLE `a`;"));
const migDir = path.join(root, "prisma", "migrations");
const names = fs.readdirSync(migDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
ok("all migration folder names are well formed", names.every((n) => MIGRATION_NAME.test(n)));
ok("the baseline migration exists and is the newest one (or later ones are additive)", names.includes(MIGRATION_BASELINE) && names.filter((n) => n > MIGRATION_BASELINE).every((n) => !bad(fs.readFileSync(path.join(migDir, n, "migration.sql"), "utf8")) || hasDestructiveAllowance(fs.readFileSync(path.join(migDir, n, "migration.sql"), "utf8"))));
for (const n of ["20261215090000_school_brand", "20261220090000_installation_identity", "20261224090000_school_theme"]) ok(`${n} is additive`, !bad(fs.readFileSync(path.join(migDir, n, "migration.sql"), "utf8")));

console.log(failed === 0 ? "\nAll owner/school checks passed." : `\n${failed} check(s) FAILED.`);
process.exit(failed === 0 ? 0 : 1);
