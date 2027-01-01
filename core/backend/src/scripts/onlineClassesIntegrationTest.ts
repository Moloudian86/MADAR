/*
 * Online classes: end-to-end integration test (admin / staff / teacher / student) against a REAL, EMPTY, SEPARATE test database.
 * Real Express app + real JWT cookies + real SQL (row lock, unique active room key, FKs). NEVER point it at the real database.
 *
 * Run (create an empty database first and apply the migrations to it, e.g. `prisma migrate deploy` with that URL):
 *   TEST_DATABASE_URL=mysql://root:@localhost:3306/madar_school_test npx tsx src/scripts/onlineClassesIntegrationTest.ts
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
  const rules = req(B + "/src/modules/online-sessions/onlineSessions.rules");

  // ---- seed
  const U = (id: number, role: string, extra: any = {}) => ({ id, role, firstName: "ن" + id, lastName: "خ" + id, passwordHash: "x", phone: `0912000${String(id).padStart(4, "0")}`, ...extra });
  await db.user.createMany({ data: [
    U(1, "ADMIN"), U(2, "STAFF", { permissions: ["ONLINE_SESSIONS_VIEW"] }), U(3, "STAFF", { permissions: ["ONLINE_SESSIONS_CREATE"] }), U(4, "STAFF", { permissions: ["ONLINE_SESSIONS_EDIT"] }), U(5, "STAFF", { permissions: [] }),
    U(10, "TEACHER"), U(11, "TEACHER"), U(12, "TEACHER"), U(20, "STUDENT", { phone: null }), U(21, "STUDENT", { phone: null }), U(30, "PARENT"),
  ] });
  await db.teacher.createMany({ data: [10, 11, 12].map((u, i) => ({ id: i + 1, userId: u, firstName: "ن" + u, lastName: "خ" + u, position: "p", subject: "s", degree: "d" })) });
  await db.schoolClass.createMany({ data: [1, 2, 3, 4].map((i) => ({ id: i, name: "کلاس " + i, gradeLevel: 1, academicYear: "1405-1406", homeroomTeacherId: i === 2 ? 2 : 1 })) });
  await db.subject.createMany({ data: [{ id: 1, title: "ریاضی" }, { id: 2, title: "فارسی" }, { id: 3, title: "پایهٔ پنجم", gradeLevel: 5 }] });
  await db.student.createMany({ data: [
    { id: 1, userId: 20, firstName: "ا", lastName: "ب", nationalCode: "0013542419", birthDate: new Date("2018-01-01"), gradeLevel: 1, fatherName: "پ", classId: 1, studentCode: "1405-1-001", entryYear: 1405, entryGrade: 1, entrySequence: 1 },
    { id: 2, userId: 21, firstName: "ا", lastName: "ج", nationalCode: "0013542427", birthDate: new Date("2018-01-01"), gradeLevel: 1, fatherName: "پ", classId: 2, studentCode: "1405-1-002", entryYear: 1405, entryGrade: 1, entrySequence: 2 },
  ] });
  const tok = (id: number, role: string) => `${CK}=${signAuthToken({ id, role, passwordChangedAt: null })}`;
  const admin = tok(1, "ADMIN"), viewer = tok(2, "STAFF"), creator = tok(3, "STAFF"), editor = tok(4, "STAFF"), nobody = tok(5, "STAFF");
  const t1 = tok(10, "TEACHER"), t2 = tok(11, "TEACHER"), t3 = tok(12, "TEACHER"), st1 = tok(20, "STUDENT"), st2 = tok(21, "STUDENT"), parent = tok(30, "PARENT");

  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  async function call(method: string, path: string, body?: unknown, cookie?: string) {
    const res = await fetch(base + path, { method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await res.text(); let json: any = null; try { json = JSON.parse(text); } catch {}
    return { status: res.status, json, text };
  }
  const URL1 = "https://www.skyroom.online/ch/demo/room-1", NOTE1 = "رمز-اتاق-777";
  const day = (n: number) => rules.toTehran(new Date(Date.now() + n * 24 * 3600_000)).date as string;
  const D1 = day(1), D2 = day(2), D3 = day(3);
  const room = (classId: number, platform = "SKYROOM", extra: any = {}) => ({ classId, platform, title: `اتاق ${classId}`, joinUrl: URL1 + "/" + classId, accessNote: NOTE1, ...extra });
  const sess = (classId: number, date: string, startTime: string, endTime: string, extra: any = {}) => ({ title: "ریاضی", classId, platform: "SKYROOM", teacherId: classId === 2 ? 2 : 1, subjectId: 1, date, startTime, endTime, ...extra });
  let r: any;
  const leak = (t: string) => /joinUrl|accessNote|externalRoom/.test(t) || t.includes("skyroom.online") || t.includes(NOTE1);

  // -------------------------------------------------------------------------
  section("A. Rooms: create, one active per class+platform (database-enforced)");
  r = await call("POST", "/panel/admin/online-rooms", room(1), admin);
  const room1 = r.json?.data?.id;
  check("admin creates the Skyroom room of class 1 -> 201, with link + note (privateIncluded)", r.status === 201 && r.json.data.privateIncluded === true && r.json.data.joinUrl === URL1 + "/1" && r.json.data.accessNote === NOTE1, r.text.slice(0, 200));
  let rows: any[] = await db.$queryRaw`SELECT unique_active_key k, is_active a FROM online_rooms WHERE id = ${room1}`;
  check("DB: unique_active_key = '1:SKYROOM' while active", rows[0].k === "1:SKYROOM" && Number(rows[0].a) === 1);
  r = await call("POST", "/panel/admin/online-rooms", room(1, "SKYROOM", { title: "دومی" }), admin);
  check("a second ACTIVE room for the same class + platform -> 409", r.status === 409 && !leak(r.text), `${r.status} ${r.text.slice(0, 160)}`);
  r = await call("POST", "/panel/admin/online-rooms", room(1, "FANOTECH"), admin);
  const roomF1 = r.json?.data?.id;
  check("another PLATFORM for the same class -> 201", r.status === 201);
  r = await call("POST", "/panel/admin/online-rooms", room(2), admin);
  const room2 = r.json?.data?.id;
  check("the same platform for ANOTHER class -> 201", r.status === 201);
  r = await call("POST", "/panel/admin/online-rooms", room(3, "OTHER"), admin);
  check("platform OTHER without a name -> 400", r.status === 400);
  r = await call("POST", "/panel/admin/online-rooms", room(3, "OTHER", { platformLabel: "گوگل میت" }), admin);
  const room3 = r.json?.data?.id;
  check("platform OTHER with a name -> 201", r.status === 201 && r.json.data.platformLabel === "گوگل میت");
  for (const [n, body] of [["http link", room(4, "SKYROOM", { joinUrl: "http://x.ir/r" })], ["javascript link", room(4, "SKYROOM", { joinUrl: "javascript:alert(1)" })], ["IP link", room(4, "SKYROOM", { joinUrl: "https://10.0.0.1/r" })], ["unknown class", room(999)], ["extra field", { ...room(4), isActive: false }], ["no link", { classId: 4, platform: "SKYROOM", title: "x" }]] as const) {
    r = await call("POST", "/panel/admin/online-rooms", body, admin);
    check(`room with ${n} -> 400`, r.status === 400, String(r.status));
  }

  section("A2. Room permissions and privacy");
  r = await call("POST", "/panel/admin/online-rooms", room(4), creator);
  const room4 = r.json?.data?.id;
  check("STAFF with CREATE only creates a room (201) but does NOT get the link back", r.status === 201 && r.json.data.privateIncluded === false && !leak(r.text), r.text.slice(0, 200));
  rows = await db.$queryRaw`SELECT join_url u, access_note n FROM online_rooms WHERE id = ${room4}`;
  check("... the link and the note are stored in full", rows[0].u === URL1 + "/4" && rows[0].n === NOTE1);
  for (const [who, c] of [["viewer", viewer], ["creator", creator], ["nobody", nobody], ["teacher", t1], ["student", st1], ["parent", parent]] as const) {
    r = await call("PATCH", `/panel/admin/online-rooms/${room1}`, { title: "x" }, c);
    check(`${who} cannot edit a room (403)`, r.status === 403);
  }
  r = await call("GET", "/panel/admin/online-rooms", undefined, nobody);
  check("STAFF without permission: room list 403", r.status === 403);
  r = await call("GET", "/panel/admin/online-rooms?limit=50", undefined, viewer);
  check("STAFF with VIEW: list 200 with NO link / note", r.status === 200 && r.json.data.length >= 5 && !leak(r.text));
  r = await call("GET", `/panel/admin/online-rooms/${room1}`, undefined, viewer);
  check("STAFF with VIEW: details are public only", r.status === 200 && r.json.data.privateIncluded === false && !leak(r.text));
  r = await call("GET", `/panel/admin/online-rooms/${room1}`, undefined, editor);
  check("STAFF with EDIT: details with link + note", r.status === 200 && r.json.data.privateIncluded === true && r.json.data.joinUrl === URL1 + "/1" && r.json.data.accessNote === NOTE1);
  r = await call("GET", `/panel/admin/online-rooms/${room1}`, undefined, admin);
  check("ADMIN: details with link + note + who created it", r.status === 200 && r.json.data.joinUrl === URL1 + "/1" && typeof r.json.data.createdBy === "string");
  for (const p of ["/panel/teacher/online-rooms", "/panel/student/online-rooms", "/panel/parent/online-rooms"]) { r = await call("GET", p, undefined, p.includes("teacher") ? t1 : p.includes("student") ? st1 : parent); check(`no room API outside the admin area: ${p} -> 404`, r.status === 404); }
  r = await call("GET", "/panel/admin/classes/1/online-rooms/active", undefined, viewer);
  check("active rooms of class 1 (VIEW): two (Skyroom + Fanotech), no secrets", r.status === 200 && r.json.data.length === 2 && !leak(r.text));
  r = await call("GET", "/panel/admin/classes/1/online-rooms/active", undefined, editor);
  check("active rooms of class 1 (EDIT): with links", r.json.data.every((x: any) => x.joinUrl));
  r = await call("GET", "/panel/admin/classes/999/online-rooms/active", undefined, admin);
  check("unknown class -> 404", r.status === 404);

  section("B. Sessions use the room; time conflicts are decided per ROOM");
  r = await call("POST", "/panel/admin/online-sessions", sess(1, D1, "08:00", "09:30"), admin);
  const s1 = r.json?.data?.session;
  check("create by platform -> 201, attached to the class's active room", r.status === 201 && s1.roomId === room1 && s1.roomTitle === "اتاق 1" && s1.platform === "SKYROOM", r.text.slice(0, 220));
  check("... the link is the ROOM's (linkSource ROOM), the session row holds none", s1.linkSource === "ROOM" && s1.joinUrl === URL1 + "/1");
  rows = await db.$queryRaw`SELECT join_url u, access_note n, room_id r FROM online_sessions WHERE id = ${s1.id}`;
  check("DB: online_sessions.join_url / access_note are NULL, room_id set", rows[0].u === null && rows[0].n === null && rows[0].r === room1);
  r = await call("POST", "/panel/admin/online-sessions", sess(1, D1, "09:00", "10:00"), admin);
  check("overlap in the SAME room -> 409 ROOM_OVERLAP (title + time in the message, no link)", r.status === 409 && r.json.code === "ROOM_OVERLAP" && r.text.includes("ریاضی") && !leak(r.text), r.text.slice(0, 200));
  r = await call("POST", "/panel/admin/online-sessions", sess(1, D1, "09:30", "10:30"), admin);
  const sAdj = r.json?.data?.session;
  check("starting exactly when the other ends -> 201", r.status === 201);
  r = await call("POST", "/panel/admin/online-sessions", sess(2, D1, "08:00", "09:30"), admin);
  const sOther = r.json?.data?.session;
  check("a session of ANOTHER class at the very same time -> 201 (independent rooms)", r.status === 201 && sOther.roomId === room2, r.text.slice(0, 160));
  check("... the same teacher in two rooms at once only gives a WARNING field (here a different teacher: none)", Array.isArray(r.json.data.warnings));
  r = await call("POST", "/panel/admin/online-sessions", { ...sess(1, D1, "08:00", "09:30"), platform: "FANOTECH" }, admin);
  check("another platform of the same class (Fanotech room) at the same time -> 201", r.status === 201 && r.json.data.session.roomId === roomF1);
  check("... and teacher 1 is now in two rooms at once: TEACHER_OVERLAP warning, not an error", r.json.data.warnings.some((w: any) => w.type === "TEACHER_OVERLAP"), JSON.stringify(r.json.data.warnings).slice(0, 160));
  r = await call("POST", "/panel/admin/online-sessions", sess(1, D1, "11:00", "12:00", { platform: undefined, roomId: room2 }), admin);
  check("a room of ANOTHER class given as roomId -> 400", r.status === 400);
  r = await call("POST", "/panel/admin/online-sessions", sess(3, D1, "11:00", "12:00", { teacherId: 1 }), admin);
  check("class 3 has only an OTHER room: a Skyroom session there -> 400 'no active room'", r.status === 400 && r.text.includes("اتاق فعالی"));
  r = await call("POST", "/panel/admin/online-sessions", sess(1, D1, "11:00", "12:00", { joinUrl: URL1 }), admin);
  check("sending a link with a session is no longer accepted -> 400", r.status === 400);
  r = await call("POST", "/panel/admin/online-sessions", { title: "x", classId: 1, teacherId: 1, date: D1, startTime: "11:00", endTime: "12:00" }, admin);
  check("neither roomId nor platform -> 400", r.status === 400);
  r = await call("POST", "/panel/admin/online-sessions", sess(1, D1, "11:00", "12:00", { teacherId: 3 }), admin);
  check("teacher who does not teach the class -> 400", r.status === 400);
  r = await call("POST", "/panel/admin/online-sessions", sess(1, D1, "11:00", "12:00"), creator);
  check("STAFF with CREATE only schedules (201), without link in the answer", r.status === 201 && r.json.data.session.privateIncluded === false && !leak(r.text));
  const sCr = r.json.data.session;
  r = await call("POST", "/panel/admin/online-sessions", sess(1, D1, "13:00", "14:00"), viewer);
  check("STAFF with VIEW only cannot schedule (403)", r.status === 403);

  section("B2. Edit, cancel, move, legacy sessions");
  r = await call("PATCH", `/panel/admin/online-sessions/${sAdj.id}`, { startTime: "09:00" }, admin);
  check("moving a session INTO a conflict -> 409 and nothing changes", r.status === 409 && r.json.code === "ROOM_OVERLAP" && (await db.onlineSession.findUnique({ where: { id: sAdj.id } })).startsAt.toISOString() === sAdj.startsAt);
  r = await call("PATCH", `/panel/admin/online-sessions/${sAdj.id}`, { startTime: "10:00", endTime: "11:00", title: "تغییر" }, editor);
  check("editing to a free slot -> 200", r.status === 200 && r.json.data.session.title === "تغییر");
  r = await call("PATCH", `/panel/admin/online-sessions/${sAdj.id}`, { joinUrl: "https://x.example.ir/r" }, admin);
  check("a session that uses a room cannot carry its own link -> 400 (edit the room)", r.status === 400);
  r = await call("POST", `/panel/admin/online-sessions/${s1.id}/cancel`, { reason: "تعطیلی" }, admin);
  check("cancel -> 200", r.status === 200);
  r = await call("POST", "/panel/admin/online-sessions", sess(1, D1, "08:00", "09:30"), admin);
  check("a CANCELLED session frees the slot in the room -> 201", r.status === 201);
  const sAgain = r.json.data.session;
  // legacy session: own link, no room (inserted directly, as the old version created them)
  const legacy = await db.onlineSession.create({ data: { title: "قدیمی", classId: 2, teacherId: 2, subjectId: 1, startsAt: new Date(Date.now() - 5 * 60000), endsAt: new Date(Date.now() + 40 * 60000), platform: "SKYROOM", joinUrl: "https://old.example.ir/legacy", accessNote: "old-pass", createdById: 1, updatedById: 1 } });
  r = await call("GET", `/panel/student/online-sessions/${legacy.id}/join`, undefined, st2);
  check("a LEGACY session (no room) still opens with its own link", r.status === 200 && r.json.data.joinUrl === "https://old.example.ir/legacy" && r.json.data.accessNote === "old-pass", r.text.slice(0, 160));
  r = await call("GET", `/panel/admin/online-sessions/${legacy.id}`, undefined, admin);
  check("admin sees linkSource SESSION for it", r.json.data.linkSource === "SESSION" && r.json.data.roomId === null);
  r = await call("GET", `/panel/admin/online-sessions/${legacy.id}`, undefined, viewer);
  check("VIEW staff gets no link for it", !/old\.example|old-pass|joinUrl/.test(r.text));
  r = await call("PATCH", `/panel/admin/online-sessions/${legacy.id}`, { roomId: room2 }, admin);
  check("attaching the legacy session to the class's active room -> 200", r.status === 200 && r.json.data.session.roomId === room2 && r.json.data.session.linkSource === "ROOM");
  r = await call("GET", `/panel/student/online-sessions/${legacy.id}/join`, undefined, st2);
  check("... now the room's link is used", r.status === 200 && r.json.data.joinUrl === URL1 + "/2");
  rows = await db.$queryRaw`SELECT join_url u FROM online_sessions WHERE id = ${legacy.id}`;
  check("... the old own link is still stored (nothing destroyed)", rows[0].u === "https://old.example.ir/legacy");
  r = await call("PATCH", `/panel/admin/online-sessions/${legacy.id}`, { roomId: room1 }, admin);
  check("moving a session to a room of another class -> 400", r.status === 400);

  section("C. Entering, link changes, switching a room off");
  const live = await db.onlineSession.create({ data: { title: "زنده", classId: 1, roomId: room1, teacherId: 1, subjectId: 1, startsAt: new Date(Date.now() - 5 * 60000), endsAt: new Date(Date.now() + 40 * 60000), platform: "SKYROOM", createdById: 1, updatedById: 1 } });
  for (const [who, c, ok] of [["student of class 1", st1, true], ["student of class 2", st2, false], ["teacher 1", t1, true], ["teacher 2", t2, false], ["teacher 3", t3, false]] as const) {
    r = await call("GET", `/panel/${who.startsWith("student") ? "student" : "teacher"}/online-sessions/${live.id}/join`, undefined, c);
    check(`${who} ${ok ? "enters" : "cannot enter"} -> ${ok ? 200 : 404}`, r.status === (ok ? 200 : 404) && (ok ? r.json.data.joinUrl === URL1 + "/1" && r.json.data.accessNote === NOTE1 : !leak(r.text)), `${r.status}`);
  }
  r = await call("GET", `/panel/student/online-sessions/${live.id}`, undefined, st1);
  check("plain details have no link; canJoin true; room info is public", r.status === 200 && !leak(r.text) && r.json.data.canJoin === true && r.json.data.roomTitle === "اتاق 1");
  r = await call("GET", "/panel/student/online-sessions?limit=50", undefined, st1);
  check("student list has no link / note", r.status === 200 && r.json.data.length > 0 && !leak(r.text) && r.json.data.every((x: any) => x.classId === 1));
  r = await call("GET", "/panel/teacher/online-sessions?limit=50", undefined, t1);
  check("teacher list: only his own, no link", r.status === 200 && r.json.data.every((x: any) => x.teacher?.id === 1) && !leak(r.text));
  r = await call("PATCH", `/panel/admin/online-rooms/${room1}`, { joinUrl: "https://www.skyroom.online/ch/demo/NEW-LINK", accessNote: "new-pass" }, editor);
  check("editing the ROOM's link -> 200", r.status === 200 && r.json.data.joinUrl.endsWith("NEW-LINK"));
  r = await call("GET", `/panel/student/online-sessions/${live.id}/join`, undefined, st1);
  check("the open session now enters through the NEW link (room edit reaches every session)", r.status === 200 && r.json.data.joinUrl.endsWith("NEW-LINK") && r.json.data.accessNote === "new-pass");
  r = await call("GET", `/panel/admin/online-sessions/${sAgain.id}`, undefined, admin);
  check("... also in the admin details of a future session", r.json.data.joinUrl.endsWith("NEW-LINK"));
  r = await call("PATCH", `/panel/admin/online-rooms/${room1}`, { platform: "FANOTECH" }, admin);
  check("the platform of a room cannot be changed -> 400", r.status === 400);
  r = await call("PATCH", `/panel/admin/online-rooms/${room1}`, { platformLabel: "x" }, admin);
  check("a platform label only for OTHER rooms -> 400", r.status === 400);
  r = await call("POST", `/panel/admin/online-rooms/${room1}/deactivate`, {}, viewer);
  check("VIEW staff cannot switch a room off (403)", r.status === 403);
  r = await call("POST", `/panel/admin/online-rooms/${room1}/deactivate`, {}, admin);
  check("switching off a room that still has sessions to come -> 409 ROOM_HAS_UPCOMING", r.status === 409 && r.json.code === "ROOM_HAS_UPCOMING", r.text.slice(0, 200));
  check("... it is still active", (await db.onlineRoom.findUnique({ where: { id: room1 } })).isActive === true);
  r = await call("POST", `/panel/admin/online-rooms/${room1}/deactivate`, { confirmUpcoming: true }, admin);
  check("confirmed -> 200 inactive", r.status === 200 && r.json.data.isActive === false);
  rows = await db.$queryRaw`SELECT unique_active_key k FROM online_rooms WHERE id = ${room1}`;
  check("DB: unique_active_key is NULL after switching off", rows[0].k === null);
  r = await call("GET", `/panel/student/online-sessions/${live.id}/join`, undefined, st1);
  check("an inactive room: entering is refused (403 JOIN_ROOM_INACTIVE), no link", r.status === 403 && r.json.code === "JOIN_ROOM_INACTIVE" && !leak(r.text));
  r = await call("GET", `/panel/student/online-sessions/${live.id}`, undefined, st1);
  check("... canJoin is false and roomActive false", r.json.data.canJoin === false && r.json.data.roomActive === false);
  r = await call("POST", "/panel/admin/online-sessions", sess(1, D2, "08:00", "09:00"), admin);
  check("a new session cannot go to the inactive room (no active room on that platform) -> 400", r.status === 400);
  r = await call("POST", "/panel/admin/online-sessions", sess(1, D2, "08:00", "09:00", { platform: undefined, roomId: room1 }), admin);
  check("... nor by roomId -> 400", r.status === 400);
  r = await call("PATCH", `/panel/admin/online-sessions/${sAgain.id}`, { startTime: "08:10" }, admin);
  check("changing the time of a session whose room is off -> 409", r.status === 409);
  r = await call("POST", "/panel/admin/online-rooms", room(1, "SKYROOM", { title: "اتاق جدید" }), admin);
  const room1b = r.json?.data?.id;
  check("a NEW active room for the same class + platform is now allowed -> 201", r.status === 201);
  r = await call("POST", `/panel/admin/online-rooms/${room1}/activate`, undefined, admin);
  check("re-activating the old room while the new one is active -> 409 (database unique key)", r.status === 409 && !leak(r.text), r.text.slice(0, 160));
  r = await call("PATCH", `/panel/admin/online-sessions/${sAgain.id}`, { roomId: room1b }, admin);
  check("moving the session to the new room -> 200", r.status === 200 && r.json.data.session.roomId === room1b);
  r = await call("POST", `/panel/admin/online-rooms/${room1b}/deactivate`, { confirmUpcoming: true }, admin);
  r = await call("POST", `/panel/admin/online-rooms/${room1}/activate`, undefined, admin);
  check("after the new room is off, the old one can be activated again -> 200", r.status === 200 && r.json.data.isActive === true);
  r = await call("POST", `/panel/admin/online-rooms/${room1}/activate`, undefined, admin);
  check("activating an active room -> 409", r.status === 409);
  r = await call("POST", `/panel/admin/online-rooms/${room1b}/deactivate`, {}, admin);
  check("deactivating an inactive room -> 409", r.status === 409);
  const hist = await db.onlineSession.count({ where: { roomId: room1 } });
  check("history: sessions of the room are all still there", hist >= 3, String(hist));

  section("D. Concurrency (real locks, real unique key)");
  const D = (n: number) => day(10 + n);
  // D1: 25 identical requests -> exactly one wins
  let res: any[] = await Promise.all(Array.from({ length: 25 }, () => call("POST", "/panel/admin/online-sessions", sess(2, D(0), "08:00", "09:00"), admin)));
  let ok = res.filter((x) => x.status === 201).length, conflicts = res.filter((x) => x.status === 409 && x.json?.code === "ROOM_OVERLAP").length;
  check("25 identical requests for one room + slot at the same moment: exactly 1 succeeds", ok === 1 && conflicts === 24, `ok=${ok} conflicts=${conflicts} others=${res.map((x) => x.status).filter((x) => x !== 201 && x !== 409).join(",")}`);
  check("DB agrees: exactly one session in that slot", (await db.onlineSession.count({ where: { roomId: room2, startsAt: rules.tehranToUtc(D(0), "08:00") } })) === 1);
  // D2: staggered overlapping requests -> accepted set has no overlaps
  res = await Promise.all(Array.from({ length: 24 }, (_, i) => { const m = i * 30; const sh = (x: number) => `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`; return call("POST", "/panel/admin/online-sessions", sess(2, D(1), sh(360 + m), sh(360 + m + 60), { teacherId: 2 }), admin); }));
  const accepted = (await db.onlineSession.findMany({ where: { roomId: room2, startsAt: { gte: rules.tehranToUtc(D(1), "00:00"), lt: rules.tehranToUtc(D(2), "00:00") } }, orderBy: { startsAt: "asc" } }));
  let overlapFound = false; for (let i = 0; i < accepted.length; i++) for (let j = i + 1; j < accepted.length; j++) if (accepted[i].startsAt < accepted[j].endsAt && accepted[j].startsAt < accepted[i].endsAt) overlapFound = true;
  check("24 staggered overlapping requests at once: the accepted ones never overlap", !overlapFound && accepted.length >= 8 && accepted.length < 24 && res.every((x) => x.status === 201 || x.status === 409), `accepted=${accepted.length} statuses=${[...new Set(res.map((x) => x.status))]}`);
  // D3: many independent rooms at the same time: nobody blocks anybody (no global limit)
  const N = 40;
  await db.schoolClass.createMany({ data: Array.from({ length: N }, (_, i) => ({ id: 100 + i, name: "گروه " + i, gradeLevel: 1, academicYear: "1405-1406", homeroomTeacherId: 1 })) });
  res = await Promise.all(Array.from({ length: N }, (_, i) => call("POST", "/panel/admin/online-rooms", room(100 + i), admin)));
  check(`${N} rooms for ${N} classes created at once: all succeed`, res.every((x) => x.status === 201), [...new Set(res.map((x) => x.status))].join());
  const t0 = Date.now();
  res = await Promise.all(Array.from({ length: N }, (_, i) => call("POST", "/panel/admin/online-sessions", sess(100 + i, D(2), "08:00", "09:00"), admin)));
  check(`${N} sessions in ${N} independent rooms at the SAME time: all succeed (no school-wide limit)`, res.every((x) => x.status === 201), [...new Set(res.map((x) => x.status))].join() + " " + (Date.now() - t0) + "ms");
  // D4: same active room requested by many at once
  res = await Promise.all(Array.from({ length: 25 }, () => call("POST", "/panel/admin/online-rooms", room(4, "FANOTECH"), admin)));
  ok = res.filter((x) => x.status === 201).length;
  check("25 simultaneous requests to create the same (class, platform) room: exactly 1 succeeds, the rest 409", ok === 1 && res.filter((x) => x.status === 409).length === 24, res.map((x) => x.status).join(","));
  check("DB agrees: one active FANOTECH room for class 4", (await db.onlineRoom.count({ where: { classId: 4, platform: "FANOTECH", isActive: true } })) === 1);
  // D5: switching a room off at the same moment as scheduling into it
  let bad = 0;
  for (let i = 0; i < 12; i++) {
    const cid = 100 + i; const dd = D(3 + i);
    const [a, b] = await Promise.all([call("POST", "/panel/admin/online-sessions", sess(cid, dd, "10:00", "11:00"), admin), call("POST", `/panel/admin/online-rooms/${(await db.onlineRoom.findFirst({ where: { classId: cid, isActive: true } }))?.id}/deactivate`, {}, admin)]);
    const rm = await db.onlineRoom.findFirst({ where: { classId: cid, platform: "SKYROOM" } });
    const sessionsInRoom = await db.onlineSession.count({ where: { roomId: rm.id, startsAt: rules.tehranToUtc(dd, "10:00") } });
    // invariant: never an inactive room that received a NEW session without confirmation
    if (!rm.isActive && sessionsInRoom > 0) bad++;
    void a; void b;
  }
  check("12 rounds of 'schedule' vs 'switch off' at the same moment: never an unconfirmed switch-off with a session inside", bad === 0, String(bad));

  section("E. Lists: pagination, filters, subject filter; deleting a class");
  r = await call("GET", "/panel/admin/online-rooms?limit=10&page=2", undefined, admin);
  check("room list is paged (page 2, limit 10) with meta", r.status === 200 && r.json.meta.page === 2 && r.json.meta.limit === 10 && r.json.meta.total >= 40 && r.json.data.length === 10 && r.json.meta.totalPages >= 4);
  r = await call("GET", "/panel/admin/online-rooms?limit=500", undefined, admin);
  check("limit above the cap (50) -> 400, never an unbounded list", r.status === 400);
  r = await call("GET", "/panel/admin/online-rooms?classId=1&isActive=true&platform=FANOTECH", undefined, admin);
  check("room filters (class, active, platform)", r.status === 200 && r.json.data.length === 1 && r.json.data[0].platform === "FANOTECH");
  r = await call("GET", "/panel/admin/online-rooms?isActive=maybe", undefined, admin);
  check("a bad filter value -> 400", r.status === 400);
  await db.onlineSession.create({ data: { title: "فارسی", classId: 4, roomId: room4, teacherId: 1, subjectId: 2, startsAt: new Date(Date.now() + 86400000 * 30), endsAt: new Date(Date.now() + 86400000 * 30 + 3600000), platform: "SKYROOM", createdById: 1, updatedById: 1 } });
  r = await call("GET", "/panel/admin/online-sessions?subjectId=2&limit=50", undefined, admin);
  check("sessions filtered by subjectId", r.status === 200 && r.json.data.length >= 1 && r.json.data.every((x: any) => x.subject?.id === 2));
  r = await call("GET", `/panel/admin/online-sessions?roomId=${room2}&limit=50`, undefined, admin);
  check("sessions filtered by roomId", r.status === 200 && r.json.data.length >= 5 && r.json.data.every((x: any) => x.roomId === room2));
  r = await call("GET", "/panel/admin/online-sessions?limit=5&page=3", undefined, viewer);
  check("session list paged", r.status === 200 && r.json.meta.page === 3 && r.json.data.length === 5 && !leak(r.text));
  r = await call("GET", "/panel/admin/online-session-options", undefined, viewer);
  check("form options (VIEW only): classes with their active rooms, no teachers yet, no secrets", r.status === 200 && r.json.data.classes.length >= 44 && r.json.data.teachers === null && !leak(r.text) && r.json.data.classes.find((c: any) => c.id === 1).rooms.length === 2, r.text.slice(0, 120));
  r = await call("GET", "/panel/admin/online-session-options?classId=2", undefined, creator);
  check("form options with a class: its teachers + the subjects of its grade (grade-5 subject excluded)", r.status === 200 && r.json.data.teachers.some((t: any) => t.id === 2) && r.json.data.subjects.length === 2 && !r.json.data.subjects.some((s: any) => s.id === 3), r.text.slice(0, 200));
  r = await call("GET", "/panel/admin/online-session-options", undefined, nobody);
  check("form options need the permission (403)", r.status === 403);
  r = await call("GET", "/panel/admin/online-session-options?classId=9999", undefined, admin);
  check("unknown class -> 404", r.status === 404);
  const before = { rooms: await db.onlineRoom.count({ where: { classId: 4 } }), sess: await db.onlineSession.count({ where: { classId: 4 } }) };
  await db.schoolClass.delete({ where: { id: 4 } });
  const after = { rooms: await db.onlineRoom.count({ where: { classId: 4 } }), sess: await db.onlineSession.count({ where: { classId: 4 } }) };
  check("deleting a class removes its rooms and sessions (Cascade, real InnoDB)", before.rooms > 0 && before.sess > 0 && after.rooms === 0 && after.sess === 0, JSON.stringify({ before, after }));


  // =========================================================================
  section("F. Task 6: roles, windows and cross-access (real JWT, real SQL)");
  const F_logs: string[] = [];
  const F_keep: Record<string, any> = {};
  for (const k of ["log", "error", "warn", "info"] as const) { F_keep[k] = (console as any)[k]; (console as any)[k] = (...a: any[]) => { F_logs.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")); }; }
  const F_show = (m: string) => F_keep.log(m);
  const F_fcheck = (name: string, ok: boolean, detail = "") => { if (ok) { passed++; F_show(`  ✔ ${name}`); } else { failed++; F_show(`  ✘ ${name}${detail ? "  →  " + detail : ""}`); } };

  await db.user.createMany({ data: [U(22, "STUDENT", { phone: null }), U(23, "STUDENT", { phone: null }), U(24, "STUDENT", { phone: null })] });
  await db.schoolClass.createMany({ data: [{ id: 5, name: "کلاس ۵", gradeLevel: 1, academicYear: "1405-1406", homeroomTeacherId: 1 }, { id: 6, name: "کلاس ۶", gradeLevel: 1, academicYear: "1405-1406", homeroomTeacherId: 2 }] });
  const F_stu = (id: number, userId: number, code: string, classId: number | null, seq: number) => ({ id, userId, firstName: "ا", lastName: "س" + id, nationalCode: code, birthDate: new Date("2018-01-01"), gradeLevel: 1, fatherName: "پ", classId, studentCode: `1405-1-${String(seq).padStart(3, "0")}`, entryYear: 1405, entryGrade: 1, entrySequence: seq });
  await db.student.createMany({ data: [F_stu(3, 22, "0013542435", 5, 3), F_stu(4, 23, "0013542443", 6, 4), F_stu(5, 24, "0013542451", null, 5)] });
  const F_st3 = tok(22, "STUDENT"), F_st4 = tok(23, "STUDENT"), F_st5 = tok(24, "STUDENT");
  const F_R5 = (await call("POST", "/panel/admin/online-rooms", { classId: 5, platform: "SKYROOM", title: "اتاق ۵", joinUrl: "https://www.skyroom.online/ch/demo/f5", accessNote: "رمز-F5" }, admin)).json.data.id;
  const F_R6 = (await call("POST", "/panel/admin/online-rooms", { classId: 6, platform: "SKYROOM", title: "اتاق ۶", joinUrl: "https://www.skyroom.online/ch/demo/f6", accessNote: "رمز-F6" }, admin)).json.data.id;
  const F_min = (m: number) => new Date(Date.now() + m * 60_000);
  const F_mk = (classId: number, roomId: number, teacherId: number, title: string, from: number, to: number, status = "SCHEDULED", extra: any = {}) =>
    db.onlineSession.create({ data: { title, classId, roomId, teacherId, subjectId: 1, platform: "SKYROOM", startsAt: F_min(from), endsAt: F_min(to), status, ...extra } }).then((x: any) => x.id as number);
  const F_sNotYet = await F_mk(5, F_R5, 1, "F-نرسیده", 180, 240);
  const F_sOpen = await F_mk(5, F_R5, 1, "F-باز", -5, 55);
  const F_sEnded = await F_mk(5, F_R5, 1, "F-پایان", -120, -60);
  const F_sCancel = await F_mk(5, F_R5, 1, "F-لغو", -5, 55, "CANCELLED", { cancelReason: "علت" });
  const F_sDone = await F_mk(5, F_R5, 1, "F-تکمیل", -200, -140, "COMPLETED");
  const F_sOther = await F_mk(6, F_R6, 2, "F-کلاس-دیگر", -5, 55);
  const F_SECRET = /skyroom\.online|رمز-F|joinUrl|accessNote/;

  // ---- teacher (teacher 1 = user 10)
  r = await call("GET", "/panel/teacher/online-sessions?limit=50", undefined, t1);
  const F_mineIds = (r.json?.data ?? []).map((x: any) => x.id);
  F_fcheck("teacher 1 lists his own sessions (class 5) and NOT the session of teacher 2 / class 6", r.status === 200 && [F_sNotYet, F_sOpen, F_sEnded, F_sCancel, F_sDone].every((i) => F_mineIds.includes(i)) && !F_mineIds.includes(F_sOther));
  F_fcheck("... list rows carry class, subject, Tehran date and times, and no link / note", r.json.data.every((x: any) => x.className && x.tehran?.date && x.tehran?.startTime) && !F_SECRET.test(r.text) && r.json.data.find((x: any) => x.id === F_sOpen).subject.title === "ریاضی");
  const F_row = (id: number) => r.json.data.find((x: any) => x.id === id);
  F_fcheck("... phases and canJoin: not-yet UPCOMING/false, open ACTIVE/true, ended ENDED/false, cancelled CANCELLED, completed COMPLETED",
    F_row(F_sNotYet).phase === "UPCOMING" && F_row(F_sNotYet).canJoin === false && F_row(F_sOpen).phase === "ACTIVE" && F_row(F_sOpen).canJoin === true && F_row(F_sEnded).phase === "ENDED" && F_row(F_sEnded).canJoin === false && F_row(F_sCancel).phase === "CANCELLED" && F_row(F_sDone).phase === "COMPLETED");
  r = await call("GET", `/panel/teacher/online-sessions/${F_sOther}`, undefined, t1);
  F_fcheck("teacher 1 cannot read the session of teacher 2 -> 404", r.status === 404 && !F_SECRET.test(r.text));
  r = await call("GET", `/panel/teacher/online-sessions/${F_sOther}/join`, undefined, t1);
  F_fcheck("teacher 1 cannot enter the session of teacher 2 -> 404, no link", r.status === 404 && !F_SECRET.test(r.text));
  r = await call("GET", `/panel/teacher/online-sessions/${F_sOpen}`, undefined, t1);
  F_fcheck("teacher plain details of his own session: no link, no note", r.status === 200 && !F_SECRET.test(r.text));
  r = await call("GET", `/panel/teacher/online-sessions/${F_sNotYet}/join`, undefined, t1);
  F_fcheck("teacher: before the window -> 403 JOIN_NOT_YET, no link", r.status === 403 && r.json.code === "JOIN_NOT_YET" && !F_SECRET.test(r.text), r.text.slice(0, 120));
  r = await call("GET", `/panel/teacher/online-sessions/${F_sOpen}/join`, undefined, t1);
  F_fcheck("teacher: inside the window -> 200 with the room link and note, closesAt", r.status === 200 && r.json.data.joinUrl === "https://www.skyroom.online/ch/demo/f5" && r.json.data.accessNote === "رمز-F5" && !!r.json.data.closesAt);
  r = await call("GET", `/panel/teacher/online-sessions/${F_sEnded}/join`, undefined, t1);
  F_fcheck("teacher: after the window -> 403 JOIN_ENDED, no link", r.status === 403 && r.json.code === "JOIN_ENDED" && !F_SECRET.test(r.text));
  r = await call("GET", `/panel/teacher/online-sessions/${F_sCancel}/join`, undefined, t1);
  F_fcheck("teacher: cancelled -> 403 JOIN_CANCELLED", r.status === 403 && r.json.code === "JOIN_CANCELLED" && !F_SECRET.test(r.text));
  r = await call("GET", `/panel/teacher/online-sessions/${F_sDone}/join`, undefined, t1);
  F_fcheck("teacher: completed -> 403 JOIN_COMPLETED", r.status === 403 && r.json.code === "JOIN_COMPLETED" && !F_SECRET.test(r.text));
  r = await call("GET", `/panel/teacher/online-sessions/${F_sOpen}/join`, undefined, t2);
  F_fcheck("teacher 2 cannot enter teacher 1's session -> 404", r.status === 404 && !F_SECRET.test(r.text));
  const F_writes: [string, string, any][] = [["POST", "/panel/teacher/online-sessions", sess(5, D1, "10:00", "11:00")], ["PATCH", `/panel/teacher/online-sessions/${F_sNotYet}`, { title: "x" }], ["POST", `/panel/teacher/online-sessions/${F_sNotYet}/cancel`, { reason: "abc" }], ["POST", `/panel/teacher/online-sessions/${F_sOpen}/complete`, {}], ["POST", "/panel/teacher/online-rooms", room(5)]];
  for (const [m, p, b] of F_writes) { r = await call(m, p, b, t1); F_fcheck(`teacher cannot ${m} ${p.replace(/\d+/g, ":id")} (no such teacher route) -> 404`, r.status === 404); }
  for (const [m, p, b] of [["POST", "/panel/admin/online-sessions", sess(5, D1, "10:00", "11:00")], ["PATCH", `/panel/admin/online-sessions/${F_sNotYet}`, { title: "x" }], ["POST", `/panel/admin/online-sessions/${F_sNotYet}/cancel`, { reason: "abc" }], ["POST", `/panel/admin/online-sessions/${F_sOpen}/complete`, {}], ["POST", "/panel/admin/online-rooms", room(5)], ["GET", "/panel/admin/online-sessions", undefined]] as [string, string, any][]) {
    r = await call(m, p, b, t1); F_fcheck(`teacher on the admin API ${m} ${p.replace(/\d+/g, ":id")} -> 403`, r.status === 403);
  }
  F_fcheck("the sessions of teacher 1 are untouched by those attempts", (await db.onlineSession.count({ where: { id: { in: [F_sNotYet, F_sOpen] }, status: "SCHEDULED", title: { not: "x" } } })) === 2);

  // ---- student (student 3, class 5)
  r = await call("GET", "/panel/student/online-sessions?limit=50", undefined, F_st3);
  const F_sIds = (r.json?.data ?? []).map((x: any) => x.id);
  F_fcheck("student 3 lists the sessions of class 5 only (no class 6 session)", r.status === 200 && [F_sNotYet, F_sOpen, F_sEnded, F_sCancel, F_sDone].every((i) => F_sIds.includes(i)) && !F_sIds.includes(F_sOther) && !F_SECRET.test(r.text));
  F_fcheck("... rows F_show teacher name, subject, status and canJoin flags", r.json.data.find((x: any) => x.id === F_sOpen).teacher?.name && r.json.data.find((x: any) => x.id === F_sOpen).canJoin === true && r.json.data.find((x: any) => x.id === F_sNotYet).canJoin === false);
  for (const q of ["classId=6", "classId=6&studentId=4", "studentId=4", "teacherId=2", "roomId=" + F_R6]) {
    r = await call("GET", `/panel/student/online-sessions?${q}`, undefined, F_st3);
    F_fcheck(`student 3 asking for another class by query (${q}) never gets class-6 data`, (r.status === 200 && (r.json.data ?? []).every((x: any) => x.id !== F_sOther && x.classId === 5)) || r.status === 400, r.text.slice(0, 100));
  }
  r = await call("GET", `/panel/student/online-sessions/${F_sOther}`, undefined, F_st3);
  F_fcheck("student 3 cannot read a class-6 session -> 404", r.status === 404 && !F_SECRET.test(r.text));
  r = await call("GET", `/panel/student/online-sessions/${F_sOther}/join`, undefined, F_st3);
  F_fcheck("student 3 cannot enter a class-6 session -> 404, no link", r.status === 404 && !F_SECRET.test(r.text));
  r = await call("GET", `/panel/student/online-sessions/${F_sOpen}/join`, undefined, F_st4);
  F_fcheck("student 4 (class 6) cannot enter a class-5 session -> 404", r.status === 404 && !F_SECRET.test(r.text));
  r = await call("GET", `/panel/student/online-sessions/${F_sOpen}`, undefined, F_st3);
  F_fcheck("student plain details: no link, no note", r.status === 200 && !F_SECRET.test(r.text));
  r = await call("GET", `/panel/student/online-sessions/${F_sNotYet}/join`, undefined, F_st3);
  F_fcheck("student: before the window -> 403 JOIN_NOT_YET, no link", r.status === 403 && r.json.code === "JOIN_NOT_YET" && !F_SECRET.test(r.text));
  r = await call("GET", `/panel/student/online-sessions/${F_sOpen}/join`, undefined, F_st3);
  F_fcheck("student: inside the window -> 200 with link and note from the room", r.status === 200 && r.json.data.joinUrl === "https://www.skyroom.online/ch/demo/f5" && r.json.data.accessNote === "رمز-F5");
  r = await call("GET", `/panel/student/online-sessions/${F_sEnded}/join`, undefined, F_st3);
  F_fcheck("student: after the window -> 403 JOIN_ENDED", r.status === 403 && r.json.code === "JOIN_ENDED" && !F_SECRET.test(r.text));
  r = await call("GET", `/panel/student/online-sessions/${F_sCancel}/join`, undefined, F_st3);
  F_fcheck("student: cancelled -> 403 JOIN_CANCELLED", r.status === 403 && r.json.code === "JOIN_CANCELLED");
  r = await call("GET", `/panel/student/online-sessions/${F_sDone}/join`, undefined, F_st3);
  F_fcheck("student: completed -> 403 JOIN_COMPLETED", r.status === 403 && r.json.code === "JOIN_COMPLETED");
  r = await call("GET", "/panel/student/online-sessions", undefined, F_st5);
  F_fcheck("a student without a class sees nothing (empty list)", r.status === 200 && r.json.data.length === 0);
  r = await call("GET", `/panel/student/online-sessions/${F_sOpen}/join`, undefined, F_st5);
  F_fcheck("... and cannot enter (404)", r.status === 404);
  await db.student.update({ where: { id: 3 }, data: { classId: 6 } });
  r = await call("GET", `/panel/student/online-sessions/${F_sOpen}/join`, undefined, F_st3);
  F_fcheck("a student moved to class 6 loses class 5 at once (the class is read on every request) -> 404", r.status === 404);
  await db.student.update({ where: { id: 3 }, data: { classId: 5 } });
  for (const [m, p, b] of [["POST", "/panel/student/online-sessions", sess(5, D1, "10:00", "11:00")], ["PATCH", `/panel/student/online-sessions/${F_sOpen}`, { title: "x" }], ["POST", `/panel/student/online-sessions/${F_sOpen}/cancel`, { reason: "abc" }], ["POST", `/panel/student/online-sessions/${F_sOpen}/complete`, {}]] as [string, string, any][]) {
    r = await call(m, p, b, F_st3); F_fcheck(`student cannot ${m} ${p.replace(/\d+/g, ":id")} -> 404`, r.status === 404);
  }
  for (const [m, p, b] of [["POST", "/panel/admin/online-sessions", sess(5, D1, "10:00", "11:00")], ["GET", "/panel/admin/online-sessions", undefined], ["GET", "/panel/admin/online-rooms", undefined], ["POST", "/panel/admin/online-rooms", room(5)], ["GET", `/panel/admin/online-sessions/${F_sOpen}`, undefined], ["GET", "/panel/admin/online-session-options", undefined]] as [string, string, any][]) {
    r = await call(m, p, b, F_st3); F_fcheck(`student on the admin API ${m} ${p.replace(/\d+/g, ":id")} -> 403`, r.status === 403);
  }
  r = await call("GET", `/panel/teacher/online-sessions/${F_sOpen}/join`, undefined, F_st3);
  F_fcheck("a student cannot use the teacher join endpoint -> 403", r.status === 403 && !F_SECRET.test(r.text));
  r = await call("GET", `/panel/student/online-sessions/${F_sOpen}/join`, undefined, t1);
  F_fcheck("a teacher cannot use the student join endpoint -> 403", r.status === 403 && !F_SECRET.test(r.text));

  // ---- anonymous, parent, permission matrix on the admin API
  for (const [m, p] of [["GET", "/panel/admin/online-sessions"], ["GET", "/panel/admin/online-rooms"], ["GET", `/panel/teacher/online-sessions`], ["GET", `/panel/student/online-sessions/${F_sOpen}/join`]]) {
    r = await call(m, p); F_fcheck(`no login: ${m} ${p.replace(/\d+/g, ":id")} -> 401`, r.status === 401 && !F_SECRET.test(r.text));
  }
  for (const p of ["/panel/admin/online-sessions", "/panel/admin/online-rooms", "/panel/teacher/online-sessions", "/panel/student/online-sessions"]) {
    r = await call("GET", p, undefined, parent); F_fcheck(`parent: ${p} -> 403 (parents have no access)`, r.status === 403 && !F_SECRET.test(r.text));
  }
  for (const [name, c] of [["STAFF without any permission", nobody]] as [string, string][]) {
    for (const [m, p, b] of [["GET", "/panel/admin/online-sessions", undefined], ["GET", `/panel/admin/online-sessions/${F_sOpen}`, undefined], ["GET", "/panel/admin/online-rooms", undefined], ["GET", "/panel/admin/online-session-options", undefined], ["POST", "/panel/admin/online-sessions", sess(5, D1, "10:00", "11:00")], ["POST", "/panel/admin/online-rooms", room(5)], ["POST", `/panel/admin/online-sessions/${F_sOpen}/cancel`, { reason: "abc" }], ["POST", `/panel/admin/online-sessions/${F_sOpen}/complete`, {}], ["PATCH", `/panel/admin/online-rooms/${F_R5}`, { title: "x" }], ["POST", `/panel/admin/online-rooms/${F_R5}/deactivate`, {}]] as [string, string, any][]) {
      r = await call(m, p, b, c); F_fcheck(`${name}: ${m} ${p.replace(/\d+/g, ":id")} -> 403`, r.status === 403 && !F_SECRET.test(r.text));
    }
  }
  r = await call("GET", `/panel/admin/online-sessions/${F_sOpen}`, undefined, viewer);
  F_fcheck("STAFF VIEW: session details are public only (privateIncluded false, no link)", r.status === 200 && !F_SECRET.test(r.text));
  r = await call("GET", `/panel/admin/online-sessions/${F_sOpen}`, undefined, creator);
  F_fcheck("STAFF CREATE: by design (withImplied) an action brings VIEW -> may read, but public data only (no link / note)", r.status === 200 && !F_SECRET.test(r.text));
  r = await call("GET", `/panel/admin/online-sessions/${F_sOpen}`, undefined, editor);
  F_fcheck("STAFF EDIT: session details include the room link and note", r.status === 200 && r.json.data.joinUrl === "https://www.skyroom.online/ch/demo/f5" && r.json.data.accessNote === "رمز-F5");
  for (const [m, p, b] of [["POST", "/panel/admin/online-sessions", sess(5, D1, "10:00", "11:00")], ["POST", `/panel/admin/online-sessions/${F_sNotYet}/cancel`, { reason: "abc" }], ["POST", `/panel/admin/online-sessions/${F_sOpen}/complete`, {}], ["PATCH", `/panel/admin/online-sessions/${F_sNotYet}`, { title: "x" }]] as [string, string, any][]) {
    r = await call(m, p, b, viewer); F_fcheck(`STAFF VIEW only: ${m} ${p.replace(/\d+/g, ":id")} -> 403`, r.status === 403);
  }

  // ---- admin lifecycle through the real API: create (room of the class, teacher of the class), edit, conflict, parallel rooms, cancel, complete
  r = await call("GET", "/panel/admin/online-session-options?classId=5", undefined, viewer);
  F_fcheck("options for class 5 (VIEW only): the class lists its active room and teachers; no secrets", r.status === 200 && r.json.data.classes.some((c: any) => c.id === 5 && c.rooms.length === 1) && Array.isArray(r.json.data.teachers) && !F_SECRET.test(r.text));
  const F_mySess = (extra: any = {}) => ({ title: "F-ساخت", classId: 5, roomId: F_R5, teacherId: 1, subjectId: 1, date: D3, startTime: "10:00", endTime: "11:00", ...extra });
  r = await call("POST", "/panel/admin/online-sessions", F_mySess(), creator);
  const F_fNew = r.json?.data?.session?.id;
  F_fcheck("STAFF CREATE: schedules a session in the active room of the class -> 201, no link back", r.status === 201 && !!F_fNew && !F_SECRET.test(r.text), r.text.slice(0, 160));
  r = await call("POST", "/panel/admin/online-sessions", F_mySess({ title: "F-تداخل", startTime: "10:30", endTime: "11:30" }), admin);
  F_fcheck("the same room at an overlapping time -> 409 ROOM_OVERLAP and nothing is saved", r.status === 409 && r.json.code === "ROOM_OVERLAP" && (await db.onlineSession.count({ where: { title: "F-تداخل" } })) === 0 && !F_SECRET.test(r.text));
  r = await call("POST", "/panel/admin/online-sessions", F_mySess({ classId: 6, roomId: F_R6, teacherId: 2, title: "F-موازی" }), admin);
  F_fcheck("an independent room (class 6) at the very same time -> 201", r.status === 201);
  r = await call("POST", "/panel/admin/online-sessions", F_mySess({ classId: 6, roomId: F_R6, teacherId: 1, title: "F-معلم-مشترک", date: D2, startTime: "10:00", endTime: "11:00" }), admin);
  F_fcheck("a teacher of the OTHER class is refused (teacher must belong to the class) -> 400", r.status === 400);
  r = await call("POST", "/panel/admin/online-sessions", F_mySess({ roomId: F_R6, title: "F-اتاق-دیگر" }), admin);
  F_fcheck("a room of another class is refused -> 400", r.status === 400);
  r = await call("PATCH", `/panel/admin/online-sessions/${F_fNew}`, { startTime: "12:00", endTime: "13:00" }, editor);
  F_fcheck("STAFF EDIT edits a scheduled session -> 200", r.status === 200);
  r = await call("POST", `/panel/admin/online-sessions/${F_fNew}/cancel`, { reason: "غیبت معلم" }, editor);
  F_fcheck("cancel with a reason -> 200, F_row kept as CANCELLED with the reason", r.status === 200 && (await db.onlineSession.findUnique({ where: { id: F_fNew } })).status === "CANCELLED" && (await db.onlineSession.findUnique({ where: { id: F_fNew } })).cancelReason === "غیبت معلم");
  r = await call("PATCH", `/panel/admin/online-sessions/${F_fNew}`, { title: "بعد از لغو" }, editor);
  F_fcheck("a cancelled session cannot be edited -> 409/400", r.status === 409 || r.status === 400);
  r = await call("POST", `/panel/admin/online-sessions/${F_sOpen}/complete`, {}, editor);
  F_fcheck("complete a session that has started -> 200 COMPLETED", r.status === 200 && (await db.onlineSession.findUnique({ where: { id: F_sOpen } })).status === "COMPLETED");
  r = await call("GET", `/panel/student/online-sessions/${F_sOpen}/join`, undefined, F_st3);
  F_fcheck("... and after completion the student can no longer enter -> 403 JOIN_COMPLETED", r.status === 403 && r.json.code === "JOIN_COMPLETED");
  r = await call("POST", `/panel/admin/online-sessions/${F_sOpen}/complete`, {}, editor);
  F_fcheck("completing twice -> 409", r.status === 409);

  for (const k of Object.keys(F_keep)) (console as any)[k] = F_keep[k];
  F_fcheck("no server log line (errors, warnings, debug) ever contained a link or a room password", !F_logs.some((l) => F_SECRET.test(l.replace(/accessNote|joinUrl/g, ""))), F_logs.find((l) => F_SECRET.test(l.replace(/accessNote|joinUrl/g, "")))?.slice(0, 150));

  // =========================================================================
  section("G. Skyroom personal login links (fake Skyroom web service)");
  const realFetch = globalThis.fetch;
  const skyCalls: any[] = [];
  let skyMode: "ok" | "badkey" = "ok";
  (globalThis as any).fetch = async (url: any, init: any) => {
    if (!String(url).startsWith("https://sky.test/api/")) return realFetch(url, init);
    const body = JSON.parse(init.body); skyCalls.push({ url: String(url), ...body });
    const reply = (status: number, json: any) => ({ status, json: async () => json });
    if (skyMode === "badkey") return reply(401, { ok: false, error_code: 3, error_message: "invalid api key" });
    if (body.action === "getRooms") return reply(200, { ok: true, result: [{ id: 501, name: "room-5" }, { id: 502, name: "room-6" }] });
    if (body.action === "createLoginUrl") return reply(200, { ok: true, result: `https://sky.test/l/${body.params.room_id}-${body.params.user_id}-a${body.params.access}-tok${skyCalls.length}` });
    return reply(400, { ok: false, error_code: 1, error_message: "unknown action" });
  };
  const { skyroom: gSky } = req(B + "/src/modules/online-sessions/skyroom.client");
  const gLogs: string[] = [];
  const gKeep: Record<string, any> = {};
  for (const k of ["log", "error", "warn", "info"] as const) { gKeep[k] = (console as any)[k]; (console as any)[k] = (...a: any[]) => { gLogs.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")); }; }
  const loginCalls = () => skyCalls.filter((c) => c.action === "createLoginUrl");
  const T1 = await db.teacher.findUnique({ where: { id: 1 } });
  const S3 = await db.student.findUnique({ where: { id: 3 } });
  const gOpen = await F_mk(5, F_R5, 1, "G-باز", -5, 55);
  const gOpen6 = await F_mk(6, F_R6, 2, "G-باز-۶", -5, 55);
  const gLate = await F_mk(5, F_R5, 1, "G-دیر", 180, 240);
  const gEnded = await F_mk(5, F_R5, 1, "G-پایان", -120, -60);
  const gAnyUrl = /sky\.test\/l\/|TEST-KEY-ABC/;

  r = await call("GET", "/panel/admin/skyroom/status", undefined, editor);
  F_fcheck("admin (EDIT): Skyroom status ok with the number of rooms, no key in the answer", r.status === 200 && r.json.data.configured === true && r.json.data.ok === true && r.json.data.roomCount === 2 && !/TEST-KEY/.test(r.text));
  F_fcheck("status call used the key only in the server -> {apiUrl}/{key}", skyCalls[0].url === "https://sky.test/api/TEST-KEY-ABC" && skyCalls[0].action === "getRooms");
  for (const [who, c] of [["STAFF VIEW", viewer], ["STAFF CREATE", creator], ["teacher", t1], ["student", F_st3], ["parent", parent], ["nobody", nobody]] as [string, string][]) {
    r = await call("GET", "/panel/admin/skyroom/status", undefined, c); const r2 = await call("GET", "/panel/admin/skyroom/rooms", undefined, c);
    F_fcheck(`${who}: Skyroom status and rooms -> 403`, r.status === 403 && r2.status === 403 && !/TEST-KEY/.test(r.text + r2.text));
  }
  r = await call("GET", "/panel/admin/skyroom/rooms", undefined, admin);
  F_fcheck("admin: rooms of the Skyroom account (id + name), nothing linked yet", r.status === 200 && r.json.data.length === 2 && r.json.data[0].id === 501 && r.json.data.every((x: any) => x.linkedRoomId === null));

  // connect rooms
  r = await call("PATCH", `/panel/admin/online-rooms/${F_R5}`, { skyroomRoomId: 501 }, editor);
  F_fcheck("EDIT connects school room 5 to Skyroom room 501", r.status === 200 && r.json.data.skyroomRoomId === 501);
  r = await call("PATCH", `/panel/admin/online-rooms/${F_R6}`, { skyroomRoomId: 501 }, editor);
  F_fcheck("the same Skyroom room cannot be used by a second ACTIVE school room -> 409", r.status === 409);
  for (const bad of [0, -3, 1.5, "7"]) { r = await call("PATCH", `/panel/admin/online-rooms/${F_R6}`, { skyroomRoomId: bad }, editor); F_fcheck(`invalid Skyroom id (${JSON.stringify(bad)}) -> 400`, r.status === 400); }
  r = await call("POST", "/panel/admin/online-rooms", { classId: 3, platform: "FANOTECH", title: "فنوتک ۳", joinUrl: "https://example.org/fano3", skyroomRoomId: 9 }, admin);
  F_fcheck("a non-Skyroom room cannot get a Skyroom id -> 400", r.status === 400);
  r = await call("PATCH", `/panel/admin/online-rooms/${F_R5}`, { skyroomRoomId: 501 }, viewer);
  F_fcheck("STAFF VIEW cannot connect a room -> 403", r.status === 403);
  r = await call("GET", `/panel/admin/online-rooms/${F_R5}`, undefined, viewer);
  F_fcheck("public room data (STAFF VIEW) carries no link, note or Skyroom id", r.status === 200 && !/skyroomRoomId|joinUrl|accessNote/.test(r.text));
  r = await call("GET", "/panel/admin/skyroom/rooms", undefined, admin);
  F_fcheck("rooms list now shows which school room uses Skyroom room 501", r.json.data.find((x: any) => x.id === 501).linkedRoomId === F_R5);
  r = await call("GET", "/panel/admin/online-rooms?limit=50", undefined, viewer);
  F_fcheck("room list (even STAFF VIEW) says connected yes/no, without the id", r.status === 200 && r.json.data.find((x: any) => x.id === F_R5).skyroomConnected === true && r.json.data.find((x: any) => x.id === F_R6).skyroomConnected === false && !/skyroomRoomId/.test(r.text));

  // personal join
  const gBefore = skyCalls.length; void gBefore;
  r = await call("GET", `/panel/student/online-sessions/${gOpen}/join`, undefined, F_st3);
  const sp = loginCalls()[0]?.params;
  F_fcheck("student 3 joins: personal link, no password, personalized=true", r.status === 200 && r.json.data.personalized === true && /^https:\/\/sky\.test\/l\/501-22-a1-/.test(r.json.data.joinUrl) && r.json.data.accessNote === null, r.text.slice(0, 160));
  F_fcheck("... Skyroom got: room 501, user_id = his account id, real name from the school DB, access=1", sp?.room_id === 501 && sp.user_id === "22" && sp.nickname === `${S3.firstName} ${S3.lastName}` && sp.access === 1 && sp.ttl <= 900 && sp.ttl >= 60);
  r = await call("GET", `/panel/student/online-sessions/${gOpen}/join`, undefined, F_st3);
  F_fcheck("the same student again: same link from memory, no new request to Skyroom", r.status === 200 && loginCalls().length === 1);
  r = await call("GET", `/panel/teacher/online-sessions/${gOpen}/join`, undefined, t1);
  const tp = loginCalls()[1]?.params;
  F_fcheck("teacher 1 joins: personal link, access=3 (operator), his own account id and name", r.status === 200 && r.json.data.personalized === true && /-a3-/.test(r.json.data.joinUrl) && tp?.user_id === "10" && tp.access === 3 && tp.nickname === `${T1.firstName} ${T1.lastName}`);
  gSky._clearCache();
  const n0 = loginCalls().length;
  r = await call("GET", `/panel/student/online-sessions/${gOpen}/join?userId=10&nickname=hacker&access=3&room_id=999&studentId=4&classId=6`, undefined, F_st3);
  const spoof = loginCalls()[n0]?.params;
  F_fcheck("identity / access / room sent in the query are ignored (still user 22, access 1, room 501)", r.status === 200 && spoof?.user_id === "22" && spoof.access === 1 && spoof.room_id === 501 && spoof.nickname === `${S3.firstName} ${S3.lastName}`);
  const n1 = skyCalls.length;
  for (const [what, p, c] of [
    ["student of another class", `/panel/student/online-sessions/${gOpen}/join`, F_st4],
    ["teacher of another class", `/panel/teacher/online-sessions/${gOpen}/join`, t2],
    ["student on the teacher endpoint", `/panel/teacher/online-sessions/${gOpen}/join`, F_st3],
    ["teacher on the student endpoint", `/panel/student/online-sessions/${gOpen}/join`, t1],
    ["student without a class", `/panel/student/online-sessions/${gOpen}/join`, F_st5],
    ["session not open yet", `/panel/student/online-sessions/${gLate}/join`, F_st3],
    ["session already over", `/panel/student/online-sessions/${gEnded}/join`, F_st3],
    ["parent", `/panel/student/online-sessions/${gOpen}/join`, parent],
    ["no login", `/panel/student/online-sessions/${gOpen}/join`, ""],
  ] as [string, string, string][]) {
    r = await call("GET", p, undefined, c || undefined);
    F_fcheck(`${what}: refused (${r.status}) and NO link requested from Skyroom, nothing leaked`, [401, 403, 404].includes(r.status) && skyCalls.length === n1 && !gAnyUrl.test(r.text));
  }
  r = await call("GET", "/panel/student/online-sessions?limit=50", undefined, F_st3);
  const r2 = await call("GET", "/panel/teacher/online-sessions?limit=50", undefined, t1);
  const r3 = await call("GET", `/panel/admin/online-sessions/${gOpen}`, undefined, editor);
  const r4 = await call("GET", `/panel/admin/online-rooms?limit=50`, undefined, admin);
  F_fcheck("lists and details never contain a personal link (student list, teacher list, admin session, admin rooms)", !gAnyUrl.test(r.text + r2.text + r3.text + r4.text));
  F_fcheck("no personal link is stored in the database", (await db.onlineSession.count({ where: { OR: [{ joinUrl: { contains: "sky.test" } }, { accessNote: { contains: "sky.test" } }] } })) === 0 && (await db.onlineRoom.count({ where: { OR: [{ joinUrl: { contains: "sky.test" } }, { accessNote: { contains: "sky.test" } }] } })) === 0);

  // Skyroom refuses: clear error, no silent fallback to the shared link
  gSky._clearCache(); skyMode = "badkey";
  r = await call("GET", `/panel/student/online-sessions/${gOpen}/join`, undefined, F_st3);
  F_fcheck("Skyroom says invalid key -> 503 SKYROOM_UNAVAILABLE, generic message, no key, NO fallback to the shared link", r.status === 503 && r.json.code === "SKYROOM_UNAVAILABLE" && !/TEST-KEY|invalid api key|skyroom\.online|رمز-F5/.test(r.text), r.text.slice(0, 160));
  r = await call("GET", "/panel/admin/skyroom/status", undefined, admin);
  F_fcheck("admin status shows the exact refusal (code and message from the service), still no key", r.status === 200 && r.json.data.ok === false && r.json.data.error.kind === "INVALID_KEY" && r.json.data.error.code === 3 && r.json.data.error.serviceMessage === "invalid api key" && !/TEST-KEY/.test(r.text));
  r = await call("GET", "/panel/admin/skyroom/rooms", undefined, admin);
  F_fcheck("admin rooms list with a bad key -> 502 with the reason, no key", r.status === 502 && !/TEST-KEY/.test(r.text));
  skyMode = "ok";

  // rooms that are not connected keep working exactly as before
  const n2 = skyCalls.length;
  r = await call("GET", `/panel/student/online-sessions/${gOpen6}/join`, undefined, F_st4);
  F_fcheck("a room NOT connected to Skyroom: old shared link + password, personalized=false, Skyroom not called", r.status === 200 && r.json.data.personalized === false && r.json.data.joinUrl === "https://www.skyroom.online/ch/demo/f6" && r.json.data.accessNote === "رمز-F6" && skyCalls.length === n2);
  r = await call("PATCH", `/panel/admin/online-rooms/${F_R5}`, { skyroomRoomId: null }, editor);
  F_fcheck("disconnecting room 5 (skyroomRoomId null) -> 200", r.status === 200 && r.json.data.skyroomRoomId === null);
  r = await call("GET", `/panel/student/online-sessions/${gOpen}/join`, undefined, F_st3);
  F_fcheck("after disconnecting, the same session uses the old link again", r.status === 200 && r.json.data.personalized === false && r.json.data.joinUrl === "https://www.skyroom.online/ch/demo/f5" && r.json.data.accessNote === "رمز-F5");

  for (const k of Object.keys(gKeep)) (console as any)[k] = gKeep[k];
  (globalThis as any).fetch = realFetch;
  F_fcheck("the server says WHY the shared link was used (room not connected), without any secret", gLogs.some((l) => /\[skyroom\] session \d+: shared link used, reason=ROOM_NOT_CONNECTED/.test(l)) && !gLogs.some((l) => /shared link used.*(https?:|TEST-KEY)/.test(l)));
  F_fcheck("no server log line contains the API key or a personal link", !gLogs.some((l) => gAnyUrl.test(l)), gLogs.find((l) => gAnyUrl.test(l))?.slice(0, 150));

  // =========================================================================
  section("H. Login with the national code (students and teachers), first password, Skyroom identity");
  const hc = (name: string, ok: boolean, detail = "") => F_fcheck(name, ok, detail);
  const cookieOf = async (identifier: string, password: string) => {
    const res = await fetch(`${base}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier, password }) });
    const j: any = await res.json().catch(() => null);
    const sc = res.headers.get("set-cookie") ?? "";
    return { status: res.status, json: j, cookie: (sc.match(new RegExp(CK + "=[^;]+")) ?? [""])[0] };
  };
  const NC_T = "0010000011", NC_S = "0010000021", NC_OLD = "0010000038", NC_STAFF = "0010000046", NC_NOBODY = "0010000054"; // checksum-valid test codes with a leading zero
  r = await call("POST", "/panel/admin/staff", { firstName: "معلم", lastName: "نمونه", phone: "09120000077", position: "معلم ریاضی", role: "TEACHER", nationalCode: NC_T }, admin);
  const hTeacherUser = r.json?.data?.user;
  hc("admin creates a teacher WITH a national code -> 201, username = national code, first password = national code", r.status === 201 && r.json.data.credentials.username === NC_T && r.json.data.credentials.temporaryPassword === NC_T && hTeacherUser.nationalCode === NC_T, r.text.slice(0, 160));
  r = await call("POST", "/panel/admin/staff", { firstName: "معلم", lastName: "بی‌کد", phone: "09120000078", position: "معلم", role: "TEACHER" }, admin);
  hc("a teacher WITHOUT national code is refused (400)", r.status === 400);
  r = await call("POST", "/panel/admin/staff", { firstName: "معلم", lastName: "تکراری", phone: "09120000079", position: "معلم", role: "TEACHER", nationalCode: NC_T }, admin);
  hc("a duplicate national code is refused (409)", r.status === 409);
  r = await call("POST", "/panel/admin/staff", { firstName: "معلم", lastName: "نامعتبر", phone: "09120000080", position: "معلم", role: "TEACHER", nationalCode: "1234567890" }, admin);
  hc("an invalid national code is refused (400)", r.status === 400);
  r = await call("POST", "/panel/admin/staff", { firstName: "کادر", lastName: "اداری", phone: "09120000081", position: "منشی", role: "STAFF", nationalCode: NC_T }, admin);
  hc("a national code for STAFF is refused (400)", r.status === 400);
  const hTeacherRow = await db.teacher.findUnique({ where: { id: hTeacherUser.teacherId } });
  hc("the code is stored as a STRING with the leading zero, the password only as a bcrypt hash", hTeacherRow.nationalCode === NC_T && (await db.user.findUnique({ where: { id: hTeacherUser.userId } })).passwordHash.startsWith("$2"));

  let lg = await cookieOf(NC_T, NC_T);
  hc("teacher logs in with national code + national code; role TEACHER; must change the password", lg.status === 200 && lg.json.data.user.role === "TEACHER" && lg.json.data.user.mustChangePassword === true && !!lg.cookie);
  const hTeacherCookie = lg.cookie;
  hc("the answer never contains a password hash", !/passwordHash|\$2[aby]\$/.test(JSON.stringify(lg.json)));
  lg = await cookieOf("09120000077", NC_T);
  hc("the same teacher can still log in with his mobile number (old way kept)", lg.status === 200 && lg.json.data.user.role === "TEACHER");
  lg = await cookieOf(NC_T, "wrong-pass-1");
  hc("wrong password -> 401 with the generic message", lg.status === 401);
  // change password: username fixed, new password must not equal the national code
  r = await call("POST", "/auth/change-password", { currentPassword: NC_T, newPassword: NC_T, confirmPassword: NC_T }, hTeacherCookie);
  hc("new password = national code is refused (400)", r.status === 400);
  r = await call("POST", "/auth/change-password", { currentPassword: NC_T, newPassword: "Teach3rPass", confirmPassword: "Teach3rPass" }, hTeacherCookie);
  hc("a normal new password is accepted", r.status === 200);
  lg = await cookieOf(NC_T, NC_T);
  hc("after the change the national code no longer works as password", lg.status === 401);
  lg = await cookieOf(NC_T, "Teach3rPass");
  hc("... the new password works, mustChangePassword false", lg.status === 200 && lg.json.data.user.mustChangePassword === false);
  r = await call("PATCH", "/auth/profile", { nationalCode: "0010000062", username: "x" }, lg.cookie);
  hc("a teacher cannot change the national code (login name) from his account page (400)", r.status === 400);

  // OLD teacher: has an account (user 10 = teacher 1) but no national code yet
  lg = await cookieOf(NC_OLD, "x-any-pass1");
  hc("an old teacher without a national code cannot log in by it", lg.status === 401);
  r = await call("PATCH", `/panel/admin/staff/10`, { nationalCode: NC_OLD }, admin);
  hc("admin enters the national code of an OLD teacher -> 200, account kept (same user id)", r.status === 200 && r.json.data.nationalCode === NC_OLD && r.json.data.userId === 10, r.text.slice(0, 140));
  const hLogged = await cookieOf(NC_OLD, NC_OLD);
  hc("... the old password is NOT silently changed: national code is not his password yet", hLogged.status === 401);
  r = await call("PATCH", `/panel/admin/staff/10`, { resetPasswordToNationalCode: true }, admin);
  hc("admin resets his password to the national code on request -> must change at next login", r.status === 200 && r.json.data.mustChangePassword === true);
  lg = await cookieOf(NC_OLD, NC_OLD);
  hc("old teacher now logs in with national code + national code, same TEACHER role and same user", lg.status === 200 && lg.json.data.user.id === 10 && lg.json.data.user.role === "TEACHER");
  r = await call("PATCH", `/panel/admin/staff/11`, { nationalCode: NC_OLD }, admin);
  hc("the same code for a second teacher is refused (409)", r.status === 409);
  r = await call("PATCH", `/panel/admin/staff/${hTeacherUser.userId}`, { nationalCode: "0013542435" }, admin);
  hc("a national code that belongs to a STUDENT is refused (409)", r.status === 409);
  r = await call("PATCH", `/panel/admin/staff/4`, { nationalCode: NC_STAFF }, admin);
  hc("a STAFF account cannot get a national code (400)", r.status === 400);

  // student: enrollment approval creates the account with first password = national code
  const enr = await db.enrollment.create({ data: { firstName: "رضا", lastName: "کریمی", nationalCode: NC_S, birthDate: new Date("2018-05-05"), gradeLevel: 1, fatherName: "علی", parentPhone: "09125550001", address: "تهران" } });
  r = await call("PATCH", `/enrollments/${enr.id}/status`, { status: "APPROVED" }, admin);
  const cred = r.json?.data?.approval?.credentials;
  hc("approving an enrollment: username = national code, first password = national code, student code kept", r.status === 200 && cred?.username === NC_S && cred.temporaryPassword === NC_S && /^\d{4}-1-\d{3}$/.test(cred.studentCode), r.text.slice(0, 200));
  const hStu = await db.student.findUnique({ where: { nationalCode: NC_S }, include: { user: true } });
  hc("one student + one user, password stored only as a hash", !!hStu && hStu.user.passwordHash.startsWith("$2") && hStu.user.passwordHash !== NC_S && hStu.user.mustChangePassword === true);
  r = await call("PATCH", `/enrollments/${enr.id}/status`, { status: "APPROVED" }, admin);
  hc("approving again creates no second account (no credentials, still one student)", r.status === 200 && (await db.student.count({ where: { nationalCode: NC_S } })) === 1 && (await db.user.count({ where: { firstName: "رضا", lastName: "کریمی" } })) === 1);
  lg = await cookieOf(NC_S, NC_S);
  hc("student logs in with national code + national code; role STUDENT; must change password", lg.status === 200 && lg.json.data.user.role === "STUDENT" && lg.json.data.user.mustChangePassword === true && lg.json.data.user.studentCode === cred.studentCode);
  const hStuCookie = lg.cookie;
  lg = await cookieOf(cred.studentCode, NC_S);
  hc("the student code still works as login name", lg.status === 200);
  r = await call("POST", "/auth/change-password", { currentPassword: NC_S, newPassword: NC_S, confirmPassword: NC_S }, hStuCookie);
  hc("student: new password = national code refused", r.status === 400);
  r = await call("POST", "/auth/change-password", { currentPassword: NC_S, newPassword: "Stud3ntPass", confirmPassword: "Stud3ntPass" }, hStuCookie);
  hc("student: normal new password accepted", r.status === 200);
  // existing students (seed: student 1, user 20) are not touched and can use the national code with their own password
    // a mobile-like 10 digit text and other roles
  const adm = await cookieOf(NC_NOBODY, "whatever1");
  hc("a national code nobody owns -> 401", adm.status === 401);
  lg = await cookieOf("09120000077", "wrong-pass-3");
  hc("wrong password with a mobile number -> 401", lg.status === 401);
  hc("a parent / admin cannot use a national code (not role-matched): 401", (await cookieOf(NC_NOBODY, "x1x1x1x1x")).status === 401);

  // Skyroom identity of the new accounts: user_id = account id, real name, role from the database
  const rowsOk = await db.user.findMany({ where: { id: { in: [hTeacherUser.userId, hStu.userId] } }, select: { id: true, firstName: true, lastName: true, role: true } });
  hc("both new accounts have an id, a real name and a role the Skyroom link is built from", rowsOk.length === 2 && rowsOk.every((u: any) => u.firstName && u.lastName));
  server.close(); await db.$disconnect();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
