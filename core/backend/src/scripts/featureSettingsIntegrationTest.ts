/*
 * Site feature management (hide from menu / disable per role) against a REAL, EMPTY, SEPARATE test database.
 * The settings are OWNER-CONTROLLED: they are changed only through the owner service (modules/owner), never through the school admin's API.
 * Checks that the old admin API is a closed door (403), hiding, full disabling (page API + overview + admin area), re-enabling, other roles untouched and persistence after a restart.
 * Run: TEST_DATABASE_URL=mysql://root:@localhost:3306/madar_school_test npx tsx src/scripts/featureSettingsIntegrationTest.ts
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
  const PHASE2 = process.env.PHASE === "2";
  if (!PHASE2 && (await db.user.count()) > 0) { console.error("REFUSED: the test database is not empty."); process.exit(2); }
  const prismaPath = req.resolve(B + "/src/config/prisma");
  req.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: { prisma: db } } as any;
  const app = req(B + "/src/app").default;
  const { signAuthToken } = req(B + "/src/middlewares/auth");

  const tok = (id: number, role: string) => `${CK}=${signAuthToken({ id, role, passwordChangedAt: null })}`;
  const A = tok(1, "ADMIN"), ST = tok(5, "STAFF"), T = tok(10, "TEACHER"), S = tok(20, "STUDENT"), P = tok(30, "PARENT");
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as any).port}/api/v1`;
  const call = async (method: string, path: string, body?: unknown, cookie?: string) => { const res = await fetch(base + path, { method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined }); const text = await res.text(); let json: any = null; try { json = JSON.parse(text); } catch {} return { status: res.status, json, text }; };
  const owner = req(B + "/src/modules/owner/owner.service");
  // the ONLY way to change a setting is the owner service (what the server tool and, later, MADAR Central use)
  const set = async (moduleKey: string, role: string, hiddenFromMenu: boolean, disabled: boolean) => {
    try { const data = await owner.setFeature({ moduleKey, role, hiddenFromMenu, disabled }); return { status: 200, json: { data }, text: "" }; }
    catch (e: any) { return { status: e.statusCode ?? 500, json: { message: e.message }, text: String(e.message) }; }
  };
  const closedDoor = async (method: string, cookie: string, body?: unknown) => { const x = await call(method, "/panel/admin/feature-settings", body, cookie); return x.status === 403 && x.json?.code === "OWNER_CONTROLLED"; };
  const features = async (cookie: string) => (await call("GET", "/panel/features", undefined, cookie)).json?.data as { hidden: string[]; disabled: string[] };
  let r: any;

  if (PHASE2) {
    section("Phase 2: a NEW process (= after a restart) still knows the settings");
    check("student: grades still disabled", (await features(S)).disabled.includes("grades"));
    check("teacher: onlineSessions still hidden but not disabled", (await features(T)).hidden.includes("onlineSessions") && !(await features(T)).disabled.includes("onlineSessions"));
    r = await call("GET", "/panel/student/overview", undefined, S); check("student overview grades still emptied", r.json.data.grades.length === 0);
    r = await call("GET", "/panel/parent/children/1/overview", undefined, P); check("parent overview grades still there", r.json.data.grades.length === 1);
    check("the school admin still cannot change features (403 OWNER_CONTROLLED)", await closedDoor("PUT", A, { moduleKey: "grades", role: "STUDENT", hiddenFromMenu: false, disabled: false }));
    server.close(); await db.$disconnect(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
  }

  const U = (id: number, role: string, extra: any = {}) => ({ id, role, firstName: "ن" + id, lastName: "خ" + id, passwordHash: "x", phone: role === "STUDENT" ? null : `0912000${String(id).padStart(4, "0")}`, ...extra });
  await db.user.createMany({ data: [U(1, "ADMIN"), U(5, "STAFF", { permissions: ["ONLINE_SESSIONS_VIEW", "CLASSES_VIEW"] }), U(10, "TEACHER"), U(20, "STUDENT"), U(30, "PARENT")] });
  await db.teacher.create({ data: { id: 1, userId: 10, firstName: "ن", lastName: "خ", position: "p", subject: "s", degree: "d" } });
  await db.schoolClass.create({ data: { id: 1, name: "کلاس ۱", gradeLevel: 1, academicYear: "1405-1406", homeroomTeacherId: 1 } });
  await db.subject.create({ data: { id: 1, title: "ریاضی" } });
  await db.classSubject.create({ data: { classId: 1, subjectId: 1, teacherId: 1 } });
  await db.student.create({ data: { id: 1, userId: 20, firstName: "ا", lastName: "ب", nationalCode: "0013542419", birthDate: new Date("2018-01-01"), gradeLevel: 1, fatherName: "پ", classId: 1, studentCode: "1405-1-001", entryYear: 1405, entryGrade: 1, entrySequence: 1 } });
  await db.parent.create({ data: { id: 1, userId: 30, firstName: "پ", lastName: "ت", phone: "09123334444" } });
  await db.parentStudent.create({ data: { parentId: 1, studentId: 1, relationship: "FATHER" } });
  await db.grade.create({ data: { studentId: 1, subjectId: 1, term: 1, examType: "QUIZ", academicYear: "1405-1406", score: 15 } });
  const gradeRows = () => db.grade.count();
  const ov = async (cookie: string, path: string) => (await call("GET", path, undefined, cookie)).json?.data;
  const SO = "/panel/student/overview", PO = "/panel/parent/children/1/overview", TG = "/panel/teacher/classes/1/grades?subjectId=1&term=1";

  section("A. Default: nothing hidden, nothing disabled (the site behaves as before)");
  for (const [n, c] of [["ADMIN", A], ["STAFF", ST], ["TEACHER", T], ["STUDENT", S], ["PARENT", P]] as const) { const f = await features(c); check(`${n}: no hidden / disabled`, f.hidden.length === 0 && f.disabled.length === 0); }
  check("student overview has the grade", (await ov(S, SO)).grades.length === 1);
  r = await call("GET", TG, undefined, T); check("teacher grades API works", r.status === 200);
  r = await call("GET", "/panel/admin/online-sessions", undefined, A); check("admin online sessions API works", r.status === 200);
  r = await call("GET", "/panel/admin/online-sessions", undefined, ST); check("staff (has the permission) online sessions API works", r.status === 200);

  section("B. The old admin API is a closed door; the owner service is the only way in");
  r = { status: 200, json: { data: await owner.listFeatures() }, text: "" };
  const mods = r.json?.data?.modules as any[];
  check("owner service reads the catalogue (grades for teacher/student/parent only; news for admin+staff only)", r.status === 200 && mods.find((m) => m.key === "grades").roles.map((x: any) => x.role).join() === "TEACHER,STUDENT,PARENT" && mods.find((m) => m.key === "news").roles.map((x: any) => x.role).join() === "ADMIN,STAFF", r.text.slice(0, 200));
  check("catalogue has the real parts (classes, exams, onlineSessions, videoLibrary, grades, reportCard, homework, attendance, schedule)", ["classes", "exams", "onlineSessions", "videoLibrary", "grades", "reportCard", "homework", "attendance", "schedule"].every((k) => mods.some((m) => m.key === k)));
  check("everything defaults to enabled", mods.every((m) => m.roles.every((x: any) => !x.hiddenFromMenu && !x.disabled)));
  r = await call("GET", "/panel/admin/feature-settings", undefined, ST); check("STAFF cannot open it (403)", r.status === 403);
  r = await call("PUT", "/panel/admin/feature-settings", { moduleKey: "grades", role: "STUDENT", hiddenFromMenu: true, disabled: false }, T); check("teacher cannot change it (403)", r.status === 403);
  r = await call("GET", "/panel/admin/feature-settings", undefined, S); check("student cannot open it (403)", r.status === 403);
  r = await call("GET", "/panel/admin/feature-settings"); check("no login (401)", r.status === 401);
  r = await set("nothing", "STUDENT", true, false); check("unknown part refused (400)", r.status === 400);
  r = await set("news", "STUDENT", true, false); check("a part that does not exist for the role refused (400)", r.status === 400);
  check("school admin: GET / PUT / POST / DELETE on the old API -> 403 OWNER_CONTROLLED", (await closedDoor("GET", A)) && (await closedDoor("PUT", A, { moduleKey: "grades", role: "STUDENT", hiddenFromMenu: true, disabled: true })) && (await closedDoor("POST", A, {})) && (await closedDoor("DELETE", A)));
  check("a refused admin request saved nothing", (await db.featureSetting.count()) === 0 && (await features(S)).disabled.length === 0);
  r = await call("PUT", "/panel/admin/feature-settings", { moduleKey: "grades", role: "STUDENT", hiddenFromMenu: true, disabled: true }, ST); check("STAFF PUT -> 403", r.status === 403);

  section("C. Hide from menu (student, grades): only the menu flag, data and API keep working, other roles unchanged");
  r = await set("grades", "STUDENT", true, false); check("saved", r.status === 200 && r.json.data.hiddenFromMenu === true && r.json.data.disabled === false);
  let f = await features(S); check("student: grades hidden, not disabled", f.hidden.includes("grades") && !f.disabled.includes("grades"));
  check("student overview still has the grade (function kept)", (await ov(S, SO)).grades.length === 1);
  f = await features(P); check("parent: unchanged", f.hidden.length === 0);
  f = await features(T); check("teacher: unchanged", f.hidden.length === 0);
  r = await call("GET", TG, undefined, T); check("teacher grades API unchanged", r.status === 200);

  section("D. Disable completely (student, grades): API / overview refused, data kept, other roles unchanged");
  r = await set("grades", "STUDENT", false, true); check("saved; disabled also means hidden", r.json.data.disabled === true && r.json.data.hiddenFromMenu === true);
  f = await features(S); check("student: grades disabled and hidden", f.disabled.includes("grades") && f.hidden.includes("grades"));
  const o = await ov(S, SO); check("student overview: grades / gradeSubjects emptied", o.grades.length === 0 && o.gradeSubjects.length === 0);
  check("student overview: the other parts still work (schedule, homework, exams arrays present)", Array.isArray(o.schedule) && Array.isArray(o.homeworks) && Array.isArray(o.exams) && o.student.id === 1);
  check("parent overview still has the grade", (await ov(P, PO)).grades.length === 1);
  r = await call("GET", TG, undefined, T); check("teacher grades API still works", r.status === 200);
  check("the grade is still in the database", (await gradeRows()) === 1);

  section("E. Disable (teacher, grades): direct API refused, data kept, re-enable restores");
  await set("grades", "TEACHER", false, true);
  r = await call("GET", TG, undefined, T); check("GET sheet -> 403 FEATURE_DISABLED", r.status === 403 && r.json?.code === "FEATURE_DISABLED", r.text.slice(0, 160));
  r = await call("PUT", "/panel/teacher/grades/batch", { classId: 1, subjectId: 1, term: 1, changes: [{ studentId: 1, examType: "QUIZ", score: 20 }] }, T); check("PUT batch -> 403", r.status === 403);
  r = await call("PUT", "/panel/teacher/grades", { studentId: 1, subjectId: 1, term: 1, examType: "QUIZ", score: 20 }, T); check("PUT single -> 403", r.status === 403);
  check("nothing was written (still 1 grade, score 15)", (await gradeRows()) === 1 && Number((await db.grade.findFirst())!.score) === 15);
  r = await call("GET", "/panel/teacher/classes", undefined, T); check("the teacher's other pages still work (classes list)", r.status === 200);
  await set("grades", "TEACHER", false, false); await set("grades", "STUDENT", false, false);
  r = await call("GET", TG, undefined, T); check("re-enabled: teacher sheet works again with the OLD data", r.status === 200 && r.json.data.students[0].scores.QUIZ === 15);
  check("re-enabled: student overview has the grade again", (await ov(S, SO)).grades.length === 1);
  check("both flags off = the row is gone (back to default)", (await db.featureSetting.count()) === 0);

  section("F. Other parts and roles are independent (homework / online classes / videos)");
  await set("homework", "STUDENT", false, true);
  r = await call("GET", "/panel/student/homeworks", undefined, S); check("student homework API -> 403", r.status === 403);
  r = await call("GET", "/panel/teacher/homeworks", undefined, T); check("teacher homework API still works", r.status === 200);
  check("student overview: homework emptied", (await ov(S, SO)).homeworks.length === 0);
  await set("onlineSessions", "STUDENT", false, true);
  r = await call("GET", "/panel/student/online-sessions", undefined, S); check("student online sessions -> 403", r.status === 403);
  r = await call("GET", "/panel/parent/children/1/online-sessions", undefined, P); check("parent online sessions still work", r.status === 200);
  r = await call("GET", "/panel/teacher/online-sessions", undefined, T); check("teacher online sessions still work", r.status === 200);
  await set("videoLibrary", "PARENT", false, true);
  r = await call("GET", "/panel/parent/children/1/video-library", undefined, P); check("parent videos -> 403", r.status === 403);
  r = await call("GET", "/panel/student/video-library", undefined, S); check("student videos still work", r.status === 200);
  r = await call("GET", "/panel/parent/children", undefined, P); check("the parent's child list still works", r.status === 200);

  section("G. Admin area: disable for STAFF / for ADMIN; the main admin keeps the settings page");
  await set("onlineSessions", "STAFF", false, true);
  r = await call("GET", "/panel/admin/online-sessions", undefined, ST); check("staff online sessions -> 403 FEATURE_DISABLED", r.status === 403 && r.json?.code === "FEATURE_DISABLED", r.text.slice(0, 160));
  r = await call("GET", "/panel/admin/online-sessions", undefined, A); check("admin online sessions still work (settings are per role)", r.status === 200);
  r = await call("GET", "/panel/admin/classes", undefined, ST); check("staff other part (classes) still works", r.status === 200);
  await set("onlineSessions", "ADMIN", false, true); await set("classes", "ADMIN", true, false);
  r = await call("GET", "/panel/admin/online-sessions", undefined, A); check("admin online sessions -> 403 once disabled for ADMIN", r.status === 403);
  r = await call("GET", "/panel/admin/classes", undefined, A); check("admin classes (only hidden) still work", r.status === 200);
  check("the school admin STILL cannot change features after all of this (403 OWNER_CONTROLLED)", await closedDoor("PUT", A, { moduleKey: "onlineSessions", role: "ADMIN", hiddenFromMenu: false, disabled: false }));
  r = await set("onlineSessions", "ADMIN", false, false); check("the owner service can switch it back on", r.status === 200 && (await call("GET", "/panel/admin/online-sessions", undefined, A)).status === 200);
  r = await call("GET", "/panel/admin/stats", undefined, A); check("the admin dashboard is not a part and keeps working", r.status === 200);
  r = await call("GET", "/panel/admin/permissions", undefined, A); check("permission screen keeps working", r.status === 200);

  section("H. Settings survive a restart");
  await set("grades", "STUDENT", false, true); await set("onlineSessions", "TEACHER", true, false); await set("grades", "TEACHER", false, false);
  const before = await db.featureSetting.count();
  server.close(); await db.$disconnect();
  const { execFileSync } = req("child_process");
  let out = ""; let ok = false;
  try { out = execFileSync(process.execPath, [req.resolve("tsx/cli"), __filename], { env: { ...process.env, PHASE: "2" }, encoding: "utf8" }); ok = true; } catch (e: any) { out = String(e.stdout ?? e); }
  console.log(out.trim().split("\n").map((l: string) => "  " + l).join("\n"));
  check("the second process (fresh start) passed all its checks", ok && /0 failed/.test(out));
  check("rows were in the table (" + before + ")", before >= 2);

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
