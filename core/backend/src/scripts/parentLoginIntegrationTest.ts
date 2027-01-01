/*
 * Parent login with the national code: end-to-end integration test (admin / staff / teacher / student) against a REAL, EMPTY, SEPARATE test database.
 * Real Express app + real JWT cookies + real SQL (row lock, unique active room key, FKs). NEVER point it at the real database.
 *
 * Run (create an empty database first and apply the migrations to it, e.g. `prisma migrate deploy` with that URL):
 *   TEST_DATABASE_URL=mysql://root:@localhost:3306/madar_school_test npx tsx src/scripts/parentLoginIntegrationTest.ts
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
  const nc = (n9: string) => { let s = 0; for (let i = 0; i < 9; i++) s += Number(n9[i]) * (10 - i); const r = s % 11; return n9 + String(r < 2 ? r : 11 - r); };
  const C = { stuA: nc("001000101"), stuB: nc("001000102"), parA: nc("002000201"), parB: nc("002000202"), clash: nc("002000203"), pre: nc("002000204"), pre2: nc("002000205"), teacher: nc("003000301") };
  await db.user.createMany({ data: [
    { id: 1, role: "ADMIN", firstName: "م", lastName: "د", passwordHash: "x", phone: "09120000001" },
    { id: 5, role: "STAFF", firstName: "ک", lastName: "ا", passwordHash: "x", phone: "09120000005", permissions: ["PARENTS_VIEW"] },
    { id: 10, role: "TEACHER", firstName: "م", lastName: "ع", passwordHash: require("bcryptjs").hashSync(C.teacher, 10), mustChangePassword: true, phone: "09120000010" },
  ] });
  await db.teacher.create({ data: { id: 1, userId: 10, nationalCode: C.teacher, firstName: "م", lastName: "ع", position: "p", subject: "s", degree: "d" } });
  await db.schoolClass.create({ data: { id: 1, name: "کلاس ۱", gradeLevel: 1, academicYear: "1405-1406", homeroomTeacherId: 1 } });
  const tok = (id: number, role: string) => `${CK}=${signAuthToken({ id, role, passwordChangedAt: null })}`;
  const admin = tok(1, "ADMIN"), staff = tok(5, "STAFF");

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
  const form = (over: any = {}) => ({ firstName: "رضا", lastName: "کریمی", nationalCode: C.stuA, birthDate: "2018-05-05", gradeLevel: 1, fatherName: "علی کریمی", parentPhone: "09125550001", parentNationalCode: C.parA, address: "تهران، خیابان آزادی، پلاک ۱۰", ...over });

  section("A. The enrollment form asks for the parent's national code");
  r = await call("POST", "/enrollments", form({ parentNationalCode: undefined })); check("form without the parent national code -> 400", r.status === 400, r.text.slice(0, 160));
  r = await call("POST", "/enrollments", form({ parentNationalCode: "1234567890" })); check("invalid (checksum) parent national code -> 400", r.status === 400);
  r = await call("POST", "/enrollments", form({ parentNationalCode: "12345" })); check("short parent national code -> 400", r.status === 400);
  r = await call("POST", "/enrollments", form()); check("valid form -> 201", r.status === 201, r.text.slice(0, 160));
  const enr1 = r.json.data.id;
  check("the request stores the parent national code", (await db.enrollment.findUnique({ where: { id: enr1 } })).parentNationalCode === C.parA);

  section("B. Approval creates the parent: username and first password = national code (hashed)");
  r = await call("PATCH", `/enrollments/${enr1}/status`, { status: "APPROVED", classId: 1 }, admin);
  check("approved -> 200", r.status === 200, r.text.slice(0, 200));
  const pc = r.json.data.approval.parentCredentials;
  check("parent credentials: username = parent national code, first password = national code", pc && pc.username === C.parA && pc.temporaryPassword === C.parA, JSON.stringify(pc));
  const parent1 = await db.parent.findUnique({ where: { phone: "09125550001" }, include: { user: true } });
  check("Parent row has the national code, account exists, must change password", parent1.nationalCode === C.parA && parent1.user.mustChangePassword === true);
  check("password stored only as a bcrypt hash (no raw code in the database)", /^\$2[aby]\$/.test(parent1.user.passwordHash) && parent1.user.passwordHash !== C.parA);
  check("the student keeps his own code and links to the parent", (await db.parentStudent.count({ where: { parentId: parent1.id } })) === 1 && !!(await db.student.findUnique({ where: { nationalCode: C.stuA } })));

  section("C. First login of the parent with the national code");
  r = await login(C.parA, "wrong-password"); check("wrong password -> 401", r.status === 401);
  r = await login(nc("009999999"), C.parA); check("unknown national code -> 401", r.status === 401);
  r = await login(C.parA, C.parA);
  check("national code + national code -> 200, must change password", r.status === 200 && r.json.data.user.mustChangePassword === true && r.json.data.user.role === "PARENT", r.text.slice(0, 200));
  check("the response has no hash / raw password", !/passwordHash|\$2[aby]\$/.test(r.text));
  const pCookie = r.cookie;
  r = await call("GET", "/panel/parent/children", undefined, pCookie); check("normal parent panel is blocked before the change (403 PASSWORD_CHANGE_REQUIRED)", r.status === 403 && /PASSWORD_CHANGE_REQUIRED/.test(r.text), r.text.slice(0, 160));
  r = await call("GET", "/auth/me", undefined, pCookie); check("but /auth/me works (so the app can redirect to the change page)", r.status === 200 && (r.json.data.mustChangePassword === true || r.json.data.user?.mustChangePassword === true), r.text.slice(0, 160));
  r = await call("POST", "/auth/change-password", { currentPassword: C.parA, newPassword: C.parA, confirmPassword: C.parA }, pCookie); check("new password = national code -> 400", r.status === 400);
  r = await call("POST", "/auth/change-password", { currentPassword: "bad-current", newPassword: "Parent9Pass", confirmPassword: "Parent9Pass" }, pCookie); check("wrong current password -> 400", r.status === 400);
  r = await call("POST", "/auth/change-password", { currentPassword: C.parA, newPassword: "Parent9Pass", confirmPassword: "Other9Pass" }, pCookie); check("repeat does not match -> 400", r.status === 400);
  r = await call("POST", "/auth/change-password", { currentPassword: C.parA, newPassword: "Parent9Pass", confirmPassword: "Parent9Pass" }, pCookie); check("valid change -> 200, flag cleared", r.status === 200 && r.json.data.user.mustChangePassword === false, r.text.slice(0, 160));
  const pCookie2 = r.cookie || pCookie;
  r = await login(C.parA, C.parA); check("the old password (national code) no longer works", r.status === 401);
  r = await login(C.parA, "Parent9Pass"); check("national code + new password -> 200", r.status === 200 && r.json.data.user.mustChangePassword === false);
  r = await login("09125550001", "Parent9Pass"); check("the mobile number still works as a second way in", r.status === 200);
  r = await call("GET", "/panel/parent/children", undefined, pCookie2); check("normal panel opens after the change", r.status === 200, r.text.slice(0, 120));

  section("D. Second child of the same parent: same account, password untouched");
  r = await call("POST", "/enrollments", form({ nationalCode: C.stuB, firstName: "امیر" })); const enr2 = r.json.data.id;
  r = await call("PATCH", `/enrollments/${enr2}/status`, { status: "APPROVED", classId: 1 }, admin);
  check("approved, no second account, no new password", r.status === 200 && !r.json.data.approval.parentCredentials && (await db.parent.count({ where: { phone: "09125550001" } })) === 1);
  r = await login(C.parA, "Parent9Pass"); check("the parent still logs in with his own password", r.status === 200);
  check("the parent now has two children", (await db.parentStudent.count({ where: { parentId: parent1.id } })) === 2);

  section("E. A national code that belongs to somebody else");
  const enr3 = (await call("POST", "/enrollments", form({ nationalCode: nc("001000103"), parentPhone: "09125550003", parentNationalCode: C.teacher, fatherName: "حسین رضایی", lastName: "رضایی" }))).json.data.id;
  r = await call("PATCH", `/enrollments/${enr3}/status`, { status: "APPROVED", classId: 1 }, admin);
  check("parent code = a teacher's code: approval still succeeds, admin gets a warning, parent has no code", r.status === 200 && /کد ملی والد/.test(r.json.data.approval.parentWarning ?? "") && (await db.parent.findUnique({ where: { phone: "09125550003" } })).nationalCode === null, r.text.slice(0, 200));
  r = await login("09125550003", r.json.data.approval.parentCredentials?.temporaryPassword ?? "x"); check("that parent logs in with the mobile and the temporary password", r.status === 200);
  r = await login(C.teacher, C.teacher); check("the teacher is not mixed up with the parent (login gives the teacher)", r.status === 401 || r.json?.data?.user?.role === "TEACHER");
  const enr4 = (await call("POST", "/enrollments", form({ nationalCode: nc("001000104"), parentPhone: "09125550004", parentNationalCode: C.stuA, fatherName: "رضا احمدی", lastName: "احمدی" }))).json.data.id;
  r = await call("PATCH", `/enrollments/${enr4}/status`, { status: "APPROVED", classId: 1 }, admin);
  check("parent code = a student's code: warning, no code stored", r.status === 200 && !!r.json.data.approval.parentWarning && (await db.parent.findUnique({ where: { phone: "09125550004" } })).nationalCode === null);

  section("F. Old parents (no national code yet): the admin enters it");
  const ou = await db.user.create({ data: { role: "PARENT", firstName: "قدیمی", lastName: "الف", phone: "09126660001", passwordHash: "$2a$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234", mustChangePassword: true } });
  const oldP = await db.parent.create({ data: { userId: ou.id, firstName: "قدیمی", lastName: "الف", phone: "09126660001" } });
  const ou2 = await db.user.create({ data: { role: "PARENT", firstName: "قدیمی", lastName: "ب", phone: "09126660002", passwordHash: await (require("bcryptjs")).hash("MyOwn123Pass", 10), mustChangePassword: false } });
  const oldP2 = await db.parent.create({ data: { userId: ou2.id, firstName: "قدیمی", lastName: "ب", phone: "09126660002" } });
  r = await login("09126660002", "MyOwn123Pass"); check("old parents keep logging in with the mobile before anything is entered", r.status === 200);
  r = await call("PATCH", `/panel/admin/parents/${oldP.id}/national-code`, { nationalCode: C.pre }, staff); check("STAFF cannot set it (admin only) -> 403", r.status === 403);
  r = await call("PATCH", `/panel/admin/parents/${oldP.id}/national-code`, { nationalCode: "1234567890" }, admin); check("invalid code -> 400", r.status === 400);
  r = await call("PATCH", `/panel/admin/parents/${oldP.id}/national-code`, { nationalCode: C.teacher }, admin); check("a code of another person -> 409", r.status === 409);
  r = await call("PATCH", `/panel/admin/parents/${oldP.id}/national-code`, { nationalCode: C.parA }, admin); check("a code of another parent -> 409", r.status === 409);
  r = await call("PATCH", `/panel/admin/parents/${oldP.id}/national-code`, { nationalCode: C.pre }, admin); check("never logged in -> code saved and first password = code", r.status === 200 && r.json.data.passwordSetToNationalCode === true, r.text.slice(0, 160));
  r = await login(C.pre, C.pre); check("...then national code + national code logs in, must change", r.status === 200 && r.json.data.user.mustChangePassword === true);
  r = await call("PATCH", `/panel/admin/parents/${oldP2.id}/national-code`, { nationalCode: C.pre2 }, admin); check("parent who chose his own password -> code saved, password NOT touched", r.status === 200 && r.json.data.passwordSetToNationalCode === false);
  r = await login(C.pre2, "MyOwn123Pass"); check("...he logs in with the code and his own password", r.status === 200);
  r = await login(C.pre2, C.pre2); check("...and the national code is not his password", r.status === 401);
  r = await call("GET", "/panel/admin/parents", undefined, admin); check("the admin list shows the code", r.status === 200 && r.json.data.some((x: any) => x.nationalCode === C.pre2));
  r = await call("PATCH", `/panel/admin/parents/99999/national-code`, { nationalCode: nc("004000401") }, admin); check("unknown parent -> 404", r.status === 404);

  section("G. Nothing else changed");
  r = await login(C.teacher, C.teacher); check("teacher still logs in with his national code", r.status === 200 && r.json.data.user.role === "TEACHER");
  r = await login(C.stuA, C.stuA); check("student still logs in with his national code", r.status === 200 && r.json.data.user.role === "STUDENT" && r.json.data.user.mustChangePassword === true);
  check("student code is kept", !!(await db.student.findUnique({ where: { nationalCode: C.stuA } })).studentCode);
  check("no raw national code stored as a password anywhere", (await db.user.findMany({ select: { passwordHash: true } })).every((x: any) => !/^\d{10}$/.test(x.passwordHash)));

  server.close(); await db.$disconnect();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
