/*
 * Subject categories (online classes / video library / grades) against a REAL, EMPTY, SEPARATE test database.
 * Checks the counts per real subject, the subject filters and - above all - that the BACKEND isolates teachers, classes and children.
 * Run: TEST_DATABASE_URL=mysql://root:@localhost:3306/madar_school_test npx tsx src/scripts/subjectCategoriesIntegrationTest.ts
 * Safety: the database name must end with _test or _it and the database must have no users. NEVER point it at the real database.
 */
import { createRequire } from "module";
const B = process.env.BACKEND ?? process.cwd();
const req = createRequire(B + "/package.json");
const TEST_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? "";
const dbName = (() => { try { return new URL(TEST_URL).pathname.replace(/^\//, ""); } catch { return ""; } })();
if (!/_(test|it)$/.test(dbName)) { console.error("REFUSED: TEST_DATABASE_URL must point at a database whose name ends with _test or _it."); process.exit(2); }
process.env.DATABASE_URL = TEST_URL;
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

  const U = (id: number, role: string, extra: any = {}) => ({ id, role, firstName: "ن" + id, lastName: "خ" + id, passwordHash: "x", phone: `0912000${String(id).padStart(4, "0")}`, ...extra });
  await db.user.createMany({ data: [U(1, "ADMIN"), U(5, "STAFF", { permissions: [] }), U(10, "TEACHER"), U(11, "TEACHER"), U(20, "STUDENT", { phone: null }), U(21, "STUDENT", { phone: null }), U(30, "PARENT")] });
  await db.teacher.createMany({ data: [10, 11].map((x, i) => ({ id: i + 1, userId: x, firstName: "ن" + x, lastName: "خ" + x, position: "p", subject: "s", degree: "d" })) });
  await db.schoolClass.createMany({ data: [1, 2].map((i) => ({ id: i, name: "کلاس " + i, gradeLevel: 1, academicYear: "1405-1406", homeroomTeacherId: 1 })) });
  await db.subject.createMany({ data: [{ id: 1, title: "ریاضی" }, { id: 2, title: "فارسی" }, { id: 3, title: "علوم" }, { id: 4, title: "عربی" }] });
  await db.classSubject.createMany({ data: [{ classId: 1, subjectId: 1, teacherId: 1 }, { classId: 1, subjectId: 2, teacherId: 1 }, { classId: 1, subjectId: 3, teacherId: 1 }, { classId: 2, subjectId: 1, teacherId: 2 }, { classId: 2, subjectId: 4, teacherId: 2 }] });
  const stu = (id: number, userId: number, nc: string, classId: number) => ({ id, userId, firstName: "ا", lastName: "ب" + id, nationalCode: nc, birthDate: new Date("2018-01-01"), gradeLevel: 1, fatherName: "پ", classId, studentCode: "1405-1-00" + id, entryYear: 1405, entryGrade: 1, entrySequence: id });
  await db.student.createMany({ data: [stu(1, 20, "0013542419", 1), stu(2, 21, "0013542427", 2)] });
  await db.parent.create({ data: { id: 1, userId: 30, firstName: "پ", lastName: "ت", phone: "09123334444" } });
  await db.parentStudent.create({ data: { parentId: 1, studentId: 1, relationship: "FATHER" } });
  const at = (n: number) => ({ startsAt: new Date(Date.now() + n * 3600_000 * 24), endsAt: new Date(Date.now() + n * 3600_000 * 24 + 3600_000) });
  const S = (id: number, classId: number, subjectId: number | null, teacherId: number) => ({ id, title: "جلسه " + id, classId, subjectId, teacherId, platform: "OTHER", platformLabel: "x", ...at(id) });
  await db.onlineSession.createMany({ data: [S(1, 1, 1, 1), S(2, 1, 1, 1), S(3, 1, 2, 1), S(4, 1, null, 1), S(5, 2, 1, 2), S(6, 2, 4, 2)] });
  const V = (id: number, classId: number, subjectId: number, teacherId: number, isPublished = true) => ({ id, classId, subjectId, teacherId, title: "فیلم " + id, aparatHash: "abc" + id, isPublished });
  await db.lessonVideo.createMany({ data: [V(1, 1, 1, 1), V(2, 1, 1, 1, false), V(3, 1, 2, 1), V(4, 2, 1, 2)] });
  const G = (studentId: number, subjectId: number) => ({ studentId, subjectId, term: 1, examType: "QUIZ", academicYear: "1405-1406", score: 15 });
  await db.grade.createMany({ data: [G(1, 1), G(1, 1), G(1, 2), G(2, 1)] });

  const tok = (id: number, role: string) => `${CK}=${signAuthToken({ id, role, passwordChangedAt: null })}`;
  const admin = tok(1, "ADMIN"), nobody = tok(5, "STAFF"), t1 = tok(10, "TEACHER"), t2 = tok(11, "TEACHER"), s1 = tok(20, "STUDENT"), s2 = tok(21, "STUDENT"), parent = tok(30, "PARENT");
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as any).port}/api/v1`;
  const get = async (path: string, cookie?: string) => { const res = await fetch(base + path, { headers: cookie ? { Cookie: cookie } : {} }); const text = await res.text(); let json: any = null; try { json = JSON.parse(text); } catch {} return { status: res.status, json, text }; };
  const cats = (r: any) => r.json?.data as { subjects: { id: number; title: string; total: number }[]; unassigned: number; total: number };
  const tot = (r: any, id: number) => cats(r).subjects.find((s) => s.id === id)?.total;
  const ids = (r: any) => (r.json?.data as any[]).map((x) => x.id).sort((a, b) => a - b);
  let r: any;

  section("A. Online classes: categories come from the real subjects");
  r = await get("/panel/admin/online-sessions/subject-categories", admin);
  check("admin: total 6, 1 without subject, math=3 persian=1 science=0 (listed) arabic=1", r.status === 200 && cats(r).total === 6 && cats(r).unassigned === 1 && tot(r, 1) === 3 && tot(r, 2) === 1 && tot(r, 3) === 0 && tot(r, 4) === 1, r.text.slice(0, 300));
  check("cards info: math has 3 classes ahead, 0 held; persian 1 ahead", (cats(r).subjects.find((x) => x.id === 1) as any)?.upcoming === 3 && (cats(r).subjects.find((x) => x.id === 1) as any)?.done === 0 && (cats(r).subjects.find((x) => x.id === 2) as any)?.upcoming === 1);
  r = await get("/panel/admin/online-sessions/subject-categories?classId=1", admin);
  check("admin + class filter: only class 1 (total 4, no arabic category)", cats(r).total === 4 && !cats(r).subjects.some((s) => s.id === 4), r.text.slice(0, 300));
  r = await get("/panel/admin/online-sessions/subject-categories", nobody);
  check("staff without permission -> 403", r.status === 403, String(r.status));
  r = await get("/panel/teacher/online-sessions/subject-categories", t1);
  check("teacher 1: only his 4 sessions, only his subjects (no arabic), science listed with 0", cats(r).total === 4 && tot(r, 3) === 0 && !cats(r).subjects.some((s) => s.id === 4), r.text.slice(0, 300));
  r = await get("/panel/teacher/online-sessions/subject-categories", t2);
  check("teacher 2: only his 2 sessions (math, arabic), no persian", cats(r).total === 2 && !cats(r).subjects.some((s) => s.id === 2) && tot(r, 4) === 1, r.text.slice(0, 300));
  r = await get("/panel/teacher/online-sessions/subject-categories", s1);
  check("a student cannot use the teacher endpoint -> 403", r.status === 403, String(r.status));
  r = await get("/panel/student/online-sessions/subject-categories", s1);
  check("student 1: only class 1 (total 4)", cats(r).total === 4 && !cats(r).subjects.some((s) => s.id === 4), r.text.slice(0, 300));
  r = await get("/panel/student/online-sessions/subject-categories", s2);
  check("student 2: only class 2 (total 2)", cats(r).total === 2 && tot(r, 4) === 1 && !cats(r).subjects.some((s) => s.id === 2 && (s.total ?? 0) > 0), r.text.slice(0, 300));

  section("B. Online classes: the subject filter");
  r = await get("/panel/admin/online-sessions?subjectId=1&limit=50", admin); check("admin subject=math -> sessions 1,2,5", JSON.stringify(ids(r)) === "[1,2,5]", r.text.slice(0, 200));
  r = await get("/panel/admin/online-sessions?noSubject=true&limit=50", admin); check("admin noSubject -> only session 4", JSON.stringify(ids(r)) === "[4]", r.text.slice(0, 200));
  r = await get("/panel/admin/online-sessions?subjectId=1&classId=2&limit=50", admin); check("admin class 2 + math -> only session 5 (filters coordinate)", JSON.stringify(ids(r)) === "[5]");
  r = await get("/panel/teacher/online-sessions?subjectId=1&limit=50", t1); check("teacher 1 math -> 1,2 (never session 5 of teacher 2)", JSON.stringify(ids(r)) === "[1,2]", r.text.slice(0, 200));
  r = await get("/panel/teacher/online-sessions?subjectId=4&limit=50", t1); check("teacher 1 asks for arabic (not his) -> empty", ids(r).length === 0);
  r = await get("/panel/student/online-sessions?subjectId=1&limit=50", s1); check("student 1 math -> 1,2 only", JSON.stringify(ids(r)) === "[1,2]", r.text.slice(0, 200));
  r = await get("/panel/student/online-sessions?subjectId=4&limit=50", s1); check("student 1 asks for class 2's arabic -> empty", ids(r).length === 0);

  section("C. Parent: only the linked child, read-only");
  r = await get("/panel/parent/children/1/online-sessions/subject-categories", parent); check("parent sees child 1 categories (total 4)", r.status === 200 && cats(r).total === 4, r.text.slice(0, 200));
  r = await get("/panel/parent/children/2/online-sessions/subject-categories", parent); check("parent asks for child 2 (not his) categories -> 403", r.status === 403, String(r.status));
  r = await get("/panel/parent/children/2/online-sessions", parent); check("parent asks for child 2 sessions -> 403", r.status === 403, String(r.status));
  r = await get("/panel/parent/children/2/video-library", parent); check("parent asks for child 2 videos -> 403", r.status === 403, String(r.status));
  r = await get("/panel/parent/children/2/overview", parent); check("parent asks for child 2 overview/grades -> 403", r.status === 403, String(r.status));
  r = await get("/panel/parent/children/1/online-sessions?subjectId=2", parent); check("parent child 1 persian -> session 3", JSON.stringify(ids(r)) === "[3]", r.text.slice(0, 200));
  r = await get("/panel/parent/children/1/online-sessions", s1); check("a student cannot use the parent routes -> 403", r.status === 403, String(r.status));
  r = await get("/panel/parent/children/1/online-sessions", undefined); check("no login -> 401", r.status === 401, String(r.status));

  section("D. Video library");
  r = await get("/panel/admin/video-library/subject-categories", admin); check("admin: 4 videos (unpublished counted), math=3 persian=1 science=0 arabic=0", cats(r).total === 4 && tot(r, 1) === 3 && tot(r, 2) === 1 && tot(r, 3) === 0 && cats(r).unassigned === 0, r.text.slice(0, 300));
  r = await get("/panel/admin/video-library/subject-categories?classId=2", admin); check("admin + class 2: 1 video", cats(r).total === 1);
  r = await get("/panel/teacher/video-library/subject-categories", t1); check("teacher 1: only his 3 videos", cats(r).total === 3 && !cats(r).subjects.some((s) => s.id === 4), r.text.slice(0, 300));
  r = await get("/panel/teacher/video-library/subject-categories", t2); check("teacher 2: only his 1 video", cats(r).total === 1);
  r = await get("/panel/student/video-library/subject-categories", s1); check("student 1: only PUBLISHED videos of class 1 (2: math + persian)", cats(r).total === 2 && tot(r, 1) === 1 && tot(r, 2) === 1, r.text.slice(0, 300));
  r = await get("/panel/student/video-library", s1); check("student 1 list: videos 1 and 3 (not the unpublished 2, not class 2's 4)", JSON.stringify(ids(r)) === "[1,3]", r.text.slice(0, 200));
  r = await get("/panel/student/video-library/subject-categories", s2); check("student 2: only video 4", cats(r).total === 1);
  r = await get("/panel/parent/children/1/video-library/subject-categories", parent); check("parent child 1: same as the student (2)", cats(r).total === 2);
  r = await get("/panel/parent/children/1/video-library", parent); check("parent child 1 list: videos 1 and 3", JSON.stringify(ids(r)) === "[1,3]", r.text.slice(0, 200));
  r = await get("/panel/admin/video-library?subjectId=1&classId=1", admin); check("admin class 1 + math (filters coordinate) -> videos 1,2", JSON.stringify(ids(r)) === "[1,2]", r.text.slice(0, 200));

  section("E. Grades: the categories of the student / parent page");
  r = await get("/panel/student/overview", s1);
  const gs = r.json?.data?.gradeSubjects as { subjectId: number; total: number }[];
  check("student 1: math=2 persian=1 science=0 (class lesson without grade yet), no arabic", !!gs && gs.find((x) => x.subjectId === 1)?.total === 2 && gs.find((x) => x.subjectId === 2)?.total === 1 && gs.find((x) => x.subjectId === 3)?.total === 0 && !gs.some((x) => x.subjectId === 4), r.text.slice(0, 300));
  check("student 1 sees only his own 3 grades", (r.json?.data?.grades as any[]).length === 3);
  r = await get("/panel/parent/children/1/overview", parent); check("parent child 1: same categories", (r.json?.data?.gradeSubjects as any[])?.length === 3 && (r.json?.data?.grades as any[]).length === 3, r.text.slice(0, 200));
  r = await get("/panel/student/overview", s2); check("student 2: math=1 arabic=0", (r.json?.data?.gradeSubjects as any[]).find((x) => x.subjectId === 1)?.total === 1 && (r.json?.data?.grades as any[]).length === 1);

  server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  await db.$disconnect();
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
