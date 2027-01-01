/**
* Offline test of the online classes with FIXED ROOMS (backend only): who may schedule / see / enter, the rules (https link, Tehran time,
 * entry window, overlap warning, cancel / complete) and that the link and the room password never leak.
 * NO database and NO running server needed: MySQL is replaced by a small in-memory fake. The real Express app, the real
 * middleware (login, role, permission) and the real services run.
 *
 * Run:  npm run onlinesessions:test
 *
 * What it can NOT prove: real MySQL behaviour (for example the ON DELETE CASCADE of the foreign keys: that is done by InnoDB).
 */
import "dotenv/config";
import { Prisma } from "@prisma/client";
import type { AddressInfo } from "net";
const CK = process.env.AUTH_COOKIE_NAME ?? "madar_school_token"; // name of the login cookie (same rule as src/config/env.ts)

let passed = 0;
let failed = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (ok) { passed++; console.log(`  ✔ ${name}`); } else { failed++; console.log(`  ✘ ${name}${detail ? "  →  " + detail : ""}`); }
};
const section = (t: string) => console.log(`\n${t}`);

// ---------------------------------------------------------------------------
// A tiny generic fake database
// ---------------------------------------------------------------------------
type Row = Record<string, any>;
const tables: Record<string, Row[]> = { user: [], teacher: [], student: [], schoolClass: [], classSubject: [], subject: [], onlineSession: [], onlineRoom: [] };
const nextId: Record<string, number> = {};
const tick = () => new Promise<void>((r) => setImmediate(r));

function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (cond === undefined) return true;
    if (key === "OR") return (cond as Row[]).some((c) => matches(row, c));
    if (key === "AND") return (cond as Row[]).every((c) => matches(row, c));
    if (key === "classSubjects") return tables.classSubject.some((x) => x.classId === row.id && matches(x, cond.some));
    if (key === "user") { const u = tables.user.find((x) => x.id === row.userId); return !!u && matches(u, cond.is); }
    const v = row[key];
    if (cond !== null && typeof cond === "object" && !(cond instanceof Date)) {
      if ("in" in cond) return cond.in.includes(v);
      if ("gte" in cond && !(v >= cond.gte)) return false;
      if ("gt" in cond && !(v > cond.gt)) return false;
      if ("lt" in cond && !(v < cond.lt)) return false;
      if ("not" in cond && v === cond.not) return false;
      return true;
    }
    return v === cond;
  });
}

const relations: Record<string, Record<string, (r: Row) => Row | Row[] | null>> = {
  user: { student: (u) => tables.student.find((s) => s.userId === u.id) ?? null },
  teacher: { user: (t) => tables.user.find((u) => u.id === t.userId) ?? null },
  onlineSession: {
    room: (s) => tables.onlineRoom.find((c) => c.id === s.roomId) ?? null,
    class: (s) => tables.schoolClass.find((c) => c.id === s.classId) ?? null,
    subject: (s) => tables.subject.find((c) => c.id === s.subjectId) ?? null,
    teacher: (s) => tables.teacher.find((c) => c.id === s.teacherId) ?? null,
    createdBy: (s) => tables.user.find((c) => c.id === s.createdById) ?? null,
    updatedBy: (s) => tables.user.find((c) => c.id === s.updatedById) ?? null,
  },
  onlineRoom: {
    class: (s) => tables.schoolClass.find((c) => c.id === s.classId) ?? null,
    createdBy: (s) => tables.user.find((c) => c.id === s.createdById) ?? null,
    updatedBy: (s) => tables.user.find((c) => c.id === s.updatedById) ?? null,
  },
};
const relatedTable: Record<string, string> = { room: "onlineRoom", class: "schoolClass", subject: "subject", teacher: "teacher", createdBy: "user", updatedBy: "user", user: "user", student: "student" };

function shape(table: string, row: Row, opts: Row = {}): Row {
  const rel = (key: string, sub: Row | true) => {
    const found = relations[table]?.[key]?.(row) ?? null;
    if (sub === true || found === null) return found;
    return shape(relatedTable[key] ?? "", found as Row, sub.select || sub.include ? sub : { select: sub });
  };
  if (opts.select) {
    const out: Row = {};
    for (const [k, v] of Object.entries(opts.select)) out[k] = v === true ? row[k] : rel(k, v as Row);
    return out;
  }
  const out = { ...row };
  for (const [k, v] of Object.entries(opts.include ?? {})) out[k] = rel(k, v as Row | true);
  return out;
}

const DEFAULTS: Record<string, () => Row> = {
  user: () => ({ isActive: true, phone: null, mustChangePassword: false, passwordChangedAt: null, permissions: null, position: null }),
  teacher: () => ({ isActive: true, userId: null }),
  subject: () => ({ isActive: true }),
  onlineSession: () => ({ description: null, roomId: null, joinUrl: null, subjectId: null, platformLabel: null, accessNote: null, externalRoomId: null, externalMeta: null, status: "SCHEDULED", cancelReason: null, cancelledAt: null, createdById: null, updatedById: null, createdAt: new Date(), updatedAt: new Date() }),
  onlineRoom: () => ({ isActive: true, platformLabel: null, accessNote: null, uniqueActiveKey: null, createdById: null, updatedById: null, createdAt: new Date(), updatedAt: new Date() }),
};

const URL_A = "https://www.skyroom.online/ch/demo/room-a";
const NOTE_A = "رمز-اتاق-12345";
/** The database's unique column `unique_active_key`: two rows may not hold the same non-NULL value (NULL = many allowed). */
function uniqueCheck(table: string, data: Row, self?: Row) {
  if (table !== "onlineRoom" || data.uniqueActiveKey == null) return;
  if (tables.onlineRoom.some((r) => r !== self && r.uniqueActiveKey === data.uniqueActiveKey)) throw Object.assign(new Error("Unique constraint failed on the constraint: `online_rooms_unique_active_key_key`"), { code: "P2002" });
}

function delegate(table: string) {
  const rows = () => tables[table];
  const one = (where: Row) => rows().find((r) => matches(r, where)) ?? null;
  return {
    findUnique: async ({ where, ...opts }: Row) => { await tick(); const r = one(where); return r ? shape(table, r, opts) : null; },
    findFirst: async ({ where, ...opts }: Row = {}) => { await tick(); const r = one(where ?? {}); return r ? shape(table, r, opts) : null; },
    findMany: async ({ where, orderBy, skip = 0, take, ...opts }: Row = {}) => {
      await tick();
      let list = rows().filter((r) => matches(r, where));
      const ob = Array.isArray(orderBy) ? orderBy[0] : orderBy;
      if (ob) { const [k, dir] = Object.entries(ob)[0] as [string, string]; list = [...list].sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * (dir === "desc" ? -1 : 1)); }
      return list.slice(skip, take === undefined ? undefined : skip + take).map((r) => shape(table, r, opts));
    },
    count: async ({ where }: Row = {}) => { await tick(); return rows().filter((r) => matches(r, where)).length; },
    create: async ({ data, ...opts }: Row) => {
      await tick();
      if (table === "onlineSession" && String(data.title).includes("boom")) throw new Error(`Invalid prisma.onlineSession.create() invocation: data: { title: "${data.title}", room link: "${URL_A}", note: "${NOTE_A}" }`);
      uniqueCheck(table, data);
      nextId[table] = (nextId[table] ?? 1000) + 1;
      const row = { id: nextId[table], ...(DEFAULTS[table]?.() ?? {}), ...data, updatedAt: new Date() };
      rows().push(row);
      return shape(table, row, opts);
    },
    update: async ({ where, data, ...opts }: Row) => {
      await tick();
      const row = one(where);
      if (!row) throw Object.assign(new Error("Record to update not found"), { code: "P2025" });
      const clean = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));
      uniqueCheck(table, clean, row);
      Object.assign(row, clean, { updatedAt: new Date() });
      return shape(table, row, opts);
    },
    updateMany: async ({ where, data }: Row) => {
      await tick();
      const list = rows().filter((r) => matches(r, where));
      list.forEach((r) => Object.assign(r, Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)), { updatedAt: new Date() }));
      return { count: list.length };
    },
  };
}
const client: Row = Object.fromEntries(Object.keys(tables).map((t) => [t, delegate(t)]));
/** SELECT ... FOR UPDATE on a room row: one holder at a time per room, released when the transaction ends (other rooms never wait). */
const locks = new Map<number, Promise<void>>();
client.$transaction = async (fn: (tx: Row) => Promise<unknown>) => {
  const held: (() => void)[] = [];
  const tx: Row = { ...client, $queryRaw: async (_s: TemplateStringsArray, ...vals: unknown[]) => {
    const id = vals[0] as number;
    const prev = locks.get(id) ?? Promise.resolve();
    let release!: () => void;
    locks.set(id, prev.then(() => new Promise<void>((r) => (release = r))));
    await prev; held.push(release); await tick();
    return tables.onlineRoom.some((x) => x.id === id) ? [{ id }] : [];
  } };
  try { return await fn(tx); } finally { held.forEach((f) => f()); }
};

