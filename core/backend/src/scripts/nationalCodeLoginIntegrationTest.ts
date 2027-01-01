/*
 * National-code login without password change (student/parent/teacher): end-to-end integration test (admin / staff / teacher / student) against a REAL, EMPTY, SEPARATE test database.
 * Real Express app + real JWT cookies + real SQL (row lock, unique active room key, FKs). NEVER point it at the real database.
 *
 * Run (create an empty database first and apply the migrations to it, e.g. `prisma migrate deploy` with that URL):
 *   TEST_DATABASE_URL=mysql://root:@localhost:3306/madar_school_test npx tsx src/scripts/nationalCodeLoginIntegrationTest.ts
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

  // ---- seed
  const bc = require("bcryptjs");
  const nc = (n9: string) => { let s = 0; for (let i = 0; i < 9; i++) s += Number(n9[i]) * (10 - i); const r = s % 11; return n9 + String(r < 2 ? r : 11 - r); };
  const C = { stu: nc("001000101"), par: nc("002000201"), par2: nc("002000202"), teach: nc("003000301"), stuX: nc("001000109") };
  await db.user.createMany({ data: [
    { id: 1, role: "ADMIN", firstName: "م", lastName: "د", passwordHash: bc.hashSync("Adm1nPass9", 10), phone: "09120000001" },
    { id: 5, role: "STAFF", firstName: "ک", lastName: "ا", passwordHash: bc.hashSync("Staff9Pass", 10), phone: "09120000005", permissions: ["PARENTS_VIEW"] },
    // existing accounts created by the OLD policy (still must change) - they must not be touched
    { id: 20, role: "PARENT", firstName: "ق", lastName: "پ", passwordHash: bc.hashSync("OldTemp123", 10), phone: "09126660001", mustChangePassword: true },
    { id: 21, role: "PARENT", firstName: "ق", lastName: "ب", passwordHash: bc.hashSync("MyOwn123Pass", 10), phone: "09126660002", mustChangePassword: false },
  ] });
  await db.parent.createMany({ data: [{ userId: 20, firstName: "ق", lastName: "پ", phone: "09126660001" }, { userId: 21, firstName: "ق", lastName: "ب", phone: "09126660002" }] });
  await db.schoolClass.create({ data: { id: 1, name: "کلاس ۱", gradeLevel: 1, academicYear: "1405-1406" } });
  const before = await db.user.findMany({ where: { id: { in: [20, 21] } }, orderBy: { id: "asc" } });
  const tok = (id: number, role: string) => `${CK}=${signAuthToken({ id, role, passwordChangedAt: null })}`;
  const admin = tok(1, "ADMIN");
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  async function call(method: string, path: string, body?: unknown, cookie?: string) {
    const res = await fetch(base + path, { method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await res.text(); let json: any = null; try { json = JSON.parse(text); } catch {}
    const sc = res.headers.get("set-cookie") ?? "";
    return { status: res.status, json, text, cookie: (sc.match(new RegExp(CK + "=[^;]+")) ?? [""])[0] };
  }
  const login = (identifier: string, password: string) => call("POST", "/auth/login", { identifier, password });
  const form = (over: any = {}) => ({ firstName: "رضا", lastName: "کریمی", nationalCode: C.stu, birthDate: "2018-05-05", gradeLevel: 1, fatherName: "علی کریمی", parentPhone: "09125550001", parentNationalCode: C.par, address: "تهران، خیابان آزادی، پلاک ۱", ...over });
  const NEW_PW = { currentPassword: "x", newPassword: "Brand9NewPass", confirmPassword: "Brand9NewPass" };
  let r: any;

  section("A. Approval of a new student + parent");
  r = await call("POST", "/enrollments", form()); check("enrollment accepted", r.status === 201, r.text.slice(0, 200));
  r = await call("PATCH", `/enrollments/${r.json.data.id}/status`, { status: "APPROVED", classId: 1 }, admin);
  check("approved", r.status === 200, r.text.slice(0, 200));
  check("student username and first password = national code", r.json.data.approval.credentials.username === C.stu && r.json.data.approval.credentials.temporaryPassword === C.stu);
  check("parent username and first password = national code", r.json.data.approval.parentCredentials.username === C.par && r.json.data.approval.parentCredentials.temporaryPassword === C.par);
  const su = await db.user.findFirst({ where: { student: { is: { nationalCode: C.stu } } } });
  const pu = await db.user.findFirst({ where: { parent: { is: { nationalCode: C.par } } } });
  check("both stored as bcrypt hashes, no forced change", /^\$2[aby]\$/.test(su.passwordHash) && su.passwordHash !== C.stu && /^\$2[aby]\$/.test(pu.passwordHash) && !su.mustChangePassword && !pu.mustChangePassword);
  check("parent-child link kept", (await db.parentStudent.count({ where: { parent: { userId: pu.id } } })) === 1);

  section("B. Student and parent log in at once and use the panel");
  r = await login(C.stu, C.stu); check("student logs in with national code, no forced change, canChangePassword=false", r.status === 200 && r.json.data.user.role === "STUDENT" && r.json.data.user.mustChangePassword === false && r.json.data.user.canChangePassword === false, r.text.slice(0, 200));
  const sCookie = r.cookie;
  r = await call("GET", "/panel/student/overview", undefined, sCookie); check("student panel opens", r.status === 200, r.text.slice(0, 120));
  r = await call("POST", "/auth/change-password", { ...NEW_PW, currentPassword: C.stu }, sCookie); check("student change-password via API -> 403 PASSWORD_CHANGE_DISABLED", r.status === 403 && /PASSWORD_CHANGE_DISABLED/.test(r.text) && /فعلاً امکان تغییر رمز عبور وجود ندارد/.test(r.text), r.text.slice(0, 200));
  r = await login(C.stu, C.stu); check("password unchanged: still logs in", r.status === 200);
  r = await login(C.par, C.par); check("parent logs in with national code, no forced change", r.status === 200 && r.json.data.user.role === "PARENT" && r.json.data.user.mustChangePassword === false && r.json.data.user.canChangePassword === false, r.text.slice(0, 200));
  const pCookie = r.cookie;
  r = await call("GET", "/panel/parent/children", undefined, pCookie); check("parent panel opens", r.status === 200, r.text.slice(0, 120));
  r = await call("POST", "/auth/change-password", { ...NEW_PW, currentPassword: C.par }, pCookie); check("parent change-password -> 403 PASSWORD_CHANGE_DISABLED", r.status === 403 && /PASSWORD_CHANGE_DISABLED/.test(r.text));

  section("C. New teacher (created by the admin)");
  r = await call("POST", "/panel/admin/staff", { firstName: "معلم", lastName: "نو", phone: "09127770001", position: "معلم ریاضی", role: "TEACHER", nationalCode: C.teach }, admin);
  check("teacher created", r.status === 201, r.text.slice(0, 200));
  check("credentials: username = national code, password = national code", r.json.data.credentials.username === C.teach && r.json.data.credentials.temporaryPassword === C.teach);
  r = await call("POST", "/panel/admin/staff", { firstName: "معلم", lastName: "دو", phone: "09127770002", position: "معلم", role: "TEACHER", nationalCode: C.teach }, admin); check("duplicate national code refused (409)", r.status === 409, String(r.status));
  r = await login(C.teach, C.teach); check("teacher logs in with national code, no forced change", r.status === 200 && r.json.data.user.role === "TEACHER" && r.json.data.user.mustChangePassword === false && r.json.data.user.canChangePassword === false, r.text.slice(0, 200));
  const tCookie = r.cookie;
  r = await call("GET", "/panel/teacher/classes", undefined, tCookie); check("teacher panel opens", r.status === 200, r.text.slice(0, 120));
  r = await call("POST", "/auth/change-password", { ...NEW_PW, currentPassword: C.teach }, tCookie); check("teacher change-password -> 403", r.status === 403 && /PASSWORD_CHANGE_DISABLED/.test(r.text));
  r = await call("POST", "/auth/change-password", { ...NEW_PW, currentPassword: C.teach }, undefined); check("no login -> 401", r.status === 401);

  section("D. Existing accounts are untouched and still usable");
  const after = await db.user.findMany({ where: { id: { in: [20, 21] } }, orderBy: { id: "asc" } });
  check("existing parents: rows identical (hash and flags)", JSON.stringify(before) === JSON.stringify(after));
  r = await login("09126660001", "OldTemp123"); check("old parent who never changed: logs in, NOT forced to change any more", r.status === 200 && r.json.data.user.mustChangePassword === false, r.text.slice(0, 160));
  r = await call("GET", "/panel/parent/children", undefined, r.cookie); check("...and reaches his panel", r.status === 200);
  r = await login("09126660002", "MyOwn123Pass"); check("old parent with his own password logs in as before", r.status === 200);

  section("E. Admin and staff can still change their password");
  r = await login("09120000001", "Adm1nPass9"); check("admin logs in, canChangePassword=true", r.status === 200 && r.json.data.user.canChangePassword === true, r.text.slice(0, 160));
  const aCookie = r.cookie;
  r = await call("POST", "/auth/change-password", { currentPassword: "Adm1nPass9", newPassword: "Brand9NewPass", confirmPassword: "Brand9NewPass" }, aCookie); check("admin change-password -> 200", r.status === 200, r.text.slice(0, 160));
  r = await login("09120000001", "Brand9NewPass"); check("admin logs in with the new password", r.status === 200);
  r = await login("09120000005", "Staff9Pass"); check("staff logs in, canChangePassword=true", r.status === 200 && r.json.data.user.canChangePassword === true);
  r = await call("POST", "/auth/change-password", { currentPassword: "Staff9Pass", newPassword: "Staff9New1", confirmPassword: "Staff9New1" }, r.cookie); check("staff change-password -> 200", r.status === 200, r.text.slice(0, 160));

  section("F. Wrong passwords / national codes still fail");
  r = await login(C.stu, "bad"); check("wrong password -> 401", r.status === 401);
  r = await login(C.stuX, C.stuX); check("unknown national code -> 401", r.status === 401);
  r = await call("POST", "/enrollments", form({ nationalCode: C.stuX, parentNationalCode: "1234567890" })); check("invalid parent national code -> 400", r.status === 400);

  server.close(); await db.$disconnect();
  console.log(`\nResult: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
