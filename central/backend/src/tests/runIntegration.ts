/** Runs every *.it.ts file one after the other (each boots its own server and empties the test database):  npm run test:it */
import { spawnSync } from "child_process";
import fs from "fs";
import path from "path";

const dir = __dirname;
const files = fs.readdirSync(dir).filter((f) => f.endsWith(".it.ts")).sort();
const tsx = require.resolve("tsx/cli");
let bad = 0;
for (const f of files) {
  console.log(`\n================ ${f} ================`);
  const r = spawnSync(process.execPath, [tsx, path.join(dir, f)], { stdio: "inherit", env: process.env });
  if (r.status !== 0) { bad++; console.log(`>>> ${f} FAILED (exit ${r.status})`); }
}
console.log(bad ? `\n${bad} of ${files.length} integration file(s) FAILED` : `\nAll ${files.length} integration files passed.`);
process.exit(bad ? 1 : 0);
