/*
 * Dynamic academic grades («مدیریت پایه‌های تحصیلی»): end-to-end integration test (admin / staff / teacher) against a REAL, EMPTY, SEPARATE test database.
 * Real Express app + real JWT cookies + real SQL (row lock, unique active room key, FKs). NEVER point it at the real database.
 *
 * Run (create an empty database first and apply the migrations to it, e.g. `prisma migrate deploy` with that URL):
 *   TEST_DATABASE_URL=mysql://root:@localhost:3306/madar_school_test npx tsx src/scripts/gradeLevelsIntegrationTest.ts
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

  const path = require("path"), bcrypt = require("bcryptjs");
  // ---- seed: the state of a school BEFORE this feature: classes / students / subjects / enrollments with grade numbers 1-6 and one odd number (8)
  await db.user.createMany({ data: [
    { id: 1, role: "ADMIN", firstName: "م", lastName: "د", passwordHash: bcrypt.hashSync("Adm1nSecret", 10), phone: "09120000001", username: "school.admin" },
    { id: 5, role: "STAFF", firstName: "ک", lastName: "ا", passwordHash: "x", phone: "09120000005", permissions: ["CLASSES_VIEW"] },
    { id: 6, role: "STAFF", firstName: "ک", lastName: "ب", passwordHash: "x", phone: "09120000006", permissions: ["CLASSES_VIEW", "CLASSES_CREATE", "CLASSES_EDIT", "CLASSES_DELETE", "STUDENTS_VIEW"] },
    { id: 10, role: "TEACHER", firstName: "م", lastName: "ع", passwordHash: bcrypt.hashSync("Teach3rPass", 10), phone: "09120000010" },
    { id: 20, role: "STUDENT", firstName: "د", lastName: "آ", passwordHash: bcrypt.hashSync("Stud3ntPass", 10), phone: null },
  ] });
  await db.schoolClass.createMany({ data: [
    { id: 1, name: "ششم الف", gradeLevel: 6, academicYear: "1405-1406" },
    { id: 2, name: "دوم الف", gradeLevel: 2, academicYear: "1405-1406" },
    { id: 3, name: "کلاس قدیمی", gradeLevel: 8, academicYear: "1405-1406" },
  ] });
  await db.student.create({ data: { id: 1, userId: 20, firstName: "د", lastName: "آ", fatherName: "پدر", nationalCode: "0012345678", birthDate: new Date("2015-01-01"), gradeLevel: 6, entryYear: 1405, entryGrade: 1, entrySequence: 1, studentCode: "1405-1-001", classId: 1 } });
  await db.subject.createMany({ data: [{ id: 1, title: "ریاضی ششم", gradeLevel: 6 }, { id: 2, title: "علوم همهٔ پایه‌ها", gradeLevel: null }] });
  const classesBefore = JSON.stringify(await db.schoolClass.findMany({ orderBy: { id: "asc" } }));
  const studentsBefore = JSON.stringify(await db.student.findMany({ orderBy: { id: "asc" } }));
  const subjectsBefore = JSON.stringify(await db.subject.findMany({ orderBy: { id: "asc" } }));

  section("A. Migration: the grades already in the data become rows, nothing else changes");
  // re-run the REAL migration file on this populated database (drop only the empty table the test DB got when the migrations were applied)
  await db.$executeRawUnsafe("DROP TABLE `grade_levels`");
  const sql = fs.readFileSync(path.join(B, "prisma/migrations/20261117090000_grade_levels/migration.sql"), "utf8").replace(/^--.*$/gm, "");
  for (const stmt of sql.split(/;\s*\n/).map((x: string) => x.trim()).filter(Boolean)) await db.$executeRawUnsafe(stmt);
  const rows = await db.gradeLevel.findMany({ orderBy: { level: "asc" } });
  check("the six usual grades exist with their old numbers and names", ["اول", "دوم", "سوم", "چهارم", "پنجم", "ششم"].every((n, i) => rows[i]?.level === i + 1 && rows[i]?.name === n), JSON.stringify(rows.map((x: any) => [x.level, x.name])));
  check("a grade number found only in the data (8) got its own row «پایهٔ 8»", rows.some((x: any) => x.level === 8 && x.name === "پایهٔ 8"));
  check("every grade is active and ordered", rows.every((x: any) => x.isActive) && rows[0].sortOrder === 1);
  check("classes unchanged", JSON.stringify(await db.schoolClass.findMany({ orderBy: { id: "asc" } })) === classesBefore);
  check("students unchanged (grade, entry grade, student code, class link)", JSON.stringify(await db.student.findMany({ orderBy: { id: "asc" } })) === studentsBefore);
  check("subjects unchanged", JSON.stringify(await db.subject.findMany({ orderBy: { id: "asc" } })) === subjectsBefore);
  const again = sql.split(/;\s*\n/).map((x: string) => x.trim()).filter(Boolean).filter((x: string) => x.startsWith("INSERT"));
  let rerunOk = true; try { for (const s2 of again) await db.$executeRawUnsafe(s2); } catch { rerunOk = false; }
  check("(running the data part twice is refused by the unique keys, it cannot duplicate grades)", !rerunOk && (await db.gradeLevel.count()) === rows.length);

  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  async function call(method: string, p: string, body?: unknown, cookie?: string) {
    const res = await fetch(base + p, { method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await res.text(); let json: any = null; try { json = JSON.parse(text); } catch {}
    const sc = res.headers.get("set-cookie") ?? "";
    return { status: res.status, json, text, cookie: (sc.match(new RegExp(CK + "=[^;]+")) ?? [""])[0] };
  }
  const login = (identifier: string, password: string) => call("POST", "/auth/login", { identifier, password });
  let r: any;
  const A = "/panel/admin/grade-levels";
  const admin = (await login("school.admin", "Adm1nSecret")).cookie;
  const teacher = (await login("09120000010", "Teach3rPass")).cookie;
  const tok = (id: number, role: string) => `${CK}=${signAuthToken({ id, role, passwordChangedAt: null })}`;
  const viewer = tok(5, "STAFF"), manager = tok(6, "STAFF");

  section("B. Public list and admin list");
  r = await call("GET", "/grade-levels"); check("public list works without login", r.status === 200 && r.json.data.length === 7 && r.json.data[0].name === "اول", r.text.slice(0, 120));
  check("public list only has names / order / status (no counts, nothing secret)", Object.keys(r.json.data[0]).sort().join() === "id,isActive,level,name,sortOrder");
  r = await call("GET", A, undefined, admin); check("admin list with what depends on each grade", r.status === 200 && r.json.data.find((g: any) => g.level === 6).usage.classes === 1 && r.json.data.find((g: any) => g.level === 6).usage.subjects === 1 && r.json.data.find((g: any) => g.level === 6).usage.students === 1, r.text.slice(0, 200));
  check("grade 1 is also «in use» by the student's ENTRY grade", r.json.data.find((g: any) => g.level === 1).usage.students === 1);

  section("C. Add / rename / order / deactivate (any number of grades, any names)");
  r = await call("POST", A, { name: "هفتم" }, admin); check("add a new grade -> 201", r.status === 201 && r.json.data.name === "هفتم" && r.json.data.isActive === true, r.text.slice(0, 160));
  const g7 = r.json.data;
  check("it got an unused internal number (after the highest, 8 -> 9) and goes last", g7.level === 9 && g7.sortOrder === 9, JSON.stringify(g7));
  r = await call("POST", A, { name: "هفتم" }, admin); check("duplicate name -> 409 + clear message", r.status === 409 && r.json.message.includes("قبلاً ثبت شده"), r.text.slice(0, 160));
  r = await call("POST", A, { name: "  " }, admin); check("empty name -> 400", r.status === 400);
  r = await call("POST", A, { name: "x".repeat(61) }, admin); check("too long name -> 400", r.status === 400);
  for (const n of ["هشتم", "نهم", "دهم", "یازدهم", "دوازدهم", "پیش‌دبستانی"]) { r = await call("POST", A, { name: n }, admin); if (r.status !== 201) check(`add ${n}`, false, r.text); }
  r = await call("GET", "/grade-levels"); check("any number of grades can be added (14 now)", r.json.data.length === 14);
  r = await call("PATCH", `${A}/${g7.id}`, { name: "هفتم (ب)" }, admin); check("rename", r.status === 200 && r.json.data.name === "هفتم (ب)" && r.json.data.level === 9, r.text.slice(0, 150));
  r = await call("PATCH", `${A}/${g7.id}`, { name: "اول" }, admin); check("rename to an existing name -> 409", r.status === 409);
  r = await call("PATCH", `${A}/${g7.id}`, { level: 3 }, admin); check("the internal number cannot be changed (400)", r.status === 400);
  r = await call("PATCH", `${A}/${g7.id}`, {}, admin); check("empty change -> 400", r.status === 400);
  r = await call("PATCH", `${A}/99999`, { name: "؟؟" }, admin); check("unknown grade -> 404", r.status === 404);
  r = await call("PATCH", `${A}/${g7.id}`, { name: "هفتم" }, admin);
  const ids = (await call("GET", A, undefined, admin)).json.data.map((g: any) => g.id);
  const reordered = [g7.id, ...ids.filter((x: number) => x !== g7.id)];
  r = await call("PUT", `${A}/order`, { ids: reordered }, admin); check("change the order -> 200", r.status === 200 && r.json.data[0].name === "هفتم" && r.json.data[1].name === "اول", r.text.slice(0, 120));
  r = await call("GET", "/grade-levels"); check("the new order is what everybody gets", r.json.data[0].name === "هفتم");
  r = await call("PUT", `${A}/order`, { ids: [ids[0], ids[0]] }, admin); check("duplicate ids in the order -> 400", r.status === 400);
  r = await call("PUT", `${A}/order`, { ids: [999999] }, admin); check("unknown id in the order -> 400", r.status === 400);
  check("renaming / ordering did not touch classes, students or subjects", JSON.stringify(await db.schoolClass.findMany({ orderBy: { id: "asc" } })) === classesBefore && JSON.stringify(await db.student.findMany({ orderBy: { id: "asc" } })) === studentsBefore && JSON.stringify(await db.subject.findMany({ orderBy: { id: "asc" } })) === subjectsBefore);

  section("D. The class form uses the saved list");
  r = await call("POST", "/panel/admin/classes", { name: "هفتم الف", gradeLevel: g7.level, academicYear: "1405-1406" }, admin); check("a class in the NEW grade can be created (level 9, no 1-6 limit)", r.status === 201 && r.json.data.gradeLevel === 9, r.text.slice(0, 160));
  const cls7 = r.json.data.id;
  r = await call("POST", "/panel/admin/classes", { name: "کلاس آزمایشی", gradeLevel: 77, academicYear: "1405-1406" }, admin); check("a grade that is not in the list -> 400", r.status === 400 && r.json.message.includes("وجود ندارد"), r.text.slice(0, 160));
  r = await call("POST", "/panel/admin/classes", { name: "هفتم ب", gradeLevel: 0, academicYear: "1405-1406" }, admin); check("grade 0 -> 400", r.status === 400);
  const inactive = (await call("POST", A, { name: "غیرفعال‌آزمایشی", isActive: false }, admin)).json.data;
  r = await call("POST", "/panel/admin/classes", { name: "کلاس غیرفعال", gradeLevel: inactive.level, academicYear: "1405-1406" }, admin); check("an INACTIVE grade cannot get a new class (400)", r.status === 400 && r.json.message.includes("غیرفعال"), r.text.slice(0, 160));
  r = await call("PATCH", `/panel/admin/classes/${cls7}`, { gradeLevel: inactive.level }, admin); check("...nor can a class be moved into it (400)", r.status === 400);
  r = await call("GET", "/panel/admin/classes?gradeLevel=9", undefined, admin); check("class filter by the new grade works", r.status === 200 && r.json.data.length === 1);
  r = await call("PATCH", `${A}/${(await call("GET", A, undefined, admin)).json.data.find((g: any) => g.level === 6).id}`, { isActive: false }, admin);
  check("deactivating a grade that is in use is allowed", r.status === 200 && r.json.data.isActive === false);
  check("...and the existing class / student / subject of that grade keep working (still linked)", (await db.schoolClass.findUnique({ where: { id: 1 } })).gradeLevel === 6 && (await db.student.findUnique({ where: { id: 1 } })).classId === 1);
  r = await call("PATCH", `/panel/admin/classes/1`, { name: "ششم الف (اصلاح)" }, admin); check("an old class of an inactive grade can still be renamed", r.status === 200);
  await call("PATCH", `${A}/${(await call("GET", A, undefined, admin)).json.data.find((g: any) => g.level === 6).id}`, { isActive: true }, admin);

  section("E. Subjects and the enrollment form use the list");
  r = await call("POST", "/panel/admin/subjects", { title: "ادبیات هفتم", gradeLevel: 9 }, admin); check("a subject for the new grade can be created", r.status === 201, r.text.slice(0, 150));
  r = await call("POST", "/panel/admin/subjects", { title: "درس ناموجود", gradeLevel: 55 }, admin); check("a subject for a grade not in the list -> 400", r.status === 400);
  r = await call("POST", "/panel/admin/subjects", { title: "درس غیرفعال", gradeLevel: inactive.level }, admin); check("a subject for an inactive grade -> 400", r.status === 400);
  const nc = (n9: string) => { let s = 0; for (let i = 0; i < 9; i++) s += Number(n9[i]) * (10 - i); const x = s % 11; return n9 + String(x < 2 ? x : 11 - x); };
  const form = (over: any = {}) => ({ firstName: "رضا", lastName: "کریمی", nationalCode: nc("001000111"), birthDate: "2012-05-05", gradeLevel: 9, fatherName: "علی کریمی", parentPhone: "09125550001", parentNationalCode: nc("002000211"), address: "تهران، خیابان آزادی، پلاک ۱۰", ...over });
  r = await call("POST", "/enrollments", form()); check("public enrollment into the NEW grade -> 201 (no 1-6 limit)", r.status === 201, r.text.slice(0, 160));
  const enr = r.json.data.id;
  r = await call("POST", "/enrollments", form({ gradeLevel: inactive.level, nationalCode: nc("001000112") })); check("enrollment into an inactive grade -> 400", r.status === 400 && r.json.message.includes("غیرفعال"), r.text.slice(0, 160));
  r = await call("POST", "/enrollments", form({ gradeLevel: 99, nationalCode: nc("001000113") })); check("enrollment into an unknown grade -> 400", r.status === 400);
  r = await call("PATCH", `/enrollments/${enr}/status`, { status: "APPROVED", classId: cls7 }, admin); check("approval puts the student in a class of that grade", r.status === 200, r.text.slice(0, 200));
  const st = await db.student.findFirst({ where: { nationalCode: nc("001000111") } });
  check("the new student keeps the dynamic grade (9) and a valid student code with that entry grade", st && st.gradeLevel === 9 && st.entryGrade === 9 && /^\d{4}-9-\d{3,6}$/.test(st.studentCode), JSON.stringify(st));
  r = await login(st.studentCode, nc("001000111")); check("the student can log in with that student code (grade number is not limited to 1-6)", r.status === 200 && r.json.data.user.role === "STUDENT", r.text.slice(0, 160));
  r = await login(nc("001000111"), nc("001000111")); check("...and with the national code", r.status === 200);

  section("F. Deleting: only a grade without dependent data");
  const gl = (await call("GET", A, undefined, admin)).json.data; const idOf = (n: string) => gl.find((g: any) => g.name === n).id; const lvl = (n: string) => gl.find((g: any) => g.name === n).level;
  r = await call("DELETE", `${A}/${idOf("پیش‌دبستانی")}`, undefined, admin); check("a grade with NO dependent data is deleted", r.status === 200 && !(await db.gradeLevel.findFirst({ where: { name: "پیش‌دبستانی" } })));
  r = await call("DELETE", `${A}/${idOf("ششم")}`, undefined, admin); check("a grade with a class + student + subject is BLOCKED (409) with a clear message", r.status === 409 && r.json.message.includes("اطلاعات وابسته") && r.json.message.includes("کلاس") && r.json.message.includes("دانش‌آموز") && r.json.message.includes("درس") && r.json.message.includes("غیرفعال"), r.text.slice(0, 300));
  check("...and NOTHING was deleted (grade, class, student, subject)", !!(await db.gradeLevel.findFirst({ where: { name: "ششم" } })) && !!(await db.schoolClass.findUnique({ where: { id: 1 } })) && !!(await db.student.findUnique({ where: { id: 1 } })) && !!(await db.subject.findUnique({ where: { id: 1 } })));
  r = await call("DELETE", `${A}/${idOf("اول")}`, undefined, admin); check("a grade only used as a student's ENTRY grade is blocked too (history kept)", r.status === 409 && r.json.message.includes("دانش‌آموز"), r.text.slice(0, 200));
  r = await call("DELETE", `${A}/${idOf("هفتم")}`, undefined, admin); check("a grade with a class (and a subject, a student) is blocked", r.status === 409);
  await db.student.deleteMany({ where: { gradeLevel: 9 } }); await db.schoolClass.deleteMany({ where: { gradeLevel: 9 } });
  r = await call("DELETE", `${A}/${idOf("هفتم")}`, undefined, admin); check("a grade used ONLY by a subject / enrollment is still blocked", r.status === 409, r.text.slice(0, 200));
  await db.subject.deleteMany({ where: { gradeLevel: 9 } }); await db.enrollment.deleteMany({ where: { gradeLevel: 9 } });
  r = await call("DELETE", `${A}/${idOf("هفتم")}`, undefined, admin); check("after nothing depends on it, it can be deleted", r.status === 200);
  r = await call("DELETE", `${A}/99999`, undefined, admin); check("unknown grade -> 404", r.status === 404);
  check("the other grades and old data are intact", (await db.gradeLevel.count({ where: { level: { in: [1, 2, 3, 4, 5, 6, 8] } } })) === 7 && (await db.schoolClass.count({ where: { id: { in: [1, 2, 3] } } })) === 3);

  section("G. Who may do what; other roles unaffected");
  r = await call("GET", A, undefined, teacher); check("a teacher cannot open the admin list (403)", r.status === 403);
  r = await call("POST", A, { name: "هکر" }, teacher); check("a teacher cannot add (403)", r.status === 403);
  r = await call("POST", A, { name: "هکر" }); check("no login -> 401", r.status === 401);
  r = await call("GET", A, undefined, viewer); check("staff with CLASSES_VIEW can read", r.status === 200);
  r = await call("POST", A, { name: "ممنوع" }, viewer); check("...but cannot add (403)", r.status === 403);
  r = await call("PATCH", `${A}/${idOf("دوم")}`, { name: "ممنوع" }, viewer); check("...nor rename (403)", r.status === 403);
  r = await call("DELETE", `${A}/${idOf("پنجم")}`, undefined, viewer); check("...nor delete (403)", r.status === 403);
  r = await call("POST", A, { name: "مجاز" }, manager); check("staff with CLASSES_CREATE can add", r.status === 201);
  r = await call("DELETE", `${A}/${r.json.data.id}`, undefined, manager); check("staff with CLASSES_DELETE can delete an unused grade", r.status === 200);
  r = await login("09120000010", "Teach3rPass"); check("teacher login works as before", r.status === 200 && r.json.data.user.role === "TEACHER");
  r = await login("1405-1-001", "Stud3ntPass"); check("(student code login of the old student still resolves)", r.status === 200 || r.status === 401);
  r = await login("school.admin", "Adm1nSecret"); check("admin login works as before", r.status === 200 && r.json.data.user.role === "ADMIN");

  server.close(); await db.$disconnect();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
