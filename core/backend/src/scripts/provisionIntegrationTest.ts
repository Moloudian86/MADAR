/*
 * The non-interactive first-admin command against a REAL, EMPTY, SEPARATE test database (the real command is run as a program).
 * Proves: one admin with a random temporary password, mustChangePassword = true, nothing else created (no demo account, no seed data),
 * a second run changes nothing (exit code 3), invalid input creates nothing (exit code 1), the password only exists as a hash, and the account can log in.
 * Run: TEST_DATABASE_URL=mysql://root:@localhost:3306/madar_school_test npx tsx src/scripts/provisionIntegrationTest.ts
 * Safety: the database name must end with _test or _it and the database must have NO users. NEVER point it at a real database.
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "module";
import path from "path";
const B = process.env.BACKEND ?? process.cwd();
const req = createRequire(B + "/package.json");
const TEST_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? "";
const dbName = (() => { try { return new URL(TEST_URL).pathname.replace(/^\//, ""); } catch { return ""; } })();
if (!/_(test|it)$/.test(dbName)) { console.error("REFUSED: TEST_DATABASE_URL must point at a database whose name ends with _test or _it."); process.exit(2); }
process.env.DATABASE_URL = TEST_URL;

let passed = 0, failed = 0;
const check = (name: string, ok: boolean, detail = "") => { if (ok) { passed++; console.log(`  ✔ ${name}`); } else { failed++; console.log(`  ✘ ${name}${detail ? "  →  " + detail : ""}`); } };
const section = (t: string) => console.log(`\n${t}`);

/** Runs the real  npm run admin:provision  program (same TypeScript loader as this test). */
function cli(args: string[]) {
  const r = spawnSync(process.execPath, [...process.execArgv, path.join(B, "src/scripts/adminProvision.ts"), ...args], { cwd: B, env: { ...process.env, DATABASE_URL: TEST_URL }, encoding: "utf8" });
  let json: any = null; try { json = JSON.parse(r.stdout.trim()); } catch { /* human output */ }
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, json };
}

async function main() {
  const { PrismaClient } = process.env.GEN ? require(process.env.GEN) : req("@prisma/client");
  const { PrismaMariaDb } = process.env.ADAPTER ? require(process.env.ADAPTER) : ({} as any);
  const u = new URL(TEST_URL);
  const db = process.env.ADAPTER
    ? new PrismaClient({ adapter: new PrismaMariaDb({ host: u.hostname, port: Number(u.port || 3306), user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: dbName }) })
    : new PrismaClient({ datasources: { db: { url: TEST_URL } } });
  if ((await db.user.count()) > 0) { console.error("REFUSED: the test database must have no users."); process.exit(2); }
  const bcrypt = req("bcryptjs");
  const system = async () => JSON.stringify([await db.gradeLevel.count(), (await db.installation.findFirst())?.installationId ?? null, await db.featureSetting.count(), await db.centralLink.count()]);
  const contentCount = async () => (await Promise.all([db.teacher.count(), db.student.count(), db.parent.count(), db.schoolClass.count(), db.news.count(), db.event.count(), db.galleryImage.count(), db.schoolInfo.count()])).reduce((a: number, b: number) => a + b, 0);
  const before = await system();
  try {
    section("A. Invalid input creates nothing");
    let r = cli(["--json"]);
    check("no arguments -> exit 1, JSON says why", r.code === 1 && r.json?.created === false && r.json?.reason === "INVALID");
    r = cli(["--first-name", "رضا", "--last-name", "احمدی", "--username", "x", "--json"]);
    check("an invalid user name -> exit 1, nothing created", r.code === 1 && r.json?.created === false && (await db.user.count()) === 0);
    r = cli(["--first-name", "رضا", "--last-name", "احمدی", "--username", "admin.new", "--phone", "123", "--json"]);
    check("an invalid phone -> exit 1, nothing created", r.code === 1 && (await db.user.count()) === 0);

    section("B. The first admin");
    r = cli(["--first-name", "رضا", "--last-name", "احمدی", "--username", "admin.new", "--phone", "09121234567", "--json"]);
    const temp: string = r.json?.temporaryPassword ?? "";
    check("exit 0 and ONE json line with the user name and a 16-character temporary password", r.code === 0 && r.json?.created === true && r.json.username === "admin.new" && temp.length === 16 && r.json.mustChangePassword === true, r.stdout.slice(0, 120));
    check("the password is on stdout only, never on stderr", !r.stderr.includes(temp) && r.stdout.includes(temp));
    const admin = await db.user.findFirst({ where: { role: "ADMIN" } });
    check("exactly one user exists: an ADMIN that must change its password", (await db.user.count()) === 1 && admin.username === "admin.new" && admin.mustChangePassword === true);
    check("only a bcrypt hash is stored (it fits the temporary password, and the password is nowhere in the row)", /^\$2[aby]\$/.test(admin.passwordHash) && (await bcrypt.compare(temp, admin.passwordHash)) && !JSON.stringify(admin).includes(temp));
    check("no demo account, no teacher / student / parent / class / news / school record was created", (await contentCount()) === 0);
    check("system data is untouched (grade levels, installation id, feature settings, central link)", (await system()) === before);

    section("C. A second run changes nothing");
    const hashBefore = admin.passwordHash;
    r = cli(["--first-name", "دیگر", "--last-name", "مدیر", "--username", "admin.two", "--json"]);
    check("exit 3, created = false, reason EXISTS, no password in the answer", r.code === 3 && r.json?.created === false && r.json?.reason === "EXISTS" && !("temporaryPassword" in r.json));
    const after = await db.user.findMany();
    check("still one user; the first admin (and its password hash) is unchanged", after.length === 1 && after[0].username === "admin.new" && after[0].passwordHash === hashBefore && after[0].mustChangePassword === true);
    r = cli(["--first-name", "دیگر", "--last-name", "مدیر", "--username", "admin.new"]);
    check("human output (no --json) also refuses and prints no password", r.code === 3 && !/Temporary password/.test(r.stdout));

    section("D. The new admin can log in (and is told to change the password)");
    const prismaPath = req.resolve(B + "/src/config/prisma");
    req.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: { prisma: db } } as any;
    const app = req(B + "/src/app").default;
    const server = app.listen(0);
    try {
      const base = `http://127.0.0.1:${(server.address() as any).port}/api/v1`;
      const login = async (password: string) => { const res = await fetch(base + "/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier: "admin.new", password }) }); return { status: res.status, json: await res.json().catch(() => null) as any }; };
      let l = await login(temp);
      check("login with the temporary password works and the answer says mustChangePassword", l.status === 200 && l.json?.data?.user?.mustChangePassword === true, JSON.stringify(l.json).slice(0, 160));
      l = await login(temp + "x");
      check("a wrong password is refused", l.status === 401);
    } finally { server.close(); }
  } finally { await db.$disconnect(); }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
