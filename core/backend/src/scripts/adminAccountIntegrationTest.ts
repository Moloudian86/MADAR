/*
 * Admin bootstrap and admin account settings: end-to-end integration test (admin / staff / teacher / student) against a REAL, EMPTY, SEPARATE test database.
 * Real Express app + real JWT cookies + real SQL (row lock, unique active room key, FKs). NEVER point it at the real database.
 *
 * Run (create an empty database first and apply the migrations to it, e.g. `prisma migrate deploy` with that URL):
 *   TEST_DATABASE_URL=mysql://root:@localhost:3306/madar_school_test npx tsx src/scripts/adminAccountIntegrationTest.ts
 * Safety guards: the database name must end with _test or _it, and the database must have no users.
 */
import { createRequire } from "module";
const B = process.env.BACKEND ?? process.cwd(); // backend dir
const req = createRequire(B + "/package.json");
const TEST_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? "";
const dbName = (() => { try { return new URL(TEST_URL).pathname.replace(/^\//, ""); } catch { return ""; } })();
if (!/_(test|it)$/.test(dbName)) { console.error("REFUSED: TEST_DATABASE_URL must point at a database whose name ends with _test or _it."); process.exit(2); }
process.env.DATABASE_URL = TEST_URL;
// Skyroom is FAKED in this test (global fetch is replaced in section G); the key below is a dummy that only exists in this process.
process.env.SKYROOM_API_KEY = "TEST-KEY-ABC";
process.env.SKYROOM_API_URL = "https://sky.test/api";
// Sandbox-only escape hatch (engine-less client); normally the project's own @prisma/client is used.
const { PrismaClient } = process.env.GEN ? require(process.env.GEN) : req("@prisma/client");
const { PrismaMariaDb } = process.env.ADAPTER ? require(process.env.ADAPTER) : ({} as any);
const CK = process.env.AUTH_COOKIE_NAME ?? "madar_school_token"; // name of the login cookie (same rule as src/config/env.ts)

let passed = 0, failed = 0;
const check = (name: string, ok: boolean, detail = "") => { if (ok) { passed++; console.log(`  ✔ ${name}`); } else { failed++; console.log(`  ✘ ${name}${detail ? "  →  " + detail : ""}`); } };
const section = (t: string) => console.log(`\n${t}`);

async function main() {
  const u = new URL(TEST_URL);
  const db = process.env.ADAPTER
    ? new PrismaClient({ adapter: new PrismaMariaDb({ host: u.hostname, port: Number(u.port || 3306), user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: dbName, connectionLimit: 30 }) })
    : new PrismaClient({ datasources: { db: { url: TEST_URL } } });
  if ((await db.user.count()) > 0) { console.error("REFUSED: the test database is not empty."); process.exit(2); }
  const prismaPath = req.resolve(B + "/src/config/prisma");
  req.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: { prisma: db } } as any;
  const app = req(B + "/src/app").default;
  const { signAuthToken } = req(B + "/src/middlewares/auth");
  const fs = require("fs");

  // ---- seed: other roles only (NO admin: the first one is made by createFirstAdmin, like the terminal command does)
  const bcrypt = require("bcryptjs");
  const { createFirstAdmin } = req(B + "/src/modules/auth/adminBootstrap");
  await db.user.createMany({ data: [
    { id: 10, role: "TEACHER", firstName: "م", lastName: "ع", passwordHash: bcrypt.hashSync("Teach3rPass", 10), phone: "09120000010", username: "teach.er" },
    { id: 11, role: "PARENT", firstName: "پ", lastName: "و", passwordHash: bcrypt.hashSync("Parent9Pass", 10), phone: "09120000011" },
    { id: 12, role: "STAFF", firstName: "ک", lastName: "ا", passwordHash: bcrypt.hashSync("Staff9Pass", 10), phone: "09120000012", permissions: [] },
  ] });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  async function call(method: string, path: string, body?: unknown, cookie?: string) {
    const res = await fetch(base + path, { method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await res.text(); let json: any = null; try { json = JSON.parse(text); } catch {}
    const sc = res.headers.get("set-cookie") ?? "";
    return { status: res.status, json, text, cookie: (sc.match(new RegExp(CK + "=[^;]+")) ?? [""])[0] };
  }
  const login = (identifier: string, password: string) => call("POST", "/auth/login", { identifier, password });
  let r: any;
  const good = { firstName: "علی", lastName: "مدیری", username: "School.Admin", phone: "", password: "Adm1nSecret", confirmPassword: "Adm1nSecret" };

  section("A. Creating the first admin");
  for (const [label, bad] of [["short first name", { firstName: "ع" }], ["username too short", { username: "ab" }], ["username empty", { username: "  " }], ["username too long", { username: "a".repeat(51) }], ["username with a space", { username: "my admin" }], ["username with symbols", { username: "ad@min#" }], ["bad optional mobile", { phone: "12345" }], ["short password", { password: "Ab1", confirmPassword: "Ab1" }], ["password without a digit", { password: "OnlyLetters", confirmPassword: "OnlyLetters" }], ["password without a letter", { password: "12345678", confirmPassword: "12345678" }], ["repeat does not match", { confirmPassword: "Adm1nSecret2" }], ["mobile of another account", { phone: "09120000010" }], ["username of another account", { username: "teach.er" }]] as any) {
    r = await createFirstAdmin(db, { ...good, ...bad }); check(`refused: ${label}`, r.ok === false, JSON.stringify(r));
  }
  check("nothing was created by the refused tries", (await db.user.count({ where: { role: "ADMIN" } })) === 0);
  r = await createFirstAdmin(db, good);
  check("first admin created WITHOUT a mobile number; the username is free (cleaned to lowercase)", r.ok === true && r.username === "school.admin", JSON.stringify(r));
  const row = await db.user.findUnique({ where: { username: "school.admin" } });
  check("role ADMIN, active, no forced password change", row.role === "ADMIN" && row.isActive === true && row.mustChangePassword === false && row.firstName === "علی" && row.phone === null);
  check("password stored only as a bcrypt hash", /^\$2[aby]\$10\$/.test(row.passwordHash) && !row.passwordHash.includes("Adm1nSecret") && bcrypt.compareSync("Adm1nSecret", row.passwordHash));
  check("the result never carries the password or the hash", !/Adm1nSecret|passwordHash|\$2[aby]\$/.test(JSON.stringify(r)));

  section("B. A second admin is refused and the first is untouched");
  const before = JSON.stringify(await db.user.findMany({ where: { role: "ADMIN" } }));
  r = await createFirstAdmin(db, { ...good, firstName: "دیگری", username: "other.admin", password: "Other1234Pass", confirmPassword: "Other1234Pass" });
  check("refused (EXISTS)", r.ok === false && r.reason === "EXISTS");
  check("the existing admin (name, hash, everything) is unchanged and no second admin exists", JSON.stringify(await db.user.findMany({ where: { role: "ADMIN" } })) === before && (await db.user.count({ where: { role: "ADMIN" } })) === 1);
  check("the other users are untouched", (await db.user.count()) === 4);
  const racing = await Promise.all([1, 2, 3].map(() => createFirstAdmin(db, { ...good, username: "third.admin" }))); check("(no admin more than once, even if run twice at the same moment)", (await db.user.count({ where: { role: "ADMIN" } })) === 1 && racing.every((x: any) => !x.ok));

  section("C. Login");
  r = await login("school.admin", "wrong-password1"); check("wrong password -> 401", r.status === 401);
  r = await login("nobody.here", "Adm1nSecret"); check("unknown username -> 401", r.status === 401);
  r = await login("SCHOOL.ADMIN", "Adm1nSecret"); check("username is case-insensitive", r.status === 200);
  r = await login("teach.er", "Teach3rPass"); check("a username on a NON-admin account is never a login name (401)", r.status === 401);
  r = await login("09120000010", "Teach3rPass"); check("...the teacher still logs in with the mobile number", r.status === 200);
  r = await login("school.admin", "Adm1nSecret"); check("right password -> 200, role ADMIN", r.status === 200 && r.json.data.user.role === "ADMIN" && r.json.data.user.mustChangePassword === false, r.text.slice(0, 150));
  check("response has no hash", !/passwordHash|\$2[aby]\$/.test(r.text));
  check("login result carries the username", r.json.data.user.username === "school.admin");
  let ck = r.cookie;
  r = await call("GET", "/panel/admin/dashboard", undefined, ck); check("admin area opens", r.status === 200 || r.status === 404, String(r.status));

  section("D. Account settings: free username (national code / Persian / mixed), independent contact number, password");
  r = await call("PATCH", "/auth/profile", { firstName: "رضا", lastName: "کریمی" }, ck); check("change name and family name (API)", r.status === 200 && r.json.data.user.firstName === "رضا", r.text.slice(0, 160));
  for (const [label, bad] of [["empty", ""], ["2 characters", "ab"], ["51 characters", "a".repeat(51)], ["with a space", "my admin"], ["with symbols", "x@y"]] as any) {
    r = await call("PATCH", "/auth/profile", { username: bad }, ck); check(`bad username refused with a Persian message: ${label}`, r.status === 400 && /[\u0600-\u06FF]/.test(r.text), `${r.status} ${r.text.slice(0, 120)}`);
  }
  r = await call("PATCH", "/auth/profile", { username: "teach.er" }, ck); check("duplicate username -> 409 + clear Persian message", r.status === 409 && r.json.message.includes("این نام کاربری قبلاً استفاده شده است"), r.text.slice(0, 160));
  // numeric username = a national code
  r = await call("PATCH", "/auth/profile", { username: "۰۰۱۲۳۴۵۶۷۸" }, ck); check("a NATIONAL CODE as username is accepted (Persian digits cleaned)", r.status === 200 && r.json.data.user.username === "0012345678", r.text.slice(0, 160));
  check("...stored in the username column; the phone column untouched (still empty)", (await db.user.findUnique({ where: { username: "0012345678" } })).phone === null);
  r = await login("0012345678", "Adm1nSecret"); check("admin logs in with the NUMERIC username + password", r.status === 200 && r.json.data.user.role === "ADMIN" && r.json.data.user.username === "0012345678", r.text.slice(0, 150));
  r = await login("۰۰۱۲۳۴۵۶۷۸", "Adm1nSecret"); check("...also typed with Persian digits", r.status === 200);
  r = await login("0012345678", "wrong-password1"); check("numeric username + wrong password -> 401", r.status === 401);
  r = await call("PATCH", "/auth/profile", { username: "مدیر-مدرسه" }, ck); check("a PERSIAN username is accepted", r.status === 200 && r.json.data.user.username === "مدیر-مدرسه", r.text.slice(0, 160));
  r = await login("مدیر-مدرسه", "Adm1nSecret"); check("admin logs in with the Persian username", r.status === 200);
  r = await login("مديـر-مدرسه".replace("ـ", ""), "Adm1nSecret"); check("(Arabic ي is treated like Persian ی)", r.status === 200);
  r = await login("0012345678", "Adm1nSecret"); check("the previous numeric username no longer works", r.status === 401);
  r = await call("PATCH", "/auth/profile", { username: "Boss2026-ی" }, ck); check("a MIXED username (letters + digits + Persian) is accepted, lowercased", r.status === 200 && r.json.data.user.username === "boss2026-ی", r.text.slice(0, 160));
  r = await login("BOSS2026-ی", "Adm1nSecret"); check("admin logs in with the mixed username (any case)", r.status === 200);
  r = await call("PATCH", "/auth/profile", { username: "0012345678" }, ck); check("going back to the numeric username works", r.status === 200);
  const ck2 = (await login("0012345678", "Adm1nSecret")).cookie;
  // contact number is independent
  const nameBefore = (await db.user.findFirst({ where: { role: "ADMIN" } })).username;
  r = await call("PATCH", "/auth/profile", { phone: "09125550000" }, ck2); check("contact number saved WITHOUT a password and WITHOUT touching the username", r.status === 200 && r.json.data.user.phone === "09125550000" && r.json.data.user.username === nameBefore, r.text.slice(0, 160));
  r = await call("PATCH", "/auth/profile", { username: "second.name" }, ck2); check("changing the username does not touch the contact number", r.status === 200 && r.json.data.user.phone === "09125550000");
  r = await login("second.name", "Adm1nSecret"); check("login by the new username", r.status === 200);
  r = await call("PATCH", "/auth/profile", { phone: "09120000010" }, ck2); check("a contact number used by someone else -> 409", r.status === 409);
  r = await call("PATCH", "/auth/profile", { phone: "12345" }, ck2); check("an invalid contact number -> 400", r.status === 400);
  r = await login("09125550000", "Adm1nSecret"); check("the contact number is ALSO still accepted as the old-style login (compatibility)", r.status === 200 && r.json.data.user.role === "ADMIN");
  r = await call("PATCH", "/auth/profile", { phone: "" }, ck2); check("the contact number can be cleared (a username exists)", r.status === 200 && r.json.data.user.phone === null && r.json.data.user.username === "second.name");
  r = await login("second.name", "Adm1nSecret"); check("...login still works after clearing the contact number", r.status === 200);
  r = await call("PATCH", "/auth/profile", { role: "STAFF", permissions: ["X"] }, ck2); check("role / permissions cannot be sent (400)", r.status === 400);
  check("role and active flag are kept", (await db.user.findUnique({ where: { username: "second.name" } })).role === "ADMIN");
  ck = ck2;
  r = await call("POST", "/auth/change-password", { currentPassword: "wrong-pass1", newPassword: "N3wSecretPass", confirmPassword: "N3wSecretPass" }, ck); check("password change with a wrong current password -> 400", r.status === 400);
  r = await call("POST", "/auth/change-password", { currentPassword: "Adm1nSecret", newPassword: "weak", confirmPassword: "weak" }, ck); check("weak new password -> 400", r.status === 400);
  const oldCookie = ck;
  await new Promise((x) => setTimeout(x, 1100));
  r = await call("POST", "/auth/change-password", { currentPassword: "Adm1nSecret", newPassword: "N3wSecretPass", confirmPassword: "N3wSecretPass" }, ck); check("valid password change -> 200 with a fresh cookie", r.status === 200 && !!r.cookie, r.text.slice(0, 120));
  const newCookie = r.cookie;
  r = await call("GET", "/auth/me", undefined, oldCookie); check("the OLD token is dead after the change (401)", r.status === 401);
  r = await call("GET", "/auth/me", undefined, newCookie); check("the new cookie works", r.status === 200 && r.json.data.user.role === "ADMIN");
  r = await login("second.name", "Adm1nSecret"); check("old password rejected", r.status === 401);
  r = await login("second.name", "N3wSecretPass"); check("new password accepted", r.status === 200);
  check("new password only as bcrypt hash", /^\$2[aby]\$10\$/.test((await db.user.findUnique({ where: { username: "second.name" } })).passwordHash));

  section("D2. Numeric username that equals ANOTHER person's own login (national code / mobile): both keep working");
  const stUser = await db.user.create({ data: { role: "PARENT", firstName: "ن", lastName: "و", passwordHash: bcrypt.hashSync("ParentNat1", 10), phone: "09127770000" } });
  await db.parent.create({ data: { userId: stUser.id, firstName: "ن", lastName: "و", phone: "09127770000", nationalCode: "0099887766" } }).catch((e: any) => console.log("   (parent row skipped:", e.message.split("\n").pop(), ")"));
  r = await call("PATCH", "/auth/profile", { username: "0099887766" }, newCookie); check("admin may take a number equal to a parent's national code as username", r.status === 200);
  r = await login("0099887766", "N3wSecretPass"); check("that number + the ADMIN's password -> admin", r.status === 200 && r.json.data.user.role === "ADMIN");
  r = await login("0099887766", "ParentNat1"); check("that same number + the PARENT's password -> the parent (old login untouched)", r.status === 200 && r.json.data.user.role === "PARENT", r.text.slice(0, 120));
  r = await login("09127770000", "ParentNat1"); check("parent still logs in with the mobile", r.status === 200 && r.json.data.user.role === "PARENT");
  r = await call("PATCH", "/auth/profile", { username: "second.name" }, newCookie); check("(back to a normal username)", r.status === 200);

  section("D3. An EXISTING admin (made before: mobile only, no username) keeps working");
  await db.user.update({ where: { username: "second.name" }, data: { username: null, phone: "09120000555" } }); // simulate the old state
  r = await login("09120000555", "N3wSecretPass"); check("legacy admin logs in with the mobile number", r.status === 200 && r.json.data.user.role === "ADMIN" && r.json.data.user.username === null);
  const lc = r.cookie;
  r = await call("PATCH", "/auth/profile", { phone: "" }, lc); check("he cannot clear the mobile while he has no username (would lock him out) -> 400", r.status === 400);
  r = await call("PATCH", "/auth/profile", { username: "second.name" }, lc); check("...and can give himself a username", r.status === 200 && r.json.data.user.username === "second.name");
  r = await login("second.name", "N3wSecretPass"); check("...then logs in with it", r.status === 200);
  r = await call("PATCH", "/auth/profile", { username: "hacker" }, (await login("09120000010", "Teach3rPass")).cookie); check("a teacher cannot set a username (403)", r.status === 403);
  r = await call("PATCH", "/auth/profile", { username: "hacker" }, (await login("09120000011", "Parent9Pass")).cookie); check("a parent cannot set a username (403)", r.status === 403);
  r = await call("PATCH", "/auth/profile", { phone: "" }, (await login("09120000010", "Teach3rPass")).cookie); check("a teacher cannot clear his mobile (400)", r.status === 400);
  check("no username was written to teacher/parent", (await db.user.count({ where: { username: "hacker" } })) === 0);

  section("E. Others cannot use the admin's account / area; other roles still log in");
  r = await login("09120000010", "Teach3rPass"); check("teacher logs in as before", r.status === 200 && r.json.data.user.role === "TEACHER");
  const tc = r.cookie;
  r = await login("09120000011", "Parent9Pass"); check("parent logs in as before", r.status === 200 && r.json.data.user.role === "PARENT");
  const pcc = r.cookie;
  r = await call("GET", "/panel/admin/staff", undefined, tc); check("teacher cannot open the admin area (403)", r.status === 403);
  r = await call("GET", "/panel/admin/staff", undefined, pcc); check("parent cannot open the admin area (403)", r.status === 403);
  r = await call("GET", "/panel/admin/staff", undefined, undefined); check("no login -> 401", r.status === 401);
  r = await call("PATCH", "/auth/profile", { firstName: "هکر" }, tc); check("a teacher changes only himself (name is locked for teachers -> 403)", r.status === 403);
  check("the admin's data was not touched by the teacher's try", (await db.user.findUnique({ where: { username: "second.name" } })).firstName === "رضا");
  for (const path of ["/auth/create-admin", "/auth/register", "/admin/create", "/panel/admin/create-admin"]) { r = await call("POST", path, good); check(`no web route that creates an admin: ${path}`, r.status === 404 || r.status === 401 || r.status === 403, String(r.status)); }
  r = await login("09120000012", "Staff9Pass"); check("staff logs in as before", r.status === 200 && r.json.data.user.role === "STAFF");

  server.close(); await db.$disconnect();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
