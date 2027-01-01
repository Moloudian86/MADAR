import fs from "fs";
import path from "path";
import { MIGRATION_BASELINE, MIGRATION_NAME, hasDestructiveAllowance, scanMigrationSql } from "../modules/owner/migrationLint";

/**
 * Checks the migrations that are NEWER than the baseline:  npm run migrations:check
 * (read-only; it never touches a database). Fails when a new migration drops / deletes / renames / retypes existing structure.
 */
const dir = path.resolve(__dirname, "..", "..", "prisma", "migrations");
const names = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
let problems = 0;
const lock = fs.readFileSync(path.join(dir, "migration_lock.toml"), "utf8");
if (!/provider\s*=\s*"mysql"/.test(lock)) { console.log("✘ migration_lock.toml must say provider = \"mysql\""); problems++; }

const fresh = names.filter((n) => n > MIGRATION_BASELINE);
console.log(`${names.length} migrations, baseline ${MIGRATION_BASELINE}, ${fresh.length} newer.`);
for (const n of names) {
  if (!MIGRATION_NAME.test(n)) { console.log(`✘ ${n}: folder name must look like 20261220090000_what_it_does`); problems++; }
  if (!fs.existsSync(path.join(dir, n, "migration.sql"))) { console.log(`✘ ${n}: migration.sql is missing`); problems++; }
}
for (const n of fresh) {
  const sql = fs.readFileSync(path.join(dir, n, "migration.sql"), "utf8");
  const findings = scanMigrationSql(sql);
  if (!findings.length) { console.log(`✔ ${n}: additive`); continue; }
  if (hasDestructiveAllowance(sql)) { console.log(`⚠ ${n}: ${findings.length} destructive statement(s) ALLOWED by an explicit "-- allow-destructive:" note (explain it in the release notes)`); continue; }
  problems++;
  console.log(`✘ ${n}: not additive`);
  for (const f of findings) console.log(`    line ${f.line}: ${f.rule}  →  ${f.text}`);
}
console.log(problems ? `\n${problems} problem(s).` : "\nOK: all newer migrations are additive.");
process.exit(problems ? 1 : 0);