// ---------------------------------------------------------------------------
async function main() {
  const prismaPath = require.resolve("../config/prisma");
  require.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: { prisma: client } } as unknown as NodeModule;
  const { default: app } = require("../app");
  const { signAuthToken } = require("../middlewares/auth");
  const rules = require("../modules/online-sessions/onlineSessions.rules");
  const { PERMISSION_GROUPS, parsePermissions } = require("../utils/permissions");

  const put = (table: string, row: Row) => { nextId[table] = Math.max(nextId[table] ?? 0, row.id); tables[table].push({ ...(DEFAULTS[table]?.() ?? {}), ...row }); };

  // people (a user row per login; the token is signed directly, no password needed)
  put("user", { id: 1, role: "ADMIN", firstName: "مدیر", lastName: "سیستم", phone: "09120000001" });
  put("user", { id: 2, role: "STAFF", firstName: "فقط", lastName: "مشاهده", phone: "09120000002", permissions: ["ONLINE_SESSIONS_VIEW"] });
  put("user", { id: 3, role: "STAFF", firstName: "بی", lastName: "دسترسی", phone: "09120000003", permissions: [] });
  put("user", { id: 4, role: "STAFF", firstName: "معاون", lastName: "آموزشی", phone: "09120000004", permissions: ["ONLINE_SESSIONS_CREATE", "ONLINE_SESSIONS_EDIT"] });
  put("user", { id: 5, role: "STAFF", firstName: "فقط", lastName: "ثبت", phone: "09120000005", permissions: ["ONLINE_SESSIONS_CREATE"] });
  put("user", { id: 10, role: "TEACHER", firstName: "محمد", lastName: "احمدی", phone: "09120000010" });
  put("user", { id: 11, role: "TEACHER", firstName: "رضا", lastName: "نوری", phone: "09120000011" });
  put("user", { id: 12, role: "TEACHER", firstName: "سارا", lastName: "بی‌کلاس", phone: "09120000012" });
  put("teacher", { id: 1, userId: 10, firstName: "محمد", lastName: "احمدی" });
  put("teacher", { id: 2, userId: 11, firstName: "رضا", lastName: "نوری" });
  put("teacher", { id: 3, userId: 12, firstName: "سارا", lastName: "بی‌کلاس" }); // teaches nowhere
  put("user", { id: 13, role: "TEACHER", firstName: "غیر", lastName: "فعال", phone: "09120000013", isActive: false });
  put("teacher", { id: 4, userId: 13, firstName: "غیر", lastName: "فعال" }); // his account is switched off
  put("schoolClass", { id: 1, name: "اول الف", gradeLevel: 1, homeroomTeacherId: 1 });
  put("schoolClass", { id: 2, name: "اول ب", gradeLevel: 1, homeroomTeacherId: 2 });
  put("classSubject", { id: 1, classId: 2, subjectId: 1, teacherId: 1 }); // teacher 1 also teaches a lesson in class 2
  put("classSubject", { id: 2, classId: 1, subjectId: 1, teacherId: 4 }); // the switched-off teacher has a lesson in class 1
  put("subject", { id: 1, title: "ریاضی", gradeLevel: null });
  put("subject", { id: 2, title: "قدیمی", gradeLevel: null, isActive: false });
  put("subject", { id: 3, title: "درس پایهٔ پنجم", gradeLevel: 5 });
  put("user", { id: 20, role: "STUDENT", firstName: "علی", lastName: "رضایی" });
  put("student", { id: 1, userId: 20, studentCode: "1405-1-001", isActive: true, classId: 1 });
  put("user", { id: 21, role: "STUDENT", firstName: "سارا", lastName: "محمدی" });
  put("student", { id: 2, userId: 21, studentCode: "1405-1-002", isActive: true, classId: 2 });
  put("user", { id: 22, role: "STUDENT", firstName: "بی", lastName: "کلاس" });
  put("student", { id: 3, userId: 22, studentCode: "1405-1-003", isActive: true, classId: null });
  put("user", { id: 30, role: "PARENT", firstName: "حسن", lastName: "رضایی", phone: "09121234567" });

  const token = (userId: number) => `${CK}=${signAuthToken({ id: userId, role: tables.user.find((u) => u.id === userId)!.role, passwordChangedAt: null })}`;
  const admin = token(1), viewOnly = token(2), noPerm = token(3), deputy = token(4), createOnly = token(5);
  const teacher1 = token(10), teacher2 = token(11), teacher3 = token(12);
  const student1 = token(20), student2 = token(21), classless = token(22), parent = token(30);

  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  async function call(method: string, path: string, body?: unknown, cookie?: string) {
    const res = await fetch(base + path, { method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json, text };
  }

  // tomorrow in Tehran
  const day = rules.toTehran(new Date(Date.now() + 24 * 3600_000)).date as string;
  const URL_F = "https://class.fanotech.ir/r/room-f";
  put("onlineRoom", { id: 1, classId: 1, platform: "SKYROOM", title: "اتاق ثابت اول الف", joinUrl: URL_A, accessNote: NOTE_A, uniqueActiveKey: "1:SKYROOM", createdById: 1, updatedById: 1 });
  put("onlineRoom", { id: 2, classId: 2, platform: "SKYROOM", title: "اتاق ثابت اول ب", joinUrl: URL_A, accessNote: NOTE_A, uniqueActiveKey: "2:SKYROOM", createdById: 1, updatedById: 1 });
  put("onlineRoom", { id: 3, classId: 1, platform: "FANOTECH", title: "اتاق فن‌آوا اول الف", joinUrl: URL_F, accessNote: null, uniqueActiveKey: "1:FANOTECH", createdById: 1, updatedById: 1 });
  put("onlineRoom", { id: 4, classId: 1, platform: "OTHER", platformLabel: "گوگل میت", title: "اتاق دیگر اول الف", joinUrl: "https://meet.example.ir/abc-defg", accessNote: null, uniqueActiveKey: "1:OTHER", createdById: 1, updatedById: 1 });
  const valid = { title: "ریاضی", classId: 1, subjectId: 1, teacherId: 1, date: day, startTime: "08:00", endTime: "09:30", platform: "SKYROOM" };
  const seed = (extra: Row) => { const id = (nextId.onlineSession ?? 1000) + 1; put("onlineSession", { id, title: "جلسه", classId: 1, roomId: extra.classId === 2 ? 2 : 1, subjectId: 1, teacherId: 1, platform: "SKYROOM", joinUrl: null, accessNote: null, ...extra }); return id; };
  const mins = (n: number) => new Date(Date.now() + n * 60_000);
  let r: Awaited<ReturnType<typeof call>>;

  // -------------------------------------------------------------------------
  section("0. Pure rules (time zone, link, window)");
  check("08:00 Tehran = 04:30 UTC (2026-11-09)", rules.tehranToUtc("2026-11-09", "08:00").toISOString() === "2026-11-09T04:30:00.000Z");
  check("23:30 Tehran stays the same day in UTC math (20:00Z)", rules.tehranToUtc("2026-11-09", "23:30").toISOString() === "2026-11-09T20:00:00.000Z");
  check("00:15 Tehran = the evening before in UTC (20:45Z)", rules.tehranToUtc("2026-11-09", "00:15").toISOString() === "2026-11-08T20:45:00.000Z");
  check("UTC -> Tehran wall clock round trip", JSON.stringify(rules.toTehran(new Date("2026-11-09T04:30:00Z"))) === JSON.stringify({ date: "2026-11-09", time: "08:00" }));
  check("2026-02-31 is not a real day; 2028-02-29 is", !rules.isRealDate("2026-02-31") && rules.isRealDate("2028-02-29"));
  const bad = ["http://x.ir/r", "ftp://x.ir/r", "javascript:alert(1)", "https://localhost/r", "https://127.0.0.1/r", "https://user:pw@x.ir/r", "https://nodot/r", "not a link", ""];
  check("bad links are refused", bad.every((u) => !rules.checkJoinUrl(u).ok), bad.filter((u) => rules.checkJoinUrl(u).ok).join(" "));
  check("an https link on a real domain is accepted", rules.checkJoinUrl(URL_A).ok === true);
  const t0 = new Date("2026-11-09T04:30:00Z"), t1 = new Date("2026-11-09T06:00:00Z");
  const dec = (now: string, over: Row = {}) => rules.decideJoin({ status: "SCHEDULED", startsAt: t0, endsAt: t1, teacherId: 1, ...over }, new Date(now));
  check("window: closed 16 min before, open 14 min before, open inside, closed at the end", !dec("2026-11-09T04:14:00Z").allowed && dec("2026-11-09T04:16:00Z").allowed && dec("2026-11-09T05:00:00Z").allowed && !dec("2026-11-09T06:00:00Z").allowed);
  check("no teacher / cancelled / completed -> never allowed", !dec("2026-11-09T05:00:00Z", { teacherId: null }).allowed && !dec("2026-11-09T05:00:00Z", { status: "CANCELLED" }).allowed && !dec("2026-11-09T05:00:00Z", { status: "COMPLETED" }).allowed);
  check("phase is computed (UPCOMING / ACTIVE / ENDED), ACTIVE is never a stored status", rules.computePhase({ status: "SCHEDULED", startsAt: t0, endsAt: t1 }, new Date("2026-11-09T05:00:00Z")) === "ACTIVE" && rules.computePhase({ status: "SCHEDULED", startsAt: t0, endsAt: t1 }, new Date("2026-11-09T07:00:00Z")) === "ENDED");
  const grp = PERMISSION_GROUPS.find((g: Row) => g.key === "onlineSessions");
  check("the new permission group exists (3 permissions)", grp?.items.map((i: Row) => i.key).join() === "ONLINE_SESSIONS_VIEW,ONLINE_SESSIONS_CREATE,ONLINE_SESSIONS_EDIT");
  check("CREATE / EDIT bring VIEW with them", parsePermissions(["ONLINE_SESSIONS_EDIT"]).includes("ONLINE_SESSIONS_VIEW"));

  // -------------------------------------------------------------------------
  section("1. Login and role / permission checks (the backend decides)");
  for (const [who, path] of [["no login", "/panel/admin/online-sessions"], ["no login", "/panel/teacher/online-sessions"], ["no login", "/panel/student/online-sessions"]] as const) {
    r = await call("GET", path);
    check(`${who}: GET ${path} -> 401`, r.status === 401, String(r.status));
  }
  r = await call("GET", "/panel/admin/online-sessions", undefined, noPerm);
  check("STAFF without the permission: list -> 403", r.status === 403);
  r = await call("GET", "/panel/admin/online-sessions", undefined, viewOnly);
  check("STAFF with VIEW: list -> 200", r.status === 200);
  r = await call("POST", "/panel/admin/online-sessions", valid, viewOnly);
  check("STAFF with VIEW only: create -> 403", r.status === 403);
  r = await call("POST", "/panel/admin/online-sessions", valid, noPerm);
  check("STAFF without the permission: create -> 403", r.status === 403);
  for (const [who, c] of [["teacher", teacher1], ["student", student1], ["parent", parent]] as const) {
    r = await call("GET", "/panel/admin/online-sessions", undefined, c);
    check(`${who}: admin list -> 403`, r.status === 403);
    r = await call("POST", "/panel/admin/online-sessions", valid, c);
    check(`${who}: admin create -> 403`, r.status === 403);
  }
  r = await call("GET", "/panel/student/online-sessions", undefined, teacher1);
  check("teacher on the student URL -> 403", r.status === 403);
  r = await call("GET", "/panel/teacher/online-sessions", undefined, student1);
  check("student on the teacher URL -> 403", r.status === 403);
  for (const p of ["/panel/student/online-sessions", "/panel/teacher/online-sessions"]) {
    r = await call("GET", p, undefined, parent);
    check(`parent: ${p} -> 403`, r.status === 403);
  }
  r = await call("GET", "/panel/parent/online-sessions", undefined, parent);
  check("parent: there is no parent URL for online classes -> 404", r.status === 404);

  // -------------------------------------------------------------------------
  section("2. Admin creates a session (rules)");
  r = await call("POST", "/panel/admin/online-sessions", valid, admin);
  check("valid session -> 201", r.status === 201, r.text.slice(0, 200));
  const s1 = r.json?.data?.session;
  check("Tehran time is kept (08:00-09:30) and stored as UTC (04:30Z-06:00Z in winter)", s1?.tehran?.startTime === "08:00" && s1?.tehran?.endTime === "09:30" && s1?.tehran?.date === day && s1.startsAt.endsWith("T04:30:00.000Z") && s1.endsAt.endsWith("T06:00:00.000Z"), JSON.stringify(s1?.tehran));
  check("status is SCHEDULED, phase UPCOMING, canJoin false", s1?.status === "SCHEDULED" && s1?.phase === "UPCOMING" && s1?.canJoin === false);
  check("admin details contain the link and the password (needed to edit)", s1?.joinUrl === URL_A && s1?.accessNote === NOTE_A && s1?.createdBy === "مدیر سیستم");
  check("no warning for the first session", Array.isArray(r.json?.data?.warnings) && r.json.data.warnings.length === 0);
  const row1 = tables.onlineSession.find((x) => x.id === s1?.id);
  check("saved in the database with createdById / updatedById", row1?.createdById === 1 && row1?.updatedById === 1 && row1?.status === "SCHEDULED");
  r = await call("POST", "/panel/admin/online-sessions", { ...valid, title: "دومی", classId: 2, teacherId: 1 }, deputy);
  check("STAFF with CREATE + EDIT can schedule; teacher 1 is related to class 2 through its timetable (201)", r.status === 201, r.text.slice(0, 200));
  check("... and (having EDIT) gets the private fields back", r.json?.data?.session?.joinUrl === URL_A && r.json.data.session.privateIncluded === true);
  r = await call("POST", "/panel/admin/online-sessions", { ...valid, title: "سومی", classId: 2, teacherId: 2, startTime: "15:00", endTime: "16:00" }, createOnly);
  check("STAFF with CREATE only can schedule (201) but does NOT get the link / password back", r.status === 201 && r.json.data.session.privateIncluded === false && !/joinUrl|accessNote/.test(r.text) && !r.text.includes(NOTE_A), r.text.slice(0, 200));
  check("... the data itself is saved: attached to the class's room, the session row holds no link", tables.onlineSession.some((x) => x.title === "سومی" && x.roomId === 2 && x.joinUrl === null && x.accessNote === null));

  // A database error must not echo the private link / password to the client or into the log.
  {
    const logged: string[] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => { logged.push(a.map(String).join(" ")); };
    const secretUrl = URL_A;
    r = await call("POST", "/panel/admin/online-sessions", { ...valid, title: "خطا-boom", startTime: "17:00", endTime: "18:00" }, admin);
    console.error = orig;
    check("a database error while saving -> 500 with a plain message", r.status === 500 && r.json?.message === "خطای داخلی سرور", `${r.status} ${r.text.slice(0, 120)}`);
    check("... the answer does not contain the room link or the password (no debug text either)", !r.text.includes("skyroom") && !r.text.includes(NOTE_A) && !r.text.includes("debug"));
    check("... the log was written but does not contain the link or the password", logged.length === 1 && !logged[0].includes("skyroom") && !logged[0].includes(NOTE_A), logged.join(" | ").slice(0, 200));
    r = await call("POST", "/panel/admin/online-sessions", { ...valid, joinUrl: "http://secret-boom.example.ir/room", accessNote: "SECRET-PASS-777" }, admin);
    check("a link sent with a session is refused (400) and the typed link / password are not echoed back", r.status === 400 && !r.text.includes("secret-boom") && !r.text.includes("SECRET-PASS"));
  }

  const refuse = async (name: string, body: Row, status = 400) => { const x = await call("POST", "/panel/admin/online-sessions", body, admin); check(name, x.status === status, `${x.status} ${x.text.slice(0, 160)}`); };
  await refuse("a link / password in the session body is refused (they live in the room) -> 400", { ...valid, joinUrl: "https://www.skyroom.online/x", accessNote: "x" });
  await refuse("end before start -> 400", { ...valid, startTime: "10:00", endTime: "09:00" });
  await refuse("end equal to start -> 400", { ...valid, startTime: "10:00", endTime: "10:00" });
  await refuse("a 2-minute session -> 400", { ...valid, startTime: "10:00", endTime: "10:02" });
  await refuse("teacher missing -> 400", { ...valid, teacherId: undefined });
  await refuse("teacher null -> 400", { ...valid, teacherId: null });
  await refuse("teacher who does not teach this class -> 400", { ...valid, teacherId: 3 });
  await refuse("teacher with a switched-off account -> 400", { ...valid, teacherId: 4 });
  await refuse("unknown teacher -> 400", { ...valid, teacherId: 999 });
  await refuse("unknown class -> 400", { ...valid, classId: 999 });
  await refuse("a platform for which the class has no active room (class 2, OTHER) -> 400", { ...valid, classId: 2, platform: "OTHER" });
  await refuse("unknown platform -> 400", { ...valid, platform: "ZOOM" });
  await refuse("an inactive subject -> 400", { ...valid, subjectId: 2 });
  await refuse("a subject of another grade -> 400", { ...valid, subjectId: 3 });
  await refuse("a day that does not exist -> 400", { ...valid, date: "2026-02-31" });
  await refuse("a session in the past -> 400", { ...valid, date: "2020-01-01" });
  await refuse("an extra field (status) is refused -> 400", { ...valid, status: "COMPLETED" });
  await refuse("a text typed in the time field -> 400", { ...valid, startTime: "8am" });
  r = await call("POST", "/panel/admin/online-sessions", { ...valid, platform: "OTHER", startTime: "11:00", endTime: "12:00", teacherId: 1 }, admin);
  check("platform OTHER: the name comes from the ROOM -> 201 and roomId 4", r.status === 201 && r.json?.data?.session?.platformLabel === "گوگل میت" && r.json.data.session.roomId === 4, r.text.slice(0, 160));
  r = await call("POST", "/panel/admin/online-sessions", { ...valid, platform: "FANOTECH", startTime: "13:00", endTime: "14:00", subjectId: undefined }, admin);
  check("FANOTECH: no label, subject optional -> 201, uses the Fanotech room (3)", r.status === 201 && r.json?.data?.session?.platformLabel === null && r.json.data.session.subject === null && r.json.data.session.roomId === 3);

  section("3. Time conflicts are decided per ROOM (refused); a teacher in two rooms is only a warning")
  r = await call("POST", "/panel/admin/online-sessions", { ...valid, startTime: "09:00", endTime: "10:00" }, admin);
  check("same class + same room, overlapping -> 409 ROOM_OVERLAP, with the other title in the message and no link", r.status === 409 && r.json.code === "ROOM_OVERLAP" && r.text.includes("ریاضی") && !r.text.includes("skyroom") && !r.text.includes(NOTE_A), r.text.slice(0, 250));
  r = await call("POST", "/panel/admin/online-sessions", { ...valid, platform: "FANOTECH", startTime: "08:30", endTime: "09:00" }, admin);
  check("another room (Fanotech) of the same class, same teacher, overlapping time -> 201 + TEACHER_OVERLAP warning only", r.status === 201 && r.json.data.warnings.some((w: Row) => w.type === "TEACHER_OVERLAP") && !r.json.data.warnings.some((w: Row) => w.type === "CLASS_OVERLAP"), r.text.slice(0, 250));
  check("a session of ANOTHER class at the very same time (deputy created it at 08:00-09:30 in its own room) is allowed", tables.onlineSession.some((x) => x.title === "دومی" && x.roomId === 2 && x.startsAt.getTime() === tables.onlineSession.find((y) => y.id === s1.id)!.startsAt.getTime()));
  r = await call("POST", "/panel/admin/online-sessions", { ...valid, startTime: "09:30", endTime: "10:30" }, admin);
  check("starting exactly when another ends is no overlap", r.status === 201 && !r.json.data.warnings.some((w: Row) => w.sessionId === s1.id));

  // -------------------------------------------------------------------------
  section("4. Students: only their class, no secrets, entry window");
  const inWindow = seed({ title: "درحال برگزاری", startsAt: mins(-5), endsAt: mins(40) });
  const soon = seed({ title: "تا ده دقیقه دیگر", startsAt: mins(10), endsAt: mins(70) });
  const farFuture = seed({ title: "فردا", startsAt: mins(24 * 60), endsAt: mins(24 * 60 + 60) });
  const ended = seed({ title: "تمام‌شده", startsAt: mins(-120), endsAt: mins(-60) });
  const cancelled = seed({ title: "لغو", startsAt: mins(-5), endsAt: mins(40), status: "CANCELLED", cancelReason: "بیماری" });
  const noTeacher = seed({ title: "بی‌دبیر", teacherId: null, startsAt: mins(-5), endsAt: mins(40) });
  const otherClass = seed({ title: "کلاس دیگر", classId: 2, teacherId: 2, startsAt: mins(-5), endsAt: mins(40) });
  r = await call("GET", "/panel/student/online-sessions?limit=50", undefined, student1);
  const ids: number[] = (r.json?.data ?? []).map((x: Row) => x.id);
  check("student 1 gets 200 and only sessions of class 1 (none of class 2)", r.status === 200 && ids.length > 0 && (r.json.data as Row[]).every((x) => x.classId === 1) && !ids.includes(otherClass), `${r.status}`);
  check("the list never contains the link, the password or the room id (neither as key nor as text)", !/joinUrl|accessNote|externalRoomId|externalMeta/.test(r.text) && !r.text.includes("skyroom.online") && !r.text.includes(NOTE_A));
  const item = (r.json?.data as Row[]).find((x) => x.id === inWindow);
  check("an ACTIVE session shows phase ACTIVE and canJoin true (computed)", item?.phase === "ACTIVE" && item?.canJoin === true);
  check("a far session shows UPCOMING / canJoin false; an ended one ENDED; a cancelled one CANCELLED with its reason", (r.json.data as Row[]).find((x) => x.id === farFuture)?.phase === "UPCOMING" && (r.json.data as Row[]).find((x) => x.id === ended)?.phase === "ENDED" && (r.json.data as Row[]).find((x) => x.id === cancelled)?.cancelReason === "بیماری");
  r = await call("GET", `/panel/student/online-sessions/${inWindow}`, undefined, student1);
  check("details of an own-class session: 200 and still no secrets", r.status === 200 && !/joinUrl|accessNote/.test(r.text) && !r.text.includes(NOTE_A));
  r = await call("GET", `/panel/student/online-sessions/${otherClass}`, undefined, student1);
  check("details of ANOTHER class: 404", r.status === 404);
  r = await call("GET", `/panel/student/online-sessions/${inWindow}`, undefined, student2);
  check("student 2 (class 2) cannot open a class-1 session: 404", r.status === 404);
  r = await call("GET", `/panel/student/online-sessions/${inWindow}/join`, undefined, student2);
  check("student 2 cannot ENTER a class-1 session: 404", r.status === 404 && !r.text.includes("skyroom"));
  r = await call("GET", "/panel/student/online-sessions", undefined, classless);
  check("a student without a class sees an empty list", r.status === 200 && r.json.data.length === 0);
  r = await call("GET", `/panel/student/online-sessions/${inWindow}/join`, undefined, classless);
  check("a student without a class cannot enter: 404", r.status === 404);
  r = await call("GET", `/panel/student/online-sessions/${inWindow}/join`, undefined, student1);
  check("inside the window the student gets the link and the password (200)", r.status === 200 && r.json.data.joinUrl === URL_A && r.json.data.accessNote === NOTE_A, r.text.slice(0, 200));
  r = await call("GET", `/panel/student/online-sessions/${soon}/join`, undefined, student1);
  check("10 minutes before the start: allowed (the room opens 15 minutes before)", r.status === 200);
  r = await call("GET", `/panel/student/online-sessions/${farFuture}/join`, undefined, student1);
  check("tomorrow's session: 403 JOIN_NOT_YET and no link in the answer", r.status === 403 && r.json.code === "JOIN_NOT_YET" && !r.text.includes("skyroom"));
  r = await call("GET", `/panel/student/online-sessions/${ended}/join`, undefined, student1);
  check("after the end: 403 JOIN_ENDED, no link", r.status === 403 && r.json.code === "JOIN_ENDED" && !r.text.includes("skyroom"));
  r = await call("GET", `/panel/student/online-sessions/${cancelled}/join`, undefined, student1);
  check("cancelled: 403 JOIN_CANCELLED, no link", r.status === 403 && r.json.code === "JOIN_CANCELLED" && !r.text.includes("skyroom"));
  r = await call("GET", `/panel/student/online-sessions/${noTeacher}/join`, undefined, student1);
  check("no teacher: 403 JOIN_NO_TEACHER, no link", r.status === 403 && r.json.code === "JOIN_NO_TEACHER" && !r.text.includes("skyroom"));
  for (const m of ["POST", "PATCH", "DELETE"]) {
    r = await call(m, `/panel/student/online-sessions/${inWindow}`, m === "DELETE" ? undefined : { title: "x" }, student1);
    check(`student cannot ${m} a session (no such route, 404)`, r.status === 404);
  }
  r = await call("POST", `/panel/student/online-sessions/${inWindow}/cancel`, { reason: "هرچه" }, student1);
  check("student cannot cancel (404)", r.status === 404);
  check("the database only ever holds SCHEDULED / CANCELLED / COMPLETED", tables.onlineSession.every((x) => ["SCHEDULED", "CANCELLED", "COMPLETED"].includes(x.status)));

  // -------------------------------------------------------------------------
  section("5. Teachers: only their own sessions");
  r = await call("GET", "/panel/teacher/online-sessions?limit=50", undefined, teacher1);
  check("teacher 1 sees only sessions of teacher 1", r.status === 200 && (r.json.data as Row[]).length > 0 && (r.json.data as Row[]).every((x) => x.teacher?.id === 1) && !(r.json.data as Row[]).some((x) => x.id === otherClass), `${r.status}`);
  check("the teacher list has no link / password either", !/joinUrl|accessNote/.test(r.text) && !r.text.includes(NOTE_A));
  r = await call("GET", `/panel/teacher/online-sessions/${otherClass}`, undefined, teacher1);
  check("teacher 1 cannot open a session of teacher 2: 404", r.status === 404);
  r = await call("GET", `/panel/teacher/online-sessions/${otherClass}/join`, undefined, teacher1);
  check("teacher 1 cannot enter a session of teacher 2: 404", r.status === 404 && !r.text.includes("skyroom"));
  r = await call("GET", `/panel/teacher/online-sessions/${otherClass}/join`, undefined, teacher2);
  check("teacher 2 enters his own session inside the window: 200", r.status === 200 && r.json.data.joinUrl === URL_A);
  r = await call("GET", `/panel/teacher/online-sessions/${farFuture}/join`, undefined, teacher1);
  check("teacher: tomorrow's session -> 403 JOIN_NOT_YET", r.status === 403 && r.json.code === "JOIN_NOT_YET");
  r = await call("GET", "/panel/teacher/online-sessions", undefined, teacher3);
  check("a teacher without sessions: empty list", r.status === 200 && r.json.data.length === 0);
  r = await call("POST", "/panel/teacher/online-sessions", valid, teacher1);
  check("a teacher cannot schedule (no such route, 404)", r.status === 404);
  r = await call("PATCH", `/panel/teacher/online-sessions/${inWindow}`, { title: "x" }, teacher1);
  check("a teacher cannot edit (no such route, 404)", r.status === 404);
  const statusOf = (id: number) => tables.onlineSession.find((x) => x.id === id)!.status;
  for (const [what, id] of [["his own", soon], ["another teacher's", otherClass]] as const) {
    r = await call("POST", `/panel/teacher/online-sessions/${id}/cancel`, { reason: "دلیل کافی" }, teacher1);
    check(`a teacher cannot cancel ${what} session (no such route, 404) and it stays SCHEDULED`, r.status === 404 && statusOf(id) === "SCHEDULED");
  }
  r = await call("POST", `/panel/teacher/online-sessions/${ended}/complete`, undefined, teacher1);
  check("a teacher cannot mark his own session as finished (404); it stays SCHEDULED", r.status === 404 && statusOf(ended) === "SCHEDULED");
  r = await call("DELETE", `/panel/teacher/online-sessions/${soon}`, undefined, teacher1);
  check("a teacher cannot delete a session (404)", r.status === 404);

  section("5b. Cancel / complete are admin-area only");
  r = await call("POST", `/panel/admin/online-sessions/${soon}/cancel`, {}, admin);
  check("cancelling needs a reason -> 400", r.status === 400);
  r = await call("POST", `/panel/admin/online-sessions/${soon}/cancel`, { reason: "بیماری دبیر" }, admin);
  const rowSoon = tables.onlineSession.find((x) => x.id === soon)!;
  check("admin cancels with a reason -> 200; reason, time and user are stored", r.status === 200 && rowSoon.status === "CANCELLED" && rowSoon.cancelReason === "بیماری دبیر" && rowSoon.cancelledAt instanceof Date && rowSoon.updatedById === 1, r.text.slice(0, 200));
  r = await call("POST", `/panel/admin/online-sessions/${soon}/cancel`, { reason: "دوباره" }, admin);
  check("cancelling twice -> 409", r.status === 409);
  r = await call("GET", `/panel/student/online-sessions/${soon}/join`, undefined, student1);
  check("after the cancel the student can no longer enter (403)", r.status === 403 && r.json.code === "JOIN_CANCELLED");
  r = await call("POST", `/panel/admin/online-sessions/${farFuture}/complete`, undefined, admin);
  check("completing a session that has not started -> 400", r.status === 400);
  r = await call("POST", `/panel/admin/online-sessions/${ended}/complete`, undefined, viewOnly);
  check("STAFF with VIEW only cannot complete -> 403", r.status === 403 && statusOf(ended) === "SCHEDULED");
  r = await call("POST", `/panel/admin/online-sessions/${ended}/complete`, undefined, deputy);
  check("STAFF with EDIT marks the ended session as finished -> 200 COMPLETED", r.status === 200 && statusOf(ended) === "COMPLETED");
  r = await call("POST", `/panel/admin/online-sessions/${ended}/complete`, undefined, admin);
  check("completing twice -> 409", r.status === 409);
  r = await call("GET", `/panel/student/online-sessions/${ended}/join`, undefined, student1);
  check("a COMPLETED session cannot be entered (403 JOIN_COMPLETED)", r.status === 403 && r.json.code === "JOIN_COMPLETED");

  // -------------------------------------------------------------------------
  section("6. Admin: edit, cancel, complete, lists");
  const id1 = s1.id;
  r = await call("PATCH", `/panel/admin/online-sessions/${id1}`, {}, admin);
  check("edit with nothing -> 400", r.status === 400);
  r = await call("PATCH", `/panel/admin/online-sessions/${id1}`, { classId: 2 }, admin);
  check("the class of a session cannot be changed -> 400", r.status === 400);
  r = await call("PATCH", `/panel/admin/online-sessions/${id1}`, { title: "ریاضی (اصلاح‌شده)", startTime: "08:15", endTime: "09:20" }, deputy);
  check("edit title / time -> 200", r.status === 200 && r.json.data.session.title === "ریاضی (اصلاح‌شده)" && r.json.data.session.tehran.startTime === "08:15" && r.json.data.session.endsAt.endsWith("T05:50:00.000Z"), r.text.slice(0, 250));
  r = await call("PATCH", `/panel/admin/online-sessions/${id1}`, { accessNote: NOTE_A }, createOnly);
  check("STAFF with CREATE only cannot edit -> 403", r.status === 403);
  check("the editor is stored (updatedById 4)", tables.onlineSession.find((x) => x.id === id1)!.updatedById === 4 && tables.onlineSession.find((x) => x.id === id1)!.createdById === 1);
  r = await call("PATCH", `/panel/admin/online-sessions/${id1}`, { joinUrl: "http://x.ir/r" }, admin);
  check("edit with an http link -> 400", r.status === 400);
  r = await call("PATCH", `/panel/admin/online-sessions/${id1}`, { endTime: "07:00" }, admin);
  check("edit that makes the end earlier than the start -> 400", r.status === 400);
  r = await call("PATCH", `/panel/admin/online-sessions/${id1}`, { teacherId: 3 }, admin);
  check("edit to a teacher who does not teach the class -> 400", r.status === 400);
  r = await call("PATCH", `/panel/admin/online-sessions/${id1}`, { teacherId: null }, admin);
  check("a teacher can never be removed by editing -> 400", r.status === 400);
  r = await call("PATCH", `/panel/admin/online-sessions/${id1}`, { platform: "OTHER" }, admin);
  check("a platform cannot be edited directly (it follows the room) -> 400", r.status === 400);
  r = await call("PATCH", `/panel/admin/online-sessions/${id1}`, { platform: "OTHER", platformLabel: "بلو" }, viewOnly);
  check("STAFF with VIEW only cannot edit -> 403", r.status === 403);
  r = await call("POST", `/panel/admin/online-sessions/${id1}/cancel`, { reason: "x" }, viewOnly);
  check("STAFF with VIEW only cannot cancel -> 403", r.status === 403);
  r = await call("GET", `/panel/admin/online-sessions/${id1}`, undefined, viewOnly);
  check("STAFF with VIEW gets the PUBLIC details only (no link, no password)", r.status === 200 && r.json.data.privateIncluded === false && !/joinUrl|accessNote|externalRoomId/.test(r.text) && !r.text.includes("skyroom") && r.json.data.title === "ریاضی (اصلاح‌شده)");
  r = await call("GET", `/panel/admin/online-sessions/${id1}`, undefined, createOnly);
  check("STAFF with CREATE only gets the public details only", r.status === 200 && r.json.data.privateIncluded === false && !/joinUrl|accessNote/.test(r.text));
  r = await call("GET", `/panel/admin/online-sessions/${id1}`, undefined, deputy);
  check("STAFF with EDIT gets the private details (link + password field) to manage the session", r.status === 200 && r.json.data.privateIncluded === true && r.json.data.joinUrl === URL_A && "accessNote" in r.json.data);
  r = await call("GET", `/panel/admin/online-sessions/${tables.onlineSession.find((x) => x.title === "سومی")!.id}`, undefined, admin);
  check("ADMIN gets everything: link, password, who created it", r.status === 200 && r.json.data.privateIncluded === true && r.json.data.joinUrl === URL_A && r.json.data.accessNote === NOTE_A && r.json.data.createdBy === "فقط ثبت");
  r = await call("GET", `/panel/admin/online-sessions/${id1}`, undefined, noPerm);
  check("STAFF without any permission cannot read the details -> 403", r.status === 403);
  r = await call("GET", "/panel/admin/online-sessions/99999", undefined, admin);
  check("unknown session -> 404", r.status === 404);
  r = await call("POST", `/panel/admin/online-sessions/${id1}/cancel`, { reason: "ab" }, admin);
  check("a too short reason -> 400", r.status === 400);
  r = await call("POST", `/panel/admin/online-sessions/${id1}/cancel`, { reason: "تعطیلی مدرسه" }, admin);
  check("admin cancels with a reason -> 200 CANCELLED (reason stored)", r.status === 200 && r.json.data.status === "CANCELLED" && r.json.data.cancelReason === "تعطیلی مدرسه");
  r = await call("PATCH", `/panel/admin/online-sessions/${id1}`, { title: "دوباره" }, admin);
  check("a cancelled session cannot be edited -> 409 (its data is kept)", r.status === 409);
  r = await call("POST", `/panel/admin/online-sessions/${id1}/complete`, undefined, admin);
  check("a cancelled session cannot be completed -> 409", r.status === 409);
  r = await call("GET", `/panel/admin/online-sessions/${id1}`, undefined, admin);
  check("cancelled data is still readable (history kept)", r.status === 200 && r.json.data.status === "CANCELLED" && r.json.data.title === "ریاضی (اصلاح‌شده)");

  r = await call("GET", "/panel/admin/online-sessions?limit=50", undefined, admin);
  check("admin list: 200, with page info, and still no link / password in it", r.status === 200 && r.json.meta?.total > 5 && !/joinUrl|accessNote/.test(r.text) && !r.text.includes(NOTE_A));
  r = await call("GET", "/panel/admin/online-sessions?status=CANCELLED&limit=50", undefined, admin);
  check("filter by status", r.status === 200 && r.json.data.length >= 2 && r.json.data.every((x: Row) => x.status === "CANCELLED"));
  r = await call("GET", `/panel/admin/online-sessions?from=${day}&to=${day}&limit=50`, undefined, admin);
  check("filter by Tehran day (from / to)", r.status === 200 && r.json.data.length >= 3 && r.json.data.every((x: Row) => x.tehran.date === day), `${r.json?.data?.length}`);
  r = await call("GET", "/panel/admin/online-sessions?from=2026-13-40", undefined, admin);
  check("a bad date filter -> 400", r.status === 400);
  r = await call("GET", "/panel/admin/classes/2/online-sessions?limit=50", undefined, admin);
  check("sessions of class 2", r.status === 200 && r.json.data.length >= 2 && r.json.data.every((x: Row) => x.classId === 2));
  r = await call("GET", "/panel/admin/teachers/2/online-sessions?limit=50", undefined, admin);
  check("sessions of teacher 2", r.status === 200 && r.json.data.length >= 1 && r.json.data.every((x: Row) => x.teacher?.id === 2));
  r = await call("GET", "/panel/admin/students/2/online-sessions?limit=50", undefined, admin);
  check("sessions of student 2 = the sessions of his class 2", r.status === 200 && r.json.data.length >= 2 && r.json.data.every((x: Row) => x.classId === 2) && !/joinUrl|accessNote/.test(r.text));
  for (const p of ["/panel/admin/classes/999/online-sessions", "/panel/admin/teachers/999/online-sessions", "/panel/admin/students/999/online-sessions"]) {
    r = await call("GET", p, undefined, admin);
    check(`unknown id: ${p} -> 404`, r.status === 404);
  }
  r = await call("GET", "/panel/admin/students/2/online-sessions", undefined, noPerm);
  check("STAFF without the permission cannot read the student's sessions -> 403", r.status === 403);
  const sess = tables.onlineSession.find((x) => x.status === "SCHEDULED" && x.startsAt > new Date() && x.id !== farFuture)!;
  r = await call("POST", `/panel/admin/online-sessions/${sess.id}/complete`, undefined, admin);
  check("admin: completing a future session -> 400", r.status === 400);

  r = await call("GET", "/panel/admin/permissions", undefined, admin);
  check("the permission screen list now contains «کلاس‌های آنلاین»", r.status === 200 && r.json.data.some((g: Row) => g.key === "onlineSessions"));

  // -------------------------------------------------------------------------
  section("7. Fixed rooms: permissions, privacy, one ACTIVE room per class + platform");
  const roomBody = { classId: 2, platform: "FANOTECH", title: "اتاق فن‌آوا اول ب", joinUrl: "https://class.fanotech.ir/r/room-b", accessNote: "رمز-۹۹" };
  const leakRoom = (t: string) => /joinUrl|accessNote|room-b|رمز-۹۹/.test(t);
  r = await call("POST", "/panel/admin/online-rooms", roomBody, viewOnly);
  check("STAFF with VIEW only cannot create a room -> 403", r.status === 403);
  r = await call("POST", "/panel/admin/online-rooms", roomBody, noPerm);
  check("STAFF without permission cannot create a room -> 403", r.status === 403);
  for (const [who, c] of [["teacher", teacher1], ["student", student1], ["parent", parent]] as const) {
    r = await call("POST", "/panel/admin/online-rooms", roomBody, c);
    check(`${who} cannot create a room -> 403`, r.status === 403);
    r = await call("GET", "/panel/admin/online-rooms", undefined, c);
    check(`${who} cannot list rooms -> 403`, r.status === 403);
    r = await call("GET", `/panel/${who}/online-rooms`, undefined, c);
    check(`${who}: no room URL in his own area -> 404 / 403`, r.status === 404 || r.status === 403);
  }
  r = await call("POST", "/panel/admin/online-rooms", roomBody, admin);
  const room5 = r.json?.data?.id as number;
  check("ADMIN creates a room -> 201 with link, note and privateIncluded", r.status === 201 && r.json.data.joinUrl === roomBody.joinUrl && r.json.data.accessNote === roomBody.accessNote && r.json.data.privateIncluded === true && r.json.data.isActive === true, r.text.slice(0, 200));
  check("DB: unique_active_key = '2:FANOTECH', createdById 1", tables.onlineRoom.find((x) => x.id === room5)?.uniqueActiveKey === "2:FANOTECH" && tables.onlineRoom.find((x) => x.id === room5)?.createdById === 1);
  r = await call("POST", "/panel/admin/online-rooms", { ...roomBody, title: "اتاق تکراری" }, admin);
  check("a SECOND active room for the same class + platform -> 409 (unique key), nothing added", r.status === 409 && tables.onlineRoom.filter((x) => x.classId === 2 && x.platform === "FANOTECH" && x.isActive).length === 1, r.text.slice(0, 160));
  r = await call("POST", "/panel/admin/online-rooms", { classId: 2, platform: "OTHER", platformLabel: "بیگ‌بلوباتن", title: "اتاق ثبت‌شده", joinUrl: "https://bbb.example.ir/xyz", accessNote: "پسورد-بی‌بی‌بی" }, createOnly);
  check("STAFF with CREATE only creates a room (201) but gets NO link / note back", r.status === 201 && r.json.data.privateIncluded === false && !/joinUrl|accessNote|bbb\.example|پسورد-بی‌بی‌بی/.test(r.text));
  check("... saved in full", tables.onlineRoom.some((x) => x.classId === 2 && x.platform === "OTHER" && x.joinUrl === "https://bbb.example.ir/xyz" && x.accessNote === "پسورد-بی‌بی‌بی" && x.platformLabel === "بیگ‌بلوباتن"));
  const refuseRoom = async (name: string, body: Row) => { const x = await call("POST", "/panel/admin/online-rooms", body, admin); check(name, x.status === 400 && !x.text.includes("secret-bad"), `${x.status} ${x.text.slice(0, 140)}`); };
  await refuseRoom("room: http link -> 400 (and not echoed)", { ...roomBody, platform: "SKYROOM", joinUrl: "http://secret-bad.example.ir/x" });
  await refuseRoom("room: javascript: link -> 400", { ...roomBody, platform: "SKYROOM", joinUrl: "javascript:alert(1)" });
  await refuseRoom("room: IP address link -> 400", { ...roomBody, platform: "SKYROOM", joinUrl: "https://10.0.0.5/x" });
  await refuseRoom("room: OTHER without a name -> 400", { ...roomBody, platform: "OTHER", platformLabel: undefined });
  await refuseRoom("room: unknown platform -> 400", { ...roomBody, platform: "ZOOM" });
  await refuseRoom("room: unknown class -> 400", { ...roomBody, classId: 999, platform: "SKYROOM" });
  await refuseRoom("room: extra field (isActive / uniqueActiveKey) -> 400", { ...roomBody, platform: "SKYROOM", uniqueActiveKey: "x" });
  r = await call("GET", "/panel/admin/online-rooms?limit=3&page=2", undefined, viewOnly);
  check("list (VIEW): 200, paged with meta, NO link / note", r.status === 200 && r.json.meta.page === 2 && r.json.meta.limit === 3 && r.json.meta.total >= 6 && r.json.data.length === 3 && !leakRoom(r.text) && !/skyroom\.online|fanotech\.ir|meet\.example|bbb\.example/.test(r.text), r.text.slice(0, 150));
  r = await call("GET", "/panel/admin/online-rooms?classId=1&isActive=true&platform=FANOTECH", undefined, viewOnly);
  check("list filters (class, active, platform)", r.status === 200 && r.json.data.length === 1 && r.json.data[0].id === 3);
  r = await call("GET", "/panel/admin/online-rooms?limit=500", undefined, viewOnly);
  check("limit above the cap -> 400 (never an unbounded list)", r.status === 400);
  r = await call("GET", `/panel/admin/online-rooms/${room5}`, undefined, viewOnly);
  check("details (VIEW): public only", r.status === 200 && r.json.data.privateIncluded === false && !leakRoom(r.text));
  r = await call("GET", `/panel/admin/online-rooms/${room5}`, undefined, deputy);
  check("details (EDIT): link + note", r.status === 200 && r.json.data.joinUrl === roomBody.joinUrl && r.json.data.accessNote === roomBody.accessNote);
  r = await call("GET", `/panel/admin/online-rooms/${room5}`, undefined, admin);
  check("details (ADMIN): link + note + who created it", r.status === 200 && r.json.data.createdBy === "مدیر سیستم" && r.json.data.joinUrl === roomBody.joinUrl);
  r = await call("GET", "/panel/admin/online-rooms/99999", undefined, admin);
  check("unknown room -> 404", r.status === 404);
  r = await call("GET", "/panel/admin/classes/1/online-rooms/active", undefined, viewOnly);
  check("active rooms of class 1 (VIEW): three (Skyroom, Fanotech, Other), no secrets", r.status === 200 && r.json.data.length === 3 && !/joinUrl|accessNote|skyroom\.online|fanotech\.ir/.test(r.text), r.text.slice(0, 150));
  r = await call("GET", "/panel/admin/classes/1/online-rooms/active", undefined, deputy);
  check("active rooms of class 1 (EDIT): with links", r.status === 200 && r.json.data.every((x: Row) => typeof x.joinUrl === "string"));
  r = await call("GET", "/panel/admin/classes/999/online-rooms/active", undefined, admin);
  check("active rooms of an unknown class -> 404", r.status === 404);

  // edit: the link lives in the room, so one edit reaches every session that uses it
  r = await call("PATCH", `/panel/admin/online-rooms/${room5}`, { title: "نو" }, viewOnly);
  check("STAFF with VIEW cannot edit a room -> 403", r.status === 403);
  r = await call("PATCH", `/panel/admin/online-rooms/${room5}`, { title: "نو" }, createOnly);
  check("STAFF with CREATE only cannot edit a room -> 403", r.status === 403);
  r = await call("PATCH", `/panel/admin/online-rooms/${room5}`, {}, admin);
  check("edit with nothing -> 400", r.status === 400);
  r = await call("PATCH", `/panel/admin/online-rooms/${room5}`, { platform: "SKYROOM" }, admin);
  check("the platform of a room cannot change -> 400", r.status === 400);
  r = await call("PATCH", `/panel/admin/online-rooms/${room5}`, { classId: 1 }, admin);
  check("the class of a room cannot change -> 400", r.status === 400);
  r = await call("PATCH", `/panel/admin/online-rooms/${room5}`, { platformLabel: "x یک" }, admin);
  check("a platform label only for OTHER rooms -> 400", r.status === 400);
  r = await call("PATCH", `/panel/admin/online-rooms/${room5}`, { joinUrl: "http://x.ir/r" }, admin);
  check("edit with an http link -> 400", r.status === 400);
  const NEW_URL = "https://www.skyroom.online/ch/demo/room-a-new";
  r = await call("PATCH", "/panel/admin/online-rooms/1", { joinUrl: NEW_URL, title: "اتاق ثابت اول الف (نو)" }, deputy);
  check("STAFF with EDIT edits the room link -> 200, editor stored", r.status === 200 && r.json.data.joinUrl === NEW_URL && tables.onlineRoom.find((x) => x.id === 1)?.updatedById === 4, r.text.slice(0, 160));
  r = await call("GET", `/panel/student/online-sessions/${inWindow}/join`, undefined, student1);
  check("the open session now enters through the NEW link (one room edit reaches all its sessions)", r.status === 200 && r.json.data.joinUrl === NEW_URL, r.text.slice(0, 160));

  // switching off / on
  r = await call("POST", "/panel/admin/online-rooms/1/deactivate", {}, viewOnly);
  check("STAFF with VIEW cannot switch a room off -> 403", r.status === 403);
  r = await call("POST", "/panel/admin/online-rooms/1/deactivate", {}, admin);
  check("room 1 still has sessions to come -> 409 ROOM_HAS_UPCOMING, still active", r.status === 409 && r.json.code === "ROOM_HAS_UPCOMING" && tables.onlineRoom.find((x) => x.id === 1)?.isActive === true, r.text.slice(0, 160));
  r = await call("POST", "/panel/admin/online-rooms/1/deactivate", { confirmUpcoming: true }, admin);
  check("confirmed -> 200 inactive; unique key is freed (NULL)", r.status === 200 && r.json.data.isActive === false && tables.onlineRoom.find((x) => x.id === 1)?.uniqueActiveKey === null);
  r = await call("POST", "/panel/admin/online-rooms/1/deactivate", {}, admin);
  check("deactivating an inactive room -> 409", r.status === 409);
  r = await call("GET", `/panel/student/online-sessions/${inWindow}/join`, undefined, student1);
  check("entering a session of an inactive room: 403 JOIN_ROOM_INACTIVE, no link", r.status === 403 && r.json.code === "JOIN_ROOM_INACTIVE" && !r.text.includes("skyroom"), r.text.slice(0, 160));
  r = await call("POST", "/panel/admin/online-sessions", { ...valid, startTime: "20:00", endTime: "21:00" }, admin);
  check("a new session cannot be scheduled while the class has no active Skyroom room -> 400", r.status === 400);
  r = await call("POST", "/panel/admin/online-sessions", { ...valid, platform: undefined, roomId: 1, startTime: "20:00", endTime: "21:00" }, admin);
  check("... nor by roomId of the inactive room -> 400 / 409", r.status === 400 || r.status === 409);
  r = await call("POST", "/panel/admin/online-rooms", { classId: 1, platform: "SKYROOM", title: "اتاق تازه", joinUrl: "https://www.skyroom.online/ch/demo/new-one" }, admin);
  const room6 = r.json?.data?.id as number;
  check("a NEW active room for class 1 + Skyroom is now allowed -> 201", r.status === 201 && !!room6);
  r = await call("POST", "/panel/admin/online-rooms/1/activate", undefined, admin);
  check("re-activating the old room while the new one is active -> 409 (unique key)", r.status === 409 && tables.onlineRoom.find((x) => x.id === 1)?.isActive === false, r.text.slice(0, 160));
  r = await call("POST", "/panel/admin/online-rooms/1/activate", undefined, viewOnly);
  check("STAFF with VIEW cannot activate -> 403", r.status === 403);
  r = await call("POST", `/panel/admin/online-rooms/${room6}/deactivate`, {}, admin);
  r = await call("POST", "/panel/admin/online-rooms/1/activate", undefined, admin);
  check("after the new room is off, the old one can be activated again -> 200", r.status === 200 && r.json.data.isActive === true && tables.onlineRoom.find((x) => x.id === 1)?.uniqueActiveKey === "1:SKYROOM");
  r = await call("POST", "/panel/admin/online-rooms/1/activate", undefined, admin);
  check("activating an active room -> 409", r.status === 409);
  check("history: the sessions of room 1 are all still in the database", tables.onlineSession.filter((x) => x.roomId === 1).length >= 6);

  // concurrency (the fake emulates the unique key and the per-room row lock)
  section("7b. Same-moment requests");
  const same = Array.from({ length: 12 }, () => call("POST", "/panel/admin/online-sessions", { ...valid, title: "هم‌زمان", classId: 2, teacherId: 2, startTime: "21:00", endTime: "22:00" }, admin));
  const res = await Promise.all(same);
  check("12 identical requests for one room + slot at once: exactly one 201, the rest 409 ROOM_OVERLAP", res.filter((x) => x.status === 201).length === 1 && res.filter((x) => x.status === 409 && x.json.code === "ROOM_OVERLAP").length === 11, res.map((x) => x.status).join());
  check("... exactly one row in the database", tables.onlineSession.filter((x) => x.title === "هم‌زمان").length === 1);
  const rooms12 = await Promise.all(Array.from({ length: 12 }, () => call("POST", "/panel/admin/online-rooms", { classId: 2, platform: "SKYROOM", title: "رقابت", joinUrl: "https://www.skyroom.online/ch/x/race" }, admin)));
  check("12 requests to create the same (class, platform) room: exactly one 201 or 409 (class 2 already has one) - never two active", tables.onlineRoom.filter((x) => x.classId === 2 && x.platform === "SKYROOM" && x.isActive).length === 1 && rooms12.every((x) => x.status === 409), rooms12.map((x) => x.status).join());
  for (let i = 0; i < 30; i++) { put("schoolClass", { id: 100 + i, name: "کلاس " + i, gradeLevel: 1, homeroomTeacherId: 1 }); put("onlineRoom", { id: 100 + i, classId: 100 + i, platform: "SKYROOM", title: "اتاق " + i, joinUrl: URL_A, uniqueActiveKey: `${100 + i}:SKYROOM` }); }
  const parallel = await Promise.all(Array.from({ length: 30 }, (_, i) => call("POST", "/panel/admin/online-sessions", { ...valid, title: "موازی", classId: 100 + i, teacherId: 1, startTime: "06:00", endTime: "07:00" }, admin)));
  check("30 classes, 30 independent rooms, the same time: all 201 (no school-wide limit; only teacher warnings)", parallel.every((x) => x.status === 201), parallel.map((x) => x.status).join());
  const rr = await Promise.all([
    call("POST", "/panel/admin/online-sessions", { ...valid, title: "رقابت۱", classId: 100, teacherId: 1, startTime: "12:00", endTime: "13:00" }, admin),
    call("POST", "/panel/admin/online-rooms/100/deactivate", {}, admin),
  ]);
  const inRoom = tables.onlineSession.filter((x) => x.title === "رقابت۱").length;
  check("'schedule' and 'switch off' at the same moment: one of the two wins, never both (a switched-off room never gets an unconfirmed session)", !(rr[0].status === 201 && rr[1].status === 200), rr.map((x) => x.status).join());

  r = await call("GET", "/panel/admin/online-sessions?roomId=1&limit=50", undefined, admin);
  check("sessions filtered by roomId", r.status === 200 && r.json.data.length >= 3 && r.json.data.every((x: Row) => x.roomId === 1));
  r = await call("GET", "/panel/admin/online-sessions?subjectId=1&limit=50", undefined, admin);
  check("sessions filtered by subjectId", r.status === 200 && r.json.data.length >= 1 && r.json.data.every((x: Row) => x.subject?.id === 1));

  server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
