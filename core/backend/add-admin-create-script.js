// One time, safe: adds  "admin:create": "tsx src/scripts/createAdmin.ts"  to package.json (only if missing; a .bak copy is made). Run in the backend folder:  node add-admin-create-script.js
const fs = require("fs");
const pj = "package.json";
const pkg = JSON.parse(fs.readFileSync(pj, "utf8"));
pkg.scripts = pkg.scripts || {};
if (pkg.scripts["admin:create"]) { console.log('ok: "admin:create" is already in package.json'); process.exit(0); }
fs.copyFileSync(pj, pj + ".bak");
pkg.scripts["admin:create"] = "tsx src/scripts/createAdmin.ts";
fs.writeFileSync(pj, JSON.stringify(pkg, null, 2) + "\n");
console.log('done: "admin:create" added to package.json');
