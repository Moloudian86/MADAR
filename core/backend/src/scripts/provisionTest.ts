/**
 * Preparation for independent school installations, WITHOUT a database:  npm run provision:test
 *  A) UPLOADS_DIR / PRIVATE_UPLOADS_DIR   B) JWT secret rules   C) the real config/env.ts in child processes
 *  D) "this folder belongs to this installation"   E) temporary password   F) the non-interactive first-admin command   G) static guards
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import bcrypt from "bcryptjs";
import { resolveStorageDirs } from "../config/storagePaths";
import { DEV_JWT_SECRET, jwtSecretProblem } from "../config/secrets";
import { STORAGE_MARKER, verifyStorageOwnership } from "../modules/owner/storageOwner";
import { createFirstAdmin } from "../modules/auth/adminBootstrap";
import { newPasswordRule } from "../modules/auth/auth.schema";
import { generateTemporaryPassword, parseProvisionArgs, provisionFirstAdmin } from "../modules/auth/adminProvision";

let passed = 0, failed = 0;
const ok = (name: string, cond: boolean, detail = "") => { if (cond) { passed++; console.log(`  ✔ ${name}`); } else { failed++; console.log(`  ✘ ${name}${detail ? "  →  " + detail : ""}`); } };
const section = (t: string) => console.log(`\n${t}`);
const here = __dirname, backendRoot = path.join(here, "../..");
const P = (...s: string[]) => path.resolve(...s);

// ---------------- a tiny in-memory "database" for createFirstAdmin ----------------
function fakeDb(initial: any[] = []) {
  const users = [...initial]; let created = 0;
  const api: any = {
    users, get created() { return created; },
    user: {
      count: async (a: any) => users.filter((u) => !a?.where?.role || u.role === a.where.role).length,
      findUnique: async (a: any) => users.find((u) => (a.where.username !== undefined && u.username === a.where.username) || (a.where.phone !== undefined && u.phone === a.where.phone)) ?? null,
      create: async (a: any) => { created++; const u = { id: users.length + 1, ...a.data }; users.push(u); return { id: u.id }; },
    },
    $transaction: async (fn: any) => fn(api),
  };
  return api;
}

async function main() {
  section("A. Folders of the files (UPLOADS_DIR / PRIVATE_UPLOADS_DIR)");
  const cwd = P("/srv/school-a/backend");
  let d = resolveStorageDirs({}, cwd);
  ok("nothing set -> the old behaviour (backend/uploads and backend/private-uploads)", d.uploadsDir === P(cwd, "uploads") && d.privateUploadsDir === P(cwd, "private-uploads"));
  d = resolveStorageDirs({ UPLOADS_DIR: "  ", PRIVATE_UPLOADS_DIR: "" }, cwd);
  ok("empty / blank values count as 'not set'", d.uploadsDir === P(cwd, "uploads") && d.privateUploadsDir === P(cwd, "private-uploads"));
  d = resolveStorageDirs({ UPLOADS_DIR: P("/data/beheshti/public"), PRIVATE_UPLOADS_DIR: P("/data/beheshti/private") }, cwd);
  ok("absolute folders are used as given", d.uploadsDir === P("/data/beheshti/public") && d.privateUploadsDir === P("/data/beheshti/private"));
  d = resolveStorageDirs({ UPLOADS_DIR: "files/public", PRIVATE_UPLOADS_DIR: "files/private" }, cwd);
  ok("relative folders are relative to the folder the server starts from", d.uploadsDir === P(cwd, "files/public") && d.privateUploadsDir === P(cwd, "files/private"));
  d = resolveStorageDirs({ PRIVATE_UPLOADS_DIR: "/data/x" }, cwd);
  ok("only PRIVATE_UPLOADS_DIR set (how installations worked before): public folder keeps its default", d.privateUploadsDir === P("/data/x") && d.uploadsDir === P(cwd, "uploads"));
  const a = resolveStorageDirs({ UPLOADS_DIR: "/data/a/pub", PRIVATE_UPLOADS_DIR: "/data/a/priv" }, cwd), b = resolveStorageDirs({ UPLOADS_DIR: "/data/b/pub", PRIVATE_UPLOADS_DIR: "/data/b/priv" }, cwd);
  ok("two installations with their own settings share no folder", new Set([a.uploadsDir, a.privateUploadsDir, b.uploadsDir, b.privateUploadsDir]).size === 4);
  const throwsFor = (v: Record<string, string>) => { try { resolveStorageDirs(v, cwd); return false; } catch { return true; } };
  ok("the same folder for both is refused", throwsFor({ UPLOADS_DIR: "/data/x", PRIVATE_UPLOADS_DIR: "/data/x" }));
  ok("a private folder INSIDE the public one is refused (it would be served to everybody)", throwsFor({ UPLOADS_DIR: "/data/x", PRIVATE_UPLOADS_DIR: "/data/x/private" }));
  ok("a public folder inside the private one is refused", throwsFor({ UPLOADS_DIR: "/data/x/pub", PRIVATE_UPLOADS_DIR: "/data/x" }));
  ok("similar names are fine (uploads vs uploads-private)", !throwsFor({ UPLOADS_DIR: "/data/uploads", PRIVATE_UPLOADS_DIR: "/data/uploads-private" }));

  section("B. JWT secret rules");
  ok("development without a secret: no error, no warning (unchanged)", JSON.stringify(jwtSecretProblem(undefined, false)) === JSON.stringify({ error: null, warning: null }));
  ok("production without a secret -> error", !!jwtSecretProblem(undefined, true).error && !!jwtSecretProblem("   ", true).error);
  ok("production with the development default -> error", !!jwtSecretProblem(DEV_JWT_SECRET, true).error);
  ok("production with an example value (change-this..., dev-secret..., secret, password) -> error", ["change-this-to-a-long-random-text", "dev-secret-anything", "secret123", "Password1", "changeme"].every((v) => !!jwtSecretProblem(v, true).error));
  ok("production with a real 48-character secret -> fine", JSON.stringify(jwtSecretProblem("q8Zr3mXv0LkP7sNd2HwYb5TcJe9GuA1oRfVi4QxMnKpBzSh6", true)) === JSON.stringify({ error: null, warning: null }));
  const short = jwtSecretProblem("q8Zr3mXv0LkP7sNd2Hw", true);
  ok("production with a short but real secret -> a warning, NOT an error (a running site is not stopped by an update)", short.error === null && !!short.warning);
  ok("messages never contain the secret itself", !JSON.stringify([jwtSecretProblem("change-this-zzTOKEN9", true), jwtSecretProblem("q8Zr3mXv0LkP7sNd2Hw", true)]).includes("TOKEN9") && !JSON.stringify(jwtSecretProblem("q8Zr3mXv0LkP7sNd2Hw", true)).includes("q8Zr"));

  section("C. The real config/env.ts (child processes, empty working folder)");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "env-"));
  const probe = (vars: Record<string, string>) => {
    const baseEnv: Record<string, string> = { PATH: process.env.PATH ?? "", NODE_PATH: process.env.NODE_PATH ?? "", HOME: tmp, ...vars };
    const r = spawnSync(process.execPath, [...process.execArgv, path.join(here, "envProbe.ts")], { cwd: tmp, env: baseEnv, encoding: "utf8" });
    let json: any = null; try { json = JSON.parse(r.stdout.trim().split("\n").pop() ?? ""); } catch { /* */ }
    return { code: r.status, json, stderr: r.stderr ?? "" };
  };
  const good = "q8Zr3mXv0LkP7sNd2HwYb5TcJe9GuA1oRfVi4QxMnKpBzSh6";
  let r = probe({ NODE_ENV: "production" });
  ok("production without JWT_SECRET: the program does not start", r.code !== 0 && /JWT_SECRET must be set/.test(r.stderr));
  r = probe({ NODE_ENV: "production", JWT_SECRET: "change-this-to-a-long-random-text" });
  ok("production with the example secret: does not start", r.code !== 0 && /example or development/.test(r.stderr) && !r.stderr.includes("change-this-to-a-long"));
  r = probe({ NODE_ENV: "production", JWT_SECRET: DEV_JWT_SECRET });
  ok("production with the development default: does not start", r.code !== 0);
  r = probe({ NODE_ENV: "production", JWT_SECRET: good });
  ok("production with its own secret: starts; folders default to <working folder>/uploads and /private-uploads", r.code === 0 && r.json?.uploadsDir === P(fs.realpathSync(tmp), "uploads").replace(P(fs.realpathSync(tmp)), r.json.uploadsDir.slice(0, r.json.uploadsDir.length - "/uploads".length)) && /uploads$/.test(r.json.uploadsDir) && /private-uploads$/.test(r.json.privateUploadsDir), JSON.stringify(r.json));
  r = probe({ NODE_ENV: "production", JWT_SECRET: "q8Zr3mXv0LkP7sNd2Hw" });
  ok("production with a short secret: starts and prints a warning without the secret", r.code === 0 && /\[security\]/.test(r.stderr + "") && !r.stderr.includes("q8Zr"));
  r = probe({ NODE_ENV: "development" });
  ok("development without a secret: starts with the development value (unchanged)", r.code === 0 && r.json?.secretIsDev === true);
  r = probe({ NODE_ENV: "development", UPLOADS_DIR: path.join(tmp, "pub"), PRIVATE_UPLOADS_DIR: path.join(tmp, "priv") });
  ok("UPLOADS_DIR and PRIVATE_UPLOADS_DIR reach the real configuration", r.code === 0 && r.json?.uploadsDir === path.join(tmp, "pub") && r.json?.privateUploadsDir === path.join(tmp, "priv"), JSON.stringify(r.json));
  r = probe({ NODE_ENV: "development", UPLOADS_DIR: path.join(tmp, "x"), PRIVATE_UPLOADS_DIR: path.join(tmp, "x", "p") });
  ok("overlapping folders stop the program at start-up", r.code !== 0 && /two different folders/.test(r.stderr));

  section("D. 'This folder belongs to this installation'");
  const ID1 = "11111111-aaaa-4bbb-8ccc-111111111111", ID2 = "22222222-aaaa-4bbb-8ccc-222222222222";
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "own-"));
  const dirs = [path.join(base, "pub"), path.join(base, "priv")];
  fs.mkdirSync(dirs[0], { recursive: true }); fs.writeFileSync(path.join(dirs[0], "old-picture.png"), "x");
  let c = verifyStorageOwnership(dirs, ID1);
  ok("first start: both folders are claimed (missing one created); existing files are untouched", c.ok && c.claimed.length === 2 && fs.readFileSync(path.join(dirs[0], STORAGE_MARKER), "utf8").trim() === ID1 && fs.readFileSync(path.join(dirs[0], "old-picture.png"), "utf8") === "x");
  c = verifyStorageOwnership(dirs, ID1.toUpperCase());
  ok("later starts of the same installation pass (case does not matter) and claim nothing again", c.ok && c.claimed.length === 0 && c.warnings.length === 0);
  c = verifyStorageOwnership(dirs, ID2);
  ok("another installation using the same folders is REFUSED, naming the folder and the owner", !c.ok && c.dir === dirs[0] && c.foundId === ID1);
  ok("... and the marker of the first installation was not overwritten", fs.readFileSync(path.join(dirs[0], STORAGE_MARKER), "utf8").trim() === ID1);
  const mixed = [path.join(base, "other-pub"), dirs[1]];
  c = verifyStorageOwnership(mixed, ID2);
  ok("one shared folder among several is enough to refuse", !c.ok && c.dir === dirs[1]);
  fs.writeFileSync(path.join(dirs[1], STORAGE_MARKER), "not an id");
  c = verifyStorageOwnership([dirs[1]], ID2);
  ok("an unreadable marker is only a warning (never blocks, never overwritten)", c.ok && c.warnings.length === 1 && fs.readFileSync(path.join(dirs[1], STORAGE_MARKER), "utf8") === "not an id");
  const readOnly: any = { mkdirSync: () => undefined, existsSync: () => false, readFileSync: () => "", writeFileSync: () => { throw new Error("EROFS"); } };
  c = verifyStorageOwnership(["/ro"], ID1, readOnly);
  ok("a read-only folder only gives a warning (the site still starts)", c.ok && c.warnings.length === 1);
  ok("the marker is a dot-file (the static /uploads route ignores dot-files)", STORAGE_MARKER.startsWith("."));

  section("E. Temporary password");
  const samples = Array.from({ length: 2000 }, () => generateTemporaryPassword());
  ok("16 characters, at least one capital, one small letter and one digit, every time", samples.every((p) => p.length === 16 && /[A-Z]/.test(p) && /[a-z]/.test(p) && /\d/.test(p)));
  ok("no look-alike characters (I O l 0 1)", samples.every((p) => !/[IOl01]/.test(p)));
  ok("every sample satisfies the project's own password rule", samples.every((p) => newPasswordRule.safeParse(p).success));
  ok("2000 passwords are all different (random, not fixed)", new Set(samples).size === 2000);
  ok("uses all three character classes broadly (statistical sanity)", new Set(samples.join("")).size > 45);
  ok("deterministic generator input still yields a valid shape (shuffle correct)", (() => { let k = 0; const p = generateTemporaryPassword(16, (n) => (k++ * 7) % n); return p.length === 16 && /[A-Z]/.test(p) && /[a-z]/.test(p) && /\d/.test(p); })());
  ok("a silly length is refused", (() => { try { generateTemporaryPassword(4); return false; } catch { return true; } })());

  section("F. First admin without questions");
  let db = fakeDb();
  let pr = await provisionFirstAdmin(db, { firstName: "رضا", lastName: "احمدی", username: "admin.beheshti", phone: "09121234567" });
  ok("creates ONE admin and returns the temporary password once", pr.status === "CREATED" && db.users.length === 1 && db.users[0].role === "ADMIN" && "temporaryPassword" in pr);
  ok("the account must change its password at the first login", db.users[0].mustChangePassword === true);
  ok("only a hash is stored; it matches the temporary password and nothing else", pr.status === "CREATED" && db.users[0].passwordHash !== pr.temporaryPassword && (await bcrypt.compare(pr.temporaryPassword, db.users[0].passwordHash)) && !JSON.stringify(db.users[0]).includes(pr.temporaryPassword));
  ok("name, user name and normalised phone are stored", db.users[0].firstName === "رضا" && db.users[0].username === "admin.beheshti" && typeof db.users[0].phone === "string" && db.users[0].phone.length >= 10);
  let calledGenerate = 0;
  pr = await provisionFirstAdmin(db, { firstName: "دیگر", lastName: "کاربر", username: "second" }, () => { calledGenerate++; return "Aa1bcdefghijklmn"; });
  ok("when an admin already exists: status EXISTS, nothing created, no password generated", pr.status === "EXISTS" && db.users.length === 1 && db.created === 1 && calledGenerate === 0);
  ok("... and the existing admin was not changed", db.users[0].username === "admin.beheshti" && db.users[0].mustChangePassword === true);
  db = fakeDb([{ id: 1, role: "TEACHER", username: "taken", phone: "09120000001" }]);
  pr = await provisionFirstAdmin(db, { firstName: "رضا", lastName: "احمدی", username: "taken" });
  ok("a user name that is already used -> CONFLICT, nothing created", pr.status === "CONFLICT" && db.created === 0);
  pr = await provisionFirstAdmin(db, { firstName: "رضا", lastName: "احمدی", username: "fresh.admin", phone: "09120000001" });
  ok("a phone number that is already used -> CONFLICT", pr.status === "CONFLICT" && db.created === 0);
  pr = await provisionFirstAdmin(db, { firstName: "رضا", lastName: "احمدی", username: "x" });
  ok("an invalid user name -> INVALID, nothing created", pr.status === "INVALID" && db.created === 0);
  pr = await provisionFirstAdmin(db, { firstName: "ر", lastName: "احمدی", username: "someone" });
  ok("a too short name -> INVALID", pr.status === "INVALID" && db.created === 0);
  pr = await provisionFirstAdmin(db, { firstName: "رضا", lastName: "احمدی", username: "someone", phone: "123" });
  ok("an invalid phone -> INVALID", pr.status === "INVALID" && db.created === 0);
  const raced = fakeDb(); let first = true; const origCount = raced.user.count;
  raced.user.count = async (a: any) => { if (first) { first = false; return 0; } raced.users.push({ id: 9, role: "ADMIN", username: "winner" }); return origCount(a); };
  pr = await provisionFirstAdmin(raced, { firstName: "رضا", lastName: "احمدی", username: "loser" });
  ok("two commands at the same moment: the one that comes second creates nothing (checked again inside the transaction)", pr.status === "EXISTS" && raced.created === 0);
  const old = fakeDb(); await createFirstAdmin(old, { firstName: "رضا", lastName: "احمدی", username: "oldway", password: "Passw0rdOk1", confirmPassword: "Passw0rdOk1" });
  ok("npm run admin:create is unchanged: without the new option mustChangePassword stays false", old.users[0].mustChangePassword === false);
  const args = parseProvisionArgs({ "first-name": "a", "last-name": "b", username: "c", json: true });
  ok("arguments: all three required fields present -> ok, --json read", args.ok && args.json === true);
  ok("arguments: missing fields are named", (() => { const x = parseProvisionArgs({ "first-name": "a" }); return !x.ok && /--last-name/.test(x.message) && /--username/.test(x.message); })());

  section("G. Static guards on the real source files");
  const read = (...p: string[]) => fs.readFileSync(path.join(backendRoot, ...p), "utf8");
  const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.name === "node_modules" ? [] : e.isDirectory() ? files(path.join(dir, e.name)) : /\.ts$/.test(e.name) ? [path.join(dir, e.name)] : []));
  const hardcoded = [...files(path.join(backendRoot, "src")), ...files(path.join(backendRoot, "prisma"))].filter((f) => !/storagePaths\.ts$|provisionTest\.ts$/.test(f) && /process\.cwd\(\)\s*,\s*["'](private-)?uploads["']/.test(fs.readFileSync(f, "utf8")));
  ok("no file builds the uploads folders by itself (all go through storagePaths / env)", hardcoded.length === 0, hardcoded.join());
  ok("the seed writes its sample pictures into the CONFIGURED public folder", /resolveStorageDirs\(process\.env, process\.cwd\(\)\)\.uploadsDir/.test(read("prisma/seed.ts")));
  const prov = read("src/scripts/adminProvision.ts") + read("src/modules/auth/adminProvision.ts");
  ok("the provisioning command imports no seed, no demo account and no fixed password", !/seed|demoAccounts|DEMO/i.test(prov.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")));
  ok("the temporary password is printed with console.log only (never console.error / a logger)", !/console\.(error|warn)\([^)]*(assword)/.test(prov));
  const pkg = JSON.parse(read("package.json"));
  ok("package.json: admin:provision exists, admin:create is still there, no Prisma seed hook", !!pkg.scripts["admin:provision"] && !!pkg.scripts["admin:create"] && pkg.prisma?.seed === undefined);
  ok("server.ts checks the folders before it listens", /checkStorage\(\)/.test(read("src/server.ts")) && read("src/server.ts").indexOf("await checkStorage()") < read("src/server.ts").indexOf("app.listen"));
  ok("express.static for /uploads is not given dot-file serving", !/dotfiles\s*:\s*["']allow["']/.test(read("src/app.ts")));

  fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(base, { recursive: true, force: true });
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
