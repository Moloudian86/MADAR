// One-time, safe wiring of the video-library module into an existing backend. Run from the backend folder:  node wire-video-library.js
// - adds the import + mount line to admin / teacher / student panel routes (only if missing; a .bak copy is made first)
// - adds the "videoLibrary:test" script to package.json (only if missing)
// - touches nothing else. Running it twice changes nothing the second time.
const fs = require("fs");
const path = require("path");

const root = process.cwd();
const must = (p) => { if (!fs.existsSync(path.join(root, p))) { console.error(`STOP: ${p} not found. Run this from the "backend" folder, after copying the ZIP content.`); process.exit(1); } };
["src/modules/video-library/videoLibrary.routes.ts", "src/modules/panel/admin.routes.ts", "src/modules/panel/teacher.routes.ts", "src/modules/panel/student.routes.ts", "package.json"].forEach(must);

const targets = [
  { file: "src/modules/panel/admin.routes.ts", name: "adminVideoLibraryRouter", needs: "adminPanelRouter", mount: "adminPanelRouter.use(adminVideoLibraryRouter);" },
  { file: "src/modules/panel/teacher.routes.ts", name: "teacherVideoLibraryRouter", needs: "teacherPanelRouter", mount: "teacherPanelRouter.use(teacherVideoLibraryRouter(me));", also: /\bconst me\b|\bfunction me\b/ },
  { file: "src/modules/panel/student.routes.ts", name: "studentVideoLibraryRouter", needs: "studentPanelRouter", mount: "studentPanelRouter.use(studentVideoLibraryRouter(myStudentId));", also: /\bmyStudentId\b/ },
];

let changed = 0;
for (const t of targets) {
  const fp = path.join(root, t.file);
  let src = fs.readFileSync(fp, "utf8");
  const nl = src.includes("\r\n") ? "\r\n" : "\n";
  if (!src.includes(t.needs) || (t.also && !t.also.test(src))) { console.error(`STOP: ${t.file} does not look as expected (missing ${t.needs}). Nothing was changed in it.`); process.exit(1); }
  const hasImport = src.includes(t.name) && /import[^;]*videoLibrary\.routes/.test(src);
  const hasMount = src.includes(t.mount.split("(")[0] + "(" + t.name);
  if (hasImport && hasMount) { console.log(`ok   ${t.file} (already wired)`); continue; }
  fs.copyFileSync(fp, fp + ".bak");
  if (!hasImport) {
    const lines = src.split(/\r?\n/);
    let last = -1;
    lines.forEach((l, i) => { if (/^(import\s.+|\}\s*)from\s+["'][^"']+["'];?\s*$/.test(l) || /^import\s+["'][^"']+["'];?\s*$/.test(l)) last = i; });
    if (last < 0) { console.error(`STOP: no import block found in ${t.file}.`); process.exit(1); }
    lines.splice(last + 1, 0, `import { ${t.name} } from "../video-library/videoLibrary.routes";`);
    src = lines.join(nl);
  }
  if (!hasMount) src = src.replace(/\s*$/, "") + nl + nl + "// Video library (recorded lessons on Aparat): see modules/video-library/" + nl + t.mount + nl;
  fs.writeFileSync(fp, src);
  console.log(`done ${t.file}`);
  changed++;
}

const pj = path.join(root, "package.json");
const pkg = JSON.parse(fs.readFileSync(pj, "utf8"));
pkg.scripts = pkg.scripts || {};
if (!pkg.scripts["videoLibrary:test"]) {
  fs.copyFileSync(pj, pj + ".bak");
  pkg.scripts["videoLibrary:test"] = "tsx src/scripts/videoLibraryIntegrationTest.ts";
  fs.writeFileSync(pj, JSON.stringify(pkg, null, 2) + "\n");
  console.log('done package.json (script "videoLibrary:test" added)');
  changed++;
} else console.log("ok   package.json (script already there)");
console.log(changed ? "\nWiring finished." : "\nNothing to change: already wired.");
