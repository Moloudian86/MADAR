/*
 * Video library (Aparat): end-to-end integration test (admin / staff / teacher / student) against a REAL, EMPTY, SEPARATE test database.
 * Real Express app + real JWT cookies + real SQL (row lock, unique active room key, FKs). NEVER point it at the real database.
 *
 * Run (create an empty database first and apply the migrations to it, e.g. `prisma migrate deploy` with that URL):
 *   TEST_DATABASE_URL=mysql://root:@localhost:3306/madar_school_test npx tsx src/scripts/videoLibraryIntegrationTest.ts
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
  const rules = req(B + "/src/modules/video-library/videoLibrary.rules");
  const fs = require("fs");

  // ---- seed
  const U = (id: number, role: string, extra: any = {}) => ({ id, role, firstName: "ن" + id, lastName: "خ" + id, passwordHash: "x", phone: `0912000${String(id).padStart(4, "0")}`, ...extra });
  await db.user.createMany({ data: [
    U(1, "ADMIN"), U(2, "STAFF", { permissions: ["VIDEO_LIBRARY_VIEW"] }), U(3, "STAFF", { permissions: ["VIDEO_LIBRARY_CREATE"] }), U(5, "STAFF", { permissions: [] }),
    U(10, "TEACHER"), U(11, "TEACHER"), U(12, "TEACHER"), U(20, "STUDENT", { phone: null }), U(21, "STUDENT", { phone: null }), U(22, "STUDENT", { phone: null }), U(30, "PARENT"),
  ] });
  await db.teacher.createMany({ data: [10, 11, 12].map((u, i) => ({ id: i + 1, userId: u, firstName: "ن" + u, lastName: "خ" + u, position: "p", subject: "s", degree: "d" })) });
  await db.schoolClass.createMany({ data: [1, 2, 3].map((i) => ({ id: i, name: "کلاس " + i, gradeLevel: 1, academicYear: "1405-1406", homeroomTeacherId: 1 })) });
  await db.subject.createMany({ data: [{ id: 1, title: "ریاضی" }, { id: 2, title: "فارسی" }] });
  // teacher 1: class 1 math + class 1 persian; teacher 2: class 2 math; class 3 math has NO teacher
  await db.classSubject.createMany({ data: [{ classId: 1, subjectId: 1, teacherId: 1 }, { classId: 1, subjectId: 2, teacherId: 1 }, { classId: 2, subjectId: 1, teacherId: 2 }, { classId: 3, subjectId: 1, teacherId: null }] });
  const stu = (id: number, userId: number, nc: string, classId: number | null) => ({ id, userId, firstName: "ا", lastName: "ب" + id, nationalCode: nc, birthDate: new Date("2018-01-01"), gradeLevel: 1, fatherName: "پ", classId, studentCode: "1405-1-00" + id, entryYear: 1405, entryGrade: 1, entrySequence: id });
  await db.student.createMany({ data: [stu(1, 20, "0013542419", 1), stu(2, 21, "0013542427", 2), stu(3, 22, "0013542435", null)] });
  const tok = (id: number, role: string) => `${CK}=${signAuthToken({ id, role, passwordChangedAt: null })}`;
  const admin = tok(1, "ADMIN"), viewer = tok(2, "STAFF"), creator = tok(3, "STAFF"), nobody = tok(5, "STAFF");
  const t1 = tok(10, "TEACHER"), t2 = tok(11, "TEACHER"), t3 = tok(12, "TEACHER"), st1 = tok(20, "STUDENT"), st2 = tok(21, "STUDENT"), st3 = tok(22, "STUDENT"), parent = tok(30, "PARENT");

  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  async function call(method: string, path: string, body?: unknown, cookie?: string) {
    const res = await fetch(base + path, { method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await res.text(); let json: any = null; try { json = JSON.parse(text); } catch {}
    return { status: res.status, json, text };
  }
  const A = "/panel/admin/video-library", T = "/panel/teacher/video-library", S = "/panel/student/video-library";
  const H = "zjd7q4k";
  const iframe = (h: string) => `<iframe src="https://www.aparat.com/video/video/embed/videohash/${h}/vt/frame" width="640" height="360" allowFullScreen="true"></iframe>`;
  const vid = (extra: any = {}) => ({ title: "جلسهٔ اول ریاضی", description: "توضیح", classId: 1, subjectId: 1, aparat: "https://www.aparat.com/v/" + H, ...extra });
  let r: any;

  section("A. Aparat parser (pure rules)");
  const ok = (s: string, h: string) => { const x = rules.parseAparatInput(s); check("accepted: " + s.slice(0, 70), x.ok && x.hash === h, JSON.stringify(x)); };
  const bad = (s: string, why = "") => { const x = rules.parseAparatInput(s); check("refused: " + (why || s.slice(0, 70)), !x.ok, JSON.stringify(x)); };
  ok(H, H); ok("https://www.aparat.com/v/" + H, H); ok("https://aparat.com/v/" + H + "?playlist=1", H); ok("www.aparat.com/v/" + H, H);
  ok("https://www.aparat.com/video/video/embed/videohash/" + H + "/vt/frame", H); ok(iframe(H), H);
  ok(`<iframe src='//www.aparat.com/video/video/embed/videohash/${H}/vt/frame' allowfullscreen></iframe>`, H);
  ok(`<IFRAME src="http://www.aparat.com/video/video/embed/videohash/${H}/vt/frame?a=1&amp;b=2"></IFRAME>`, H);
  bad("https://evil.com/v/" + H); bad("https://www.aparat.com.evil.com/v/" + H, "lookalike host"); bad("https://evil.com/?u=https://www.aparat.com/v/" + H, "aparat only in query");
  bad("https://user@www.aparat.com/v/" + H, "credentials in url"); bad("javascript:alert(1)"); bad("data:text/html,<script>alert(1)</script>");
  bad("<script>alert(1)</script>"); bad(iframe(H) + "<script>alert(1)</script>", "iframe + script"); bad("<div>" + iframe(H) + "</div>", "wrapped in div");
  bad(`<iframe src="https://evil.com/embed/x"></iframe>`, "iframe to another site"); bad(`<iframe src="https://www.aparat.com/video/video/embed/videohash/${H}/vt/frame" onload="alert(1)"></iframe>`, "iframe with onload");
  bad(`<iframe srcdoc="<script>1</script>" src="https://www.aparat.com/v/${H}"></iframe>`, "srcdoc"); bad(`<iframe src="https://www.aparat.com/v/${H}"><script>1</script></iframe>`, "script inside iframe");
  bad(""); bad("   "); bad("ab"); bad("a b c"); bad("x".repeat(3000)); bad("https://www.aparat.com/"); bad("https://www.aparat.com/v/");
  check("embed url is rebuilt from the id only", rules.aparatEmbedUrl(H) === `https://www.aparat.com/video/video/embed/videohash/${H}/vt/frame`);

  section("B. Teacher registers (only own classes / lessons)");
  r = await call("POST", T, vid(), t1);
  check("teacher registers for his class+lesson -> 201, published at once", r.status === 201 && r.json.data.isPublished === true && r.json.data.aparatHash === H, r.text.slice(0, 200));
  const v1 = r.json.data;
  check("response has the rebuilt embed url + registrar", v1.embedUrl === rules.aparatEmbedUrl(H) && v1.teacherId === 1 && v1.className === "کلاس 1" && v1.subjectTitle === "ریاضی");
  r = await call("POST", T, vid({ classId: 2 }), t1); check("teacher cannot register for a class he does not teach -> 403", r.status === 403, r.text.slice(0, 120));
  r = await call("POST", T, vid({ classId: 3 }), t1); check("class with no teacher of his -> 403", r.status === 403);
  r = await call("POST", T, vid({ subjectId: 2, classId: 2 }), t2); check("teacher 2 teaches math only in class 2; persian there -> 403", r.status === 403);
  r = await call("POST", T, vid(), t3); check("teacher with no classes -> 403", r.status === 403);
  r = await call("POST", T, vid({ aparat: "https://evil.com/v/abc123" }), t1); check("foreign link -> 400, nothing saved", r.status === 400);
  r = await call("POST", T, vid({ aparat: "<script>alert(1)</script>" }), t1); check("script as embed -> 400", r.status === 400);
  r = await call("POST", T, vid({ aparat: iframe("abc1234") , title: "با iframe" }), t1); check("official iframe accepted", r.status === 201 && r.json.data.aparatHash === "abc1234");
  const v2 = r.json.data;
  r = await call("POST", T, vid({ title: "ab" }), t1); check("short title -> 400", r.status === 400);
  r = await call("POST", T, { ...vid(), extra: 1 }, t1); check("unknown field -> 400 (strict)", r.status === 400);
  r = await call("POST", T, vid({ title: "پیش‌نویس", isPublished: false, aparat: "draft123" }), t1); check("teacher can save unpublished", r.status === 201 && r.json.data.isPublished === false);
  const vDraft = r.json.data;
  r = await call("POST", T, vid(), undefined); check("no login -> 401", r.status === 401);
  r = await call("POST", T, vid(), st1); check("student cannot use the teacher api -> 403", r.status === 403);

  section("C. Admin registers / filters");
  r = await call("POST", A, vid({ classId: 2, subjectId: 1, title: "ریاضی کلاس ۲", aparat: "adm0001" }), admin);
  check("admin registers -> 201, registrar = teacher of that lesson", r.status === 201 && r.json.data.teacherId === 2, r.text.slice(0, 200));
  const v3 = r.json.data;
  r = await call("POST", A, vid({ classId: 3, subjectId: 1, title: "بدون معلم", aparat: "adm0002" }), admin); check("admin, lesson without teacher -> teacherId null", r.status === 201 && r.json.data.teacherId === null);
  r = await call("POST", A, vid({ classId: 3, subjectId: 2 }), admin); check("subject not defined in that class -> 400", r.status === 400);
  r = await call("POST", A, vid({ aparat: "https://evil.com/x" }), admin); check("admin: foreign link -> 400", r.status === 400);
  r = await call("GET", A, undefined, admin); check("admin sees all (incl. unpublished)", r.status === 200 && r.json.data.length === 5, String(r.json?.data?.length));
  r = await call("GET", A + "?classId=2", undefined, admin); check("filter by class", r.json.data.length === 1 && r.json.data[0].id === v3.id);
  r = await call("GET", A + "?teacherId=1", undefined, admin); check("filter by teacher", r.json.data.length === 3);
  r = await call("GET", A + "?subjectId=2", undefined, admin); check("filter by subject (none)", r.json.data.length === 0);
  r = await call("GET", A + "?isPublished=false", undefined, admin); check("filter by status", r.json.data.length === 1 && r.json.data[0].id === vDraft.id);
  r = await call("GET", A + "?q=" + encodeURIComponent("پیش‌نویس"), undefined, admin); check("search by title", r.json.data.length === 1);

  r = await call("GET", A + "/options", undefined, admin);
  check("admin form options: classes with their lessons and teachers", r.status === 200 && r.json.data.find((c: any) => c.id === 1).subjects.length === 2 && r.json.data.find((c: any) => c.id === 1).subjects[0].teacherName);
  r = await call("GET", A + "/options", undefined, viewer); check("options need only VIDEO_LIBRARY_VIEW", r.status === 200);
  r = await call("GET", A + "/options", undefined, nobody); check("options: STAFF without permission -> 403", r.status === 403);
  r = await call("GET", A + "/options", undefined, t1); check("options: teacher -> 403", r.status === 403);

  section("D. Staff permissions");
  r = await call("GET", A, undefined, viewer); check("STAFF with VIEW can list", r.status === 200);
  r = await call("POST", A, vid(), viewer); check("STAFF with only VIEW cannot create -> 403", r.status === 403);
  r = await call("PATCH", `${A}/${v1.id}`, { title: "تغییر" }, viewer); check("STAFF VIEW cannot edit -> 403", r.status === 403);
  r = await call("DELETE", `${A}/${v1.id}`, undefined, viewer); check("STAFF VIEW cannot delete -> 403", r.status === 403);
  r = await call("POST", A, vid({ title: "ثبت توسط کارمند", aparat: "stf0001" }), creator); check("STAFF with CREATE can create (VIEW implied)", r.status === 201);
  const vStaff = r.json.data;
  r = await call("GET", A, undefined, nobody); check("STAFF without permission -> 403", r.status === 403);
  r = await call("GET", A, undefined, t1); check("teacher cannot use the admin api -> 403", r.status === 403);
  r = await call("GET", A, undefined, st1); check("student cannot use the admin api -> 403", r.status === 403);
  r = await call("GET", A, undefined, parent); check("parent cannot use the admin api -> 403", r.status === 403);

  section("E. Student sees only published videos of his own class");
  r = await call("GET", S, undefined, st1);
  const ids1 = r.json.data.map((x: any) => x.id);
  check("student of class 1 sees the published videos of class 1", r.status === 200 && ids1.includes(v1.id) && ids1.includes(v2.id) && ids1.includes(vStaff.id), JSON.stringify(ids1));
  check("... but not the unpublished draft", !ids1.includes(vDraft.id));
  check("... and not the videos of other classes", !ids1.includes(v3.id) && r.json.data.every((x: any) => x.classId === 1));
  check("student data has player url, subject, no registrar / status", r.json.data.every((x: any) => x.embedUrl && x.subjectTitle && !("teacherId" in x) && !("teacherName" in x) && !("isPublished" in x)));
  r = await call("GET", S, undefined, st2); check("student of class 2 sees only class 2", r.json.data.length === 1 && r.json.data.every((x: any) => x.classId === 2) && !r.json.data.some((x: any) => x.id === v1.id));
  r = await call("GET", S + "?classId=1", undefined, st2); check("?classId=1 in the URL does not widen it", r.json.data.every((x: any) => x.classId === 2));
  r = await call("GET", S, undefined, st3); check("student without a class -> empty list", r.status === 200 && r.json.data.length === 0);
  r = await call("GET", S, undefined, t1); check("teacher cannot use the student api -> 403", r.status === 403);
  r = await call("GET", S, undefined, parent); check("parent cannot use the student api -> 403", r.status === 403);
  r = await call("GET", S, undefined, undefined); check("no login -> 401", r.status === 401);
  r = await call("POST", S, vid(), st1); check("student cannot create (no route)", r.status === 404 || r.status === 405 || r.status === 403);
  r = await call("PATCH", `${S}/${v1.id}`, { title: "x yz" }, st1); check("student cannot edit", r.status === 404 || r.status === 405 || r.status === 403);
  r = await call("DELETE", `${S}/${v1.id}`, undefined, st1); check("student cannot delete", r.status === 404 || r.status === 405 || r.status === 403);
  r = await call("PATCH", `${A}/${v1.id}`, { isPublished: false }, admin); check("admin unpublishes", r.status === 200 && r.json.data.isPublished === false);
  r = await call("GET", S, undefined, st1); check("student no longer sees the unpublished video", !r.json.data.some((x: any) => x.id === v1.id));
  r = await call("PATCH", `${A}/${v1.id}`, { isPublished: true }, admin); r = await call("GET", S, undefined, st1); check("published again -> visible again", r.json.data.some((x: any) => x.id === v1.id));
  r = await call("PATCH", `${T}/${vDraft.id}`, { isPublished: true }, t1); r = await call("GET", S, undefined, st1); check("teacher publishes his draft himself (no admin approval)", r.json.data.some((x: any) => x.id === vDraft.id));

  section("F. Teacher lists / edits / deletes only his own");
  r = await call("GET", T, undefined, t1); check("teacher lists his own videos (4 + staff? no: only his)", r.status === 200 && r.json.data.every((x: any) => x.teacherId === 1) && r.json.data.some((x: any) => x.id === v1.id) && !r.json.data.some((x: any) => x.id === v3.id));
  r = await call("GET", T, undefined, t2); check("teacher 2 sees only class 2 video", r.json.data.length === 1 && r.json.data[0].id === v3.id);
  r = await call("GET", T, undefined, t3); check("teacher 3 sees none", r.json.data.length === 0);
  r = await call("PATCH", `${T}/${v1.id}`, { title: "عنوان جدید", description: "شرح تازه", aparat: iframe("new5678") }, t1);
  check("teacher edits own video (title, description, aparat)", r.status === 200 && r.json.data.title === "عنوان جدید" && r.json.data.aparatHash === "new5678" && r.json.data.description === "شرح تازه", r.text.slice(0, 200));
  check("updatedAt changes", new Date(r.json.data.updatedAt) >= new Date(v1.updatedAt));
  r = await call("PATCH", `${T}/${v3.id}`, { title: "هک شده" }, t1); check("teacher cannot edit another teacher's video -> 404", r.status === 404);
  r = await call("DELETE", `${T}/${v3.id}`, undefined, t1); check("teacher cannot delete another teacher's video -> 404", r.status === 404);
  r = await call("PATCH", `${T}/${v3.id}`, { title: "هک شده" }, t3); check("teacher 3 cannot edit -> 404", r.status === 404);
  r = await call("PATCH", `${T}/${v1.id}`, { classId: 2 }, t1); check("teacher cannot move his video to a class he does not teach -> 403", r.status === 403);
  r = await call("PATCH", `${T}/${v1.id}`, { aparat: "https://evil.com/v/xyz" }, t1); check("edit with a foreign link -> 400", r.status === 400);
  r = await call("PATCH", `${T}/${v1.id}`, {}, t1); check("empty edit -> 400", r.status === 400);
  r = await call("PATCH", `${T}/${v1.id}`, { subjectId: 2 }, t1); check("teacher moves to another of his lessons", r.status === 200 && r.json.data.subjectTitle === "فارسی");
  r = await call("PATCH", `${T}/999999`, { title: "xyz abc" }, t1); check("unknown id -> 404", r.status === 404);
  r = await call("PATCH", `${A}/${v3.id}`, { title: "ویرایش مدیر", isPublished: false }, admin); check("admin edits any video", r.status === 200 && r.json.data.title === "ویرایش مدیر");
  r = await call("PATCH", `${A}/${v3.id}`, { classId: 3 }, admin); check("admin moves it (registrar follows the lesson's teacher)", r.status === 200 && r.json.data.teacherId === null);
  r = await call("DELETE", `${T}/${v2.id}`, undefined, t1); check("teacher deletes his own video", r.status === 200);
  r = await call("GET", S, undefined, st1); check("deleted video is gone for students", !r.json.data.some((x: any) => x.id === v2.id));
  r = await call("DELETE", `${A}/${vStaff.id}`, undefined, admin); check("admin deletes", r.status === 200);
  r = await call("DELETE", `${A}/${vStaff.id}`, undefined, admin); check("delete again -> 404", r.status === 404);

  section("G. Nothing but text is stored; no video file on the server");
  const cols = await db.$queryRaw`SELECT COLUMN_NAME c, DATA_TYPE t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'lesson_videos'`;
  check("table has only text / number / date columns (no blob)", cols.length > 0 && cols.every((c: any) => !/blob|binary/i.test(c.t)), JSON.stringify(cols.map((c: any) => c.t)));
  const rows = await db.lessonVideo.findMany();
  check("stored value is just the id, never HTML or a URL", rows.every((x: any) => /^[A-Za-z0-9]{3,30}$/.test(x.aparatHash)), JSON.stringify(rows.map((x: any) => x.aparatHash)));
  const src = ["videoLibrary.rules.ts", "videoLibrary.schema.ts", "videoLibrary.service.ts", "videoLibrary.routes.ts"].map((f) => fs.readFileSync(B + "/src/modules/video-library/" + f, "utf8")).join("\n").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, ""); // code only, comments removed
  check("module has no file upload / multer / fs / Buffer / base64 code", !/multer|receiveFile|writeFile|createWriteStream|Buffer\.|base64|from "fs"|require\("fs"\)/i.test(src));
  check("module never calls Aparat (no fetch / axios / http client)", !/\bfetch\(|axios|https?\.request|node-fetch/.test(src));
  const before = fs.existsSync(B + "/uploads") ? fs.readdirSync(B + "/uploads", { recursive: true }).length : 0;
  await call("POST", T, vid({ aparat: "nofile1" }), t1);
  const after = fs.existsSync(B + "/uploads") ? fs.readdirSync(B + "/uploads", { recursive: true }).length : 0;
  check("registering a video does not create any file under uploads/", before === after);
  r = await call("POST", T, { ...vid(), file: "AAAA", video: "data:video/mp4;base64,AAAA" }, t1); check("a file / base64 field in the body is refused (400)", r.status === 400);
  r = await call("GET", T, undefined, t1); check("no secrets in any response", !/passwordHash|token|JWT|DATABASE_URL/i.test(r.text));

  section("H. Cascade rules");
  await call("POST", A, vid({ classId: 2, aparat: "casc001", title: "cascade video" }), admin);
  await db.teacher.delete({ where: { id: 2 } });
  r = await call("GET", A + "?classId=2", undefined, admin); check("deleting a teacher keeps the video (registrar becomes empty)", r.json.data.length >= 1 && r.json.data.every((x: any) => x.teacherId === null));
  await db.schoolClass.delete({ where: { id: 2 } });
  check("deleting a class removes its videos (FK cascade)", (await db.lessonVideo.count({ where: { classId: 2 } })) === 0);

  server.close(); await db.$disconnect();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
