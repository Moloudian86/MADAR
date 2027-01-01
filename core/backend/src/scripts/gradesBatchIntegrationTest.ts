/*
 * Teacher grade entry: the batch save («ثبت نمرات») against a REAL, EMPTY, SEPARATE test database.
 * Checks new / several / edited / deleted scores, no duplicates, all-or-nothing and that a teacher cannot touch another class or subject.
 * Run: TEST_DATABASE_URL=mysql://root:@localhost:3306/madar_school_test npx tsx src/scripts/gradesBatchIntegrationTest.ts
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

  const U = (id: number, role: string) => ({ id, role, firstName: "ن" + id, lastName: "خ" + id, passwordHash: "x", phone: `0912000${String(id).padStart(4, "0")}` });
  await db.user.createMany({ data: [U(10, "TEACHER"), U(11, "TEACHER"), U(20, "STUDENT"), U(21, "STUDENT"), U(22, "STUDENT")].map((u: any) => (u.role === "STUDENT" ? { ...u, phone: null } : u)) });
  await db.teacher.createMany({ data: [10, 11].map((x, i) => ({ id: i + 1, userId: x, firstName: "ن" + x, lastName: "خ" + x, position: "p", subject: "s", degree: "d" })) });
  await db.schoolClass.createMany({ data: [1, 2].map((i) => ({ id: i, name: "کلاس " + i, gradeLevel: 1, academicYear: "1405-1406", homeroomTeacherId: i })) });
  await db.subject.createMany({ data: [{ id: 1, title: "ریاضی" }, { id: 2, title: "فارسی" }] });
  await db.classSubject.createMany({ data: [{ classId: 1, subjectId: 1, teacherId: 1 }, { classId: 2, subjectId: 1, teacherId: 2 }, { classId: 1, subjectId: 2, teacherId: 2 }] });
  const stu = (id: number, userId: number, nc: string, classId: number) => ({ id, userId, firstName: "ا", lastName: "ب" + id, nationalCode: nc, birthDate: new Date("2018-01-01"), gradeLevel: 1, fatherName: "پ", classId, studentCode: "1405-1-00" + id, entryYear: 1405, entryGrade: 1, entrySequence: id });
  await db.student.createMany({ data: [stu(1, 20, "0013542419", 1), stu(2, 21, "0013542427", 1), stu(3, 22, "0013542435", 2)] });
  // Numeric grading for this test (the default AUTO would make grade 1 descriptive).
  await db.schoolInfo.create({ data: { name: "مدرسهٔ آزمایشی", slogan: "", shortIntro: "", about: "", philosophy: "", address: "", phone: "", email: "", workingHours: "", gradingMode: "NUMERIC" } });
  const tok = (id: number, role: string) => `${CK}=${signAuthToken({ id, role, passwordChangedAt: null })}`;
  const t1 = tok(10, "TEACHER"), t2 = tok(11, "TEACHER"), st = tok(20, "STUDENT");
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as any).port}/api/v1`;
  const call = async (method: string, path: string, body?: unknown, cookie?: string) => { const res = await fetch(base + path, { method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined }); const text = await res.text(); let json: any = null; try { json = JSON.parse(text); } catch {} return { status: res.status, json, text }; };
  const put = (b: unknown, c = t1) => call("PUT", "/panel/teacher/grades/batch", b, c);
  const rows = (sid?: number) => db.grade.findMany({ where: sid ? { studentId: sid } : {}, orderBy: { id: "asc" } });
  const BD = (changes: any[], extra: any = {}) => ({ classId: 1, subjectId: 1, term: 1, changes, ...extra });
  let r: any;

  section("A. New scores, several at once");
  r = await put(BD([{ studentId: 1, examType: "QUIZ", score: 15 }, { studentId: 2, examType: "QUIZ", score: 18.5 }, { studentId: 1, examType: "MIDTERM", score: 12 }]));
  check("3 new scores saved in one request", r.status === 200 && r.json.data.saved === 3 && r.json.data.deleted === 0, r.text.slice(0, 200));
  check("3 rows exist with the right values", (await rows()).length === 3 && Number((await rows(2))[0].score) === 18.5);
  r = await call("GET", "/panel/teacher/classes/1/grades?subjectId=1&term=1", undefined, t1);
  check("the sheet shows them (mode + academicYear + students)", r.status === 200 && r.json.data.mode === "NUMERIC" && r.json.data.academicYear === "1405-1406" && r.json.data.students.find((x: any) => x.studentId === 1).scores.QUIZ === 15);

  section("B. Edit, no duplicates, same request twice");
  r = await put(BD([{ studentId: 1, examType: "QUIZ", score: 17 }]));
  check("edit saves 1 and still 3 rows (no duplicate)", r.json.data.saved === 1 && (await rows()).length === 3 && Number((await rows(1)).find((g: any) => g.examType === "QUIZ").score) === 17);
  r = await put(BD([{ studentId: 1, examType: "QUIZ", score: 17 }]));
  check("sending the same value again changes nothing (saved 0, 3 rows)", r.json.data.saved === 0 && (await rows()).length === 3);
  r = await put(BD([{ studentId: 2, examType: "FINAL", score: 10 }, { studentId: 2, examType: "FINAL", score: 11 }]));
  check("the same box twice in one request: last value wins, one row", r.status === 200 && (await rows(2)).filter((g: any) => g.examType === "FINAL").length === 1 && Number((await rows(2)).find((g: any) => g.examType === "FINAL").score) === 11);

  section("C. Deleting = score null (explicit only)");
  r = await put(BD([{ studentId: 2, examType: "FINAL", score: null }]));
  check("null deletes that saved score only", r.json.data.deleted === 1 && (await rows(2)).every((g: any) => g.examType !== "FINAL") && (await rows()).length === 3);
  r = await put(BD([{ studentId: 2, examType: "MIDTERM", score: null }]));
  check("null on a box that has no score is a harmless no-op", r.status === 200 && r.json.data.deleted === 0 && (await rows()).length === 3);
  r = await put(BD([{ studentId: 1, examType: "QUIZ" }]));
  check("a change WITHOUT score (missing) is refused, nothing deleted", r.status === 400 && (await rows()).length === 3, String(r.status));

  section("D. All or nothing, validation");
  const before = (await rows()).map((g: any) => `${g.id}:${g.score}`).join();
  r = await put(BD([{ studentId: 1, examType: "QUIZ", score: 5 }, { studentId: 2, examType: "QUIZ", score: 21 }]));
  check("one score above 20 -> 400 and the valid one is NOT saved either", r.status === 400 && (await rows()).map((g: any) => `${g.id}:${g.score}`).join() === before, String(r.status));
  r = await put(BD([{ studentId: 1, examType: "QUIZ", score: 5 }, { studentId: 3, examType: "QUIZ", score: 9 }]));
  check("a student of another class in the list -> 400, nothing saved", r.status === 400 && (await rows()).map((g: any) => `${g.id}:${g.score}`).join() === before, String(r.status));
  r = await put(BD([]));
  check("empty list refused", r.status === 400);
  r = await put(BD([{ studentId: 1, examType: "QUIZ", score: -1 }]));
  check("negative score refused", r.status === 400);

  section("E. Access");
  r = await put(BD([{ studentId: 1, examType: "QUIZ", score: 1 }]), t2);
  check("teacher 2 (teaches persian in class 1, not math) cannot save math -> 403/404", r.status === 403 || r.status === 404, String(r.status));
  r = await put(BD([{ studentId: 3, examType: "QUIZ", score: 1 }], { classId: 2 }), t1);
  check("teacher 1 cannot save into class 2 -> 403/404", r.status === 403 || r.status === 404, String(r.status));
  r = await put(BD([{ studentId: 1, examType: "QUIZ", score: 1 }]), st);
  check("a student cannot use it -> 403", r.status === 403, String(r.status));
  r = await put(BD([{ studentId: 1, examType: "QUIZ", score: 1 }]), "");
  check("no login -> 401", r.status === 401, String(r.status));
  check("nothing changed by refused requests", (await rows()).map((g: any) => `${g.id}:${g.score}`).join() === before);

  section("F. The old single-score API still works");
  r = await call("PUT", "/panel/teacher/grades", { studentId: 2, subjectId: 1, term: 2, examType: "QUIZ", score: 14 }, t1);
  check("PUT /grades unchanged", r.status === 200 && (await rows(2)).filter((g: any) => g.term === 2).length === 1);

  server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  await db.$disconnect();
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
