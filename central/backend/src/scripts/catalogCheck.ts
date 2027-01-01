import fs from "fs";
import path from "path";
import { MODULE_CATALOG } from "../config/catalog";

/**
 * Compares the module catalogue of MADAR Central with the REAL one of MADAR School:   npm run catalog:check
 * It reads the School project's backend/src/utils/featureModules.ts (default: ../../MADAR next to the central folder;
 * another place: MADAR_SCHOOL_PATH=/path/to/school-project). Run it after every School release.
 * It only READS the School code; it never touches a school database.
 * With --require a missing School project is an error (otherwise the check is skipped).
 */
const root = process.env.MADAR_SCHOOL_PATH ? path.resolve(process.env.MADAR_SCHOOL_PATH) : path.resolve(__dirname, "..", "..", "..", "..", "MADAR");
const file = path.join(root, "backend", "src", "utils", "featureModules.ts");
if (!fs.existsSync(file)) {
  console.log(`MADAR School project not found (${root}). Check skipped.`);
  process.exit(process.argv.includes("--require") ? 1 : 0);
}
// eslint-disable-next-line @typescript-eslint/no-var-requires
const school = require(file) as { FEATURE_MODULES: { key: string; label: string; roles: string[] }[]; FEATURE_ROLES: string[] };
let problems = 0;
const say = (s: string) => { problems++; console.log("✘ " + s); };
const mine = new Map(MODULE_CATALOG.map((m) => [m.key, m]));
const theirs = new Map(school.FEATURE_MODULES.map((m) => [m.key, m]));
for (const [k, m] of theirs) {
  const c = mine.get(k);
  if (!c) { say(`School has the module "${k}" (${m.label}) but Central's catalogue does not`); continue; }
  if (c.label !== m.label) say(`"${k}": label differs (School "${m.label}", Central "${c.label}")`);
  if (JSON.stringify([...c.roles].sort()) !== JSON.stringify([...m.roles].sort())) say(`"${k}": roles differ (School ${m.roles.join(",")}, Central ${c.roles.join(",")})`);
}
for (const k of mine.keys()) if (!theirs.has(k)) say(`Central has the module "${k}" that MADAR School does not have`);
if (JSON.stringify([...school.FEATURE_ROLES]) !== JSON.stringify(["ADMIN", "STAFF", "TEACHER", "STUDENT", "PARENT"])) say("the list of roles of MADAR School changed");
console.log(problems ? `\n${problems} difference(s): update backend/src/config/catalog.ts` : `OK: ${mine.size} modules, identical to MADAR School.`);
process.exit(problems ? 1 : 0);
