/**
 * Offline test of the admin area: staff accounts, temporary passwords, permissions, "my account".
 * NO database and NO running server needed: MySQL is replaced by a small in-memory fake (unique indexes give
 * P2002 errors, a failed transaction is undone). The real Express app, the real middleware and the real services run.
 *
 * Run:  npm run staff:test
 *
 * What it can NOT prove: real MySQL behaviour. For that run `npm run api:test` against the real server.
 */
import "dotenv/config";
import { PERMISSIONS } from "../utils/permissions";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import type { AddressInfo } from "net";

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
const tables: Record<string, Row[]> = { user: [], teacher: [], parent: [], student: [], enrollment: [], contactMessage: [], schoolClass: [], news: [], event: [], parentStudent: [] };
const nextId: Record<string, number> = {};
const uniques: Record<string, string[]> = { user: ["phone"], teacher: ["userId"], parent: ["phone", "userId"], student: ["nationalCode", "studentCode", "userId"] };
const fault = { teacherCreate: false };

const unique = (target: string[]) => new Prisma.PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "test", meta: { target } });
const tick = () => new Promise<void>((r) => setImmediate(r));

function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (cond === undefined) return true;
    if (key === "OR") return (cond as Row[]).some((c) => matches(row, c));
    if (key === "AND") return (cond as Row[]).every((c) => matches(row, c));
    const v = row[key];
    if (cond !== null && typeof cond === "object" && !(cond instanceof Date)) {
      if ("in" in cond) return cond.in.includes(v);
      if ("contains" in cond) return typeof v === "string" && v.includes(cond.contains);
      if ("gte" in cond) return v >= cond.gte;
      if ("not" in cond) return v !== cond.not;
      return true;
    }
    return v === cond;
  });
}

/** relations: how `include` / `select` of a nested name finds its rows */
const relations: Record<string, Record<string, (r: Row) => Row | Row[] | null>> = {
  user: {
    student: (u) => tables.student.find((s) => s.userId === u.id) ?? null,
    teacher: (u) => tables.teacher.find((t) => t.userId === u.id) ?? null,
    parent: (u) => tables.parent.find((p) => p.userId === u.id) ?? null,
  },
  student: { class: (s) => tables.schoolClass.find((c) => c.id === s.classId) ?? null },
  teacher: { user: (t) => tables.user.find((u) => u.id === t.userId) ?? null },
  parent: {
    user: (p) => tables.parent && (tables.user.find((u) => u.id === p.userId) ?? null),
    children: (p) => tables.parentStudent.filter((l) => l.parentId === p.id).map((l) => ({ ...l, student: tables.student.find((s) => s.id === l.studentId) })),
  },
};
const relatedTable: Record<string, string> = { student: "student", teacher: "teacher", parent: "parent", user: "user", class: "schoolClass" };

function shape(table: string, row: Row, opts: Row = {}): Row {
  const rel = (key: string, sub: Row | true) => {
    const found = relations[table]?.[key]?.(row) ?? null;
    if (sub === true || found === null) return found;
    const t = relatedTable[key] ?? "";
    return Array.isArray(found) ? found.map((f) => shapeSelect(t, f, sub)) : shapeSelect(t, found, sub);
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
function shapeSelect(table: string, row: Row, sub: Row) {
  const inner = sub.select ? sub : { select: sub };
  return shape(table, row, inner);
}

const DEFAULTS: Record<string, () => Row> = {
  user: () => ({ isActive: true, phone: null, mustChangePassword: false, passwordChangedAt: null, permissions: null, position: null, createdAt: new Date(), updatedAt: new Date() }),
  teacher: () => ({ isActive: true, userId: null, sortOrder: 0, createdAt: new Date() }),
  parent: () => ({ userId: null, createdAt: new Date() }),
};

function delegate(table: string) {
  const rows = () => tables[table];
  const checkUnique = (data: Row, selfId?: number) => {
    for (const f of uniques[table] ?? []) {
      if (data[f] !== null && data[f] !== undefined && rows().some((r) => r.id !== selfId && r[f] === data[f])) throw unique([f]);
    }
  };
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
      if (table === "teacher" && fault.teacherCreate) throw new Error("simulated failure while creating the teacher");
      checkUnique(data);
      nextId[table] = (nextId[table] ?? 1000) + 1;
      const row = { id: nextId[table], ...(DEFAULTS[table]?.() ?? {}), ...data };
      rows().push(row);
      return shape(table, row, opts);
    },
    update: async ({ where, data, ...opts }: Row) => {
      await tick();
      const r = one(where);
      if (!r) throw new Prisma.PrismaClientKnownRequestError("not found", { code: "P2025", clientVersion: "test" });
      const merged = { ...r, ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)) };
      checkUnique(merged, r.id);
      Object.assign(r, merged, { updatedAt: new Date() });
      return shape(table, r, opts);
    },
    updateMany: async ({ where, data }: Row) => {
      await tick();
      const list = rows().filter((r) => matches(r, where));
      list.forEach((r) => Object.assign(r, data));
      return { count: list.length };
    },
  };
}

const client: Row = Object.fromEntries(Object.keys(tables).map((t) => [t, delegate(t)]));
client.$transaction = async (arg: any) => {
  if (Array.isArray(arg)) return Promise.all(arg);
  // snapshot every row (same row objects are kept, so references held by the test stay valid)
  const snapshot = Object.fromEntries(Object.keys(tables).map((k) => [k, tables[k].map((r) => [r, { ...r }] as [Row, Row])]));
  try { return await arg(client); } catch (e) {
    for (const k of Object.keys(tables)) {
      tables[k].length = 0;
      for (const [r, copy] of snapshot[k]) { Object.keys(r).forEach((key) => delete r[key]); Object.assign(r, copy); tables[k].push(r); }
    }
    throw e;
  }
};

// ---------------------------------------------------------------------------
async function main() {
  const prismaPath = require.resolve("../config/prisma");
  require.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: { prisma: client } } as unknown as NodeModule;
  const { default: app } = require("../app");

  const hash = (p: string) => bcrypt.hashSync(p, 4);
  const put = (table: string, row: Row) => { nextId[table] = Math.max(nextId[table] ?? 0, row.id); tables[table].push({ ...(DEFAULTS[table]?.() ?? {}), ...row }); };

  // seed: admin, demo teacher (with Teacher row), a teacher WITHOUT an account, a parent, a student
  put("user", { id: 1, phone: "09120000001", passwordHash: hash("Admin@12345"), role: "ADMIN", firstName: "مدیر", lastName: "سیستم" });
  put("user", { id: 2, phone: "09120000002", passwordHash: hash("Teacher@12345"), role: "TEACHER", firstName: "محمد", lastName: "احمدی" });
  put("teacher", { id: 1, userId: 2, firstName: "محمد", lastName: "احمدی", position: "معلم ششم", subject: "ریاضی", degree: "ارشد" });
  put("teacher", { id: 2, userId: null, firstName: "زهرا", lastName: "کریمی", position: "معلم اول", subject: "فارسی", degree: "کارشناسی" });
  put("user", { id: 3, phone: "09121234567", passwordHash: hash("Parent@12345"), role: "PARENT", firstName: "حسن", lastName: "رضایی" });
  put("parent", { id: 1, userId: 3, firstName: "حسن", lastName: "رضایی", phone: "09121234567" });
  put("user", { id: 4, phone: null, passwordHash: hash("Student@12345"), role: "STUDENT", firstName: "علی", lastName: "رضایی" });
  put("student", { id: 1, userId: 4, firstName: "علی", lastName: "رضایی", studentCode: "1405-6-001", nationalCode: "0013542419", gradeLevel: 6, isActive: true, entryYear: 1405, entryGrade: 6, entrySequence: 1 });
  put("parentStudent", { parentId: 1, studentId: 1, relationship: "FATHER" });
  for (let i = 1; i <= 3; i++) put("contactMessage", { id: i, name: "م" + i, email: "a@b.c", subject: "s", message: "m", isRead: i === 3, createdAt: new Date() });
  put("enrollment", { id: 1, status: "PENDING", nationalCode: "1111111111", firstName: "ا", lastName: "ب", createdAt: new Date() });
  put("enrollment", { id: 2, status: "PENDING", nationalCode: "2222222222", firstName: "ا", lastName: "ب", createdAt: new Date() });
  put("enrollment", { id: 3, status: "REJECTED", nationalCode: "3333333333", firstName: "ا", lastName: "ب", createdAt: new Date() });

  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  const allText: string[] = [];
  async function call(method: string, path: string, body?: unknown, cookie?: string) {
    const res = await fetch(base + path, { method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await res.text();
    allText.push(text);
    let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json, text, cookie: res.headers.getSetCookie?.()[0]?.split(";")[0] as string | undefined };
  }
  const login = async (identifier: string, password: string) => call("POST", "/auth/login", { identifier, password });

  // ---------------------------------------------------------------------------
  section("1. Admin: login and a dashboard that comes from the database");
  let r = await login("09120000001", "Admin@12345");
  check("admin logs in with mobile + password", r.status === 200 && r.json?.data?.user?.role === "ADMIN");
  check("the answer lists ALL permissions for the admin and no password hash", r.json?.data?.user?.permissions?.length === PERMISSIONS.length && PERMISSIONS.length > 30 && !/"passwordHash"/.test(r.text));
  const admin = r.cookie!;
  r = await call("GET", "/panel/admin/stats", undefined, admin);
  const st = r.json?.data;
  check("stats are real counts: pending enrollments 2, unread messages 2, students 1, parents 1, teachers 2", st?.pendingEnrollments === 2 && st?.unreadMessages === 2 && st?.students === 1 && st?.parents === 1 && st?.teachers === 2, JSON.stringify(st));
  check("without login the dashboard is closed (401)", (await call("GET", "/panel/admin/stats")).status === 401);

  // ---------------------------------------------------------------------------
  section("2. Admin creates a staff account with a temporary password");
  const body = { firstName: "علی", lastName: "رضایی", phone: "۰۹۱۲ ۱۱۱ ۲۲۲۲", position: "معاون آموزشی", role: "STAFF", permissions: ["MESSAGES_VIEW"] };
  r = await call("POST", "/panel/admin/staff", body, admin);
  const created = r.json?.data;
  check("201, the account and the one-time credentials", r.status === 201 && created?.user?.phone === "09121112222" && created?.credentials?.phone === "09121112222" && created?.credentials?.temporaryPassword?.length === 10, `status ${r.status} ${r.text.slice(0, 150)}`);
  const temp1 = created.credentials.temporaryPassword as string;
  const staff1 = tables.user.find((u) => u.phone === "09121112222")!;
  check("DB: role STAFF, bcrypt hash only, mustChangePassword = true, permissions saved", staff1.role === "STAFF" && staff1.passwordHash.startsWith("$2") && bcrypt.compareSync(temp1, staff1.passwordHash) && staff1.mustChangePassword === true && JSON.stringify(staff1.permissions) === '["MESSAGES_VIEW"]');
  check("DB: the plain password is nowhere in the database", !JSON.stringify(tables).includes(temp1));
  check("the answer has no password hash", !/passwordHash|\$2[aby]\$/.test(r.text));
  r = await call("GET", "/panel/admin/staff", undefined, admin);
  check("the list never contains the temporary password (it cannot be fetched again)", r.status === 200 && !r.text.includes(temp1) && r.json.data.some((x: Row) => x.userId === staff1.id && x.position === "معاون آموزشی" && x.isActive === true));
  check("the list shows the teacher WITHOUT an account too (hasAccount false)", r.json.data.some((x: Row) => x.teacherId === 2 && x.hasAccount === false && x.phone === null));
  check("the list does not contain admin / parent / student accounts", r.json.data.every((x: Row) => ["STAFF", "TEACHER"].includes(x.role)) && !r.json.data.some((x: Row) => x.userId === 1 || x.userId === 3 || x.userId === 4));
  r = await call("POST", "/panel/admin/staff", { ...body, firstName: "x" }, admin);
  check("invalid data -> 400 with Persian messages", r.status === 400 && r.json?.errors?.length > 0);
  r = await call("POST", "/panel/admin/staff", { ...body, phone: "09121112222" }, admin);
  check("the same mobile number again -> 409", r.status === 409);
  r = await call("POST", "/panel/admin/staff", { ...body, phone: "09120000001" }, admin);
  check("the admin's number -> 409", r.status === 409);
  r = await call("POST", "/panel/admin/staff", { ...body, phone: "09121234567" }, admin);
  check("a parent's number -> 409", r.status === 409);
  r = await call("POST", "/panel/admin/staff", { ...body, phone: "09125550000", role: "ADMIN" }, admin);
  check("role ADMIN cannot be created from this form (400)", r.status === 400);
  r = await call("POST", "/panel/admin/staff", { ...body, phone: "09125550000", permissions: ["DO_ANYTHING"] }, admin);
  check("an unknown permission name -> 400", r.status === 400);
  r = await call("POST", "/panel/admin/staff", { ...body, phone: "09125550000", role: "TEACHER", nationalCode: "0010000011", permissions: ["MESSAGES_VIEW"] }, admin);
  check("a teacher cannot get admin permissions (400)", r.status === 400);

  // ---------------------------------------------------------------------------
  section("3. The staff member: first login, forced change, new password");
  r = await login("09121112222", temp1);
  check("login with mobile + temporary password works; he must change it", r.status === 200 && r.json?.data?.user?.role === "STAFF" && r.json?.data?.user?.mustChangePassword === true && r.json?.data?.user?.permissions?.join() === "MESSAGES_VIEW");
  const tmpCookie = r.cookie!;
  r = await call("GET", "/panel/admin/stats", undefined, tmpCookie);
  check("until he changes it everything is blocked (403 PASSWORD_CHANGE_REQUIRED)", r.status === 403 && r.json?.code === "PASSWORD_CHANGE_REQUIRED");
  r = await call("POST", "/auth/change-password", { currentPassword: temp1, newPassword: "Staff-Own-77", confirmPassword: "Staff-Own-77" }, tmpCookie);
  check("change password -> 200, new cookie", r.status === 200 && Boolean(r.cookie) && r.json?.data?.user?.mustChangePassword === false);
  const s1Own = r.cookie!;
  check("DB: flag cleared, change time saved, only the new hash", staff1.mustChangePassword === false && staff1.passwordChangedAt instanceof Date && bcrypt.compareSync("Staff-Own-77", staff1.passwordHash));
  r = await call("GET", "/panel/admin/stats", undefined, tmpCookie);
  check("the old token is dead (401)", r.status === 401);
  check("the temporary password no longer works (401)", (await login("09121112222", temp1)).status === 401);
  r = await login("09121112222", "Staff-Own-77");
  check("the new password works", r.status === 200 && r.json?.data?.user?.mustChangePassword === false);
  const s1 = r.cookie!;

  // ---------------------------------------------------------------------------
  section("4. Permissions: a user with ONLY VIEW_MESSAGES");
  r = await call("GET", "/contact", undefined, s1);
  check("can read the messages (200)", r.status === 200 && r.json?.data?.messages?.length === 3);
  r = await call("PATCH", "/contact/1/read", { isRead: true }, s1);
  check("cannot change messages: 403", r.status === 403);
  r = await call("GET", "/enrollments", undefined, s1);
  check("cannot see enrollments: 403", r.status === 403);
  r = await call("PATCH", "/enrollments/1/status", { status: "REJECTED" }, s1);
  check("cannot manage enrollments by calling the API directly: 403 (and nothing changed)", r.status === 403 && tables.enrollment[0].status === "PENDING");
  r = await call("GET", "/panel/admin/classes", undefined, s1);
  check("cannot use the enrollment helper data: 403", r.status === 403);
  r = await call("GET", "/panel/admin/staff", undefined, s1);
  check("cannot list the staff: 403", r.status === 403);
  r = await call("POST", "/panel/admin/staff", { ...body, phone: "09125551111" }, s1);
  check("cannot create staff by calling the API directly: 403 (and nothing created)", r.status === 403 && !tables.user.some((u) => u.phone === "09125551111"));
  check("cannot see the students list: 403", (await call("GET", "/panel/admin/students", undefined, s1)).status === 403);
  check("cannot see the parents list: 403", (await call("GET", "/panel/admin/parents", undefined, s1)).status === 403);
  check("cannot use the admin-only news area: 403", (await call("GET", "/news/admin/all", undefined, s1)).status === 403);
  r = await call("GET", "/panel/admin/stats", undefined, s1);
  check("dashboard: only what he may see (messages), the rest is null", r.status === 200 && r.json.data.unreadMessages === 2 && r.json.data.pendingEnrollments === null && r.json.data.students === null && r.json.data.parents === null && r.json.data.publishedNews === null);
  check("the panels of other roles are closed to him (403)", (await call("GET", "/panel/teacher/classes", undefined, s1)).status === 403 && (await call("GET", "/panel/student/overview", undefined, s1)).status === 403 && (await call("GET", "/panel/parent/children", undefined, s1)).status === 403);

  // ---------------------------------------------------------------------------
  section("5. Nobody can give himself more power");
  for (const [label, payload] of [["role", { role: "ADMIN" }], ["permissions", { permissions: ["MANAGE_STAFF"] }], ["isActive", { isActive: true }], ["passwordHash", { passwordHash: "x" }], ["mustChangePassword", { mustChangePassword: false }]] as const) {
    r = await call("PATCH", "/auth/profile", { firstName: "علی", ...payload }, s1);
    check(`PATCH /auth/profile with "${label}" is refused (400)`, r.status === 400);
  }
  check("... and the database row is unchanged", staff1.role === "STAFF" && JSON.stringify(staff1.permissions) === '["MESSAGES_VIEW"]' && staff1.isActive === true);
  r = await call("PATCH", `/panel/admin/staff/${staff1.id}/permissions`, { permissions: ["MANAGE_STAFF"] }, s1);
  check("PATCH own permissions -> 403", r.status === 403);

  // ---------------------------------------------------------------------------
  section("6. The admin changes permissions: effective at once");
  r = await call("PATCH", `/panel/admin/staff/${staff1.id}/permissions`, { permissions: ["MESSAGES_MANAGE", "ENROLLMENTS_REVIEW"] }, admin);
  check("admin saves permissions (200)", r.status === 200 && r.json?.data?.permissions?.length === 4); // each action brings its area's VIEW
  r = await call("PATCH", "/contact/1/read", { isRead: true }, s1);
  check("with the SAME old login token he can now change messages (MESSAGES_MANAGE)", r.status === 200);
  r = await call("GET", "/enrollments", undefined, s1);
  check("... and see enrollments (ENROLLMENTS_REVIEW)", r.status === 200);
  check("... but still no staff management (403)", (await call("GET", "/panel/admin/staff", undefined, s1)).status === 403);
  r = await call("PATCH", `/panel/admin/staff/${staff1.id}/permissions`, { permissions: ["NOPE"] }, admin);
  check("unknown permission -> 400", r.status === 400);
  r = await call("PATCH", "/panel/admin/staff/2/permissions", { permissions: ["MESSAGES_VIEW"] }, admin);
  check("permissions cannot be given to a teacher (400)", r.status === 400);
  r = await call("PATCH", "/panel/admin/staff/1/permissions", { permissions: [] }, admin);
  check("the admin account is not managed here (404 / self 400)", r.status === 404 || r.status === 400);

  // a staff member with MANAGE_STAFF
  r = await call("POST", "/panel/admin/staff", { firstName: "سارا", lastName: "محمدی", phone: "09123334444", position: "مسئول دفتر", role: "STAFF", permissions: ["STAFF_VIEW", "STAFF_CREATE", "STAFF_EDIT"] }, admin);
  const tempM = r.json.data.credentials.temporaryPassword as string;
  const mgr = tables.user.find((u) => u.phone === "09123334444")!;
  r = await call("POST", "/auth/login", { identifier: "09123334444", password: tempM });
  r = await call("POST", "/auth/change-password", { currentPassword: tempM, newPassword: "Mgr-Own-1234", confirmPassword: "Mgr-Own-1234" }, r.cookie);
  const m = r.cookie!;
  section("7. A staff member with STAFF_VIEW + STAFF_CREATE + STAFF_EDIT (not admin)");
  check("can list the staff", (await call("GET", "/panel/admin/staff", undefined, m)).status === 200);
  r = await call("POST", "/panel/admin/staff", { firstName: "نگار", lastName: "کاظمی", phone: "09125556666", position: "منشی", role: "STAFF" }, m);
  check("can create a staff account WITHOUT permissions (201)", r.status === 201 && JSON.stringify(tables.user.find((u) => u.phone === "09125556666")!.permissions) === "[]");
  r = await call("POST", "/panel/admin/staff", { firstName: "نگار", lastName: "کاظمی", phone: "09125557777", position: "منشی", role: "STAFF", permissions: ["STAFF_VIEW", "STUDENTS_VIEW"] }, m);
  check("cannot hand out permissions while creating (403)", r.status === 403 && !tables.user.some((u) => u.phone === "09125557777"));
  r = await call("PATCH", `/panel/admin/staff/${staff1.id}/permissions`, { permissions: ["STAFF_VIEW"] }, m);
  check("cannot change anybody's permissions (403)", r.status === 403);
  r = await call("PATCH", `/panel/admin/staff/${mgr.id}/status`, { isActive: false }, m);
  check("cannot deactivate himself (400)", r.status === 400 && mgr.isActive === true);
  check("cannot touch the ADMIN account (404)", (await call("PATCH", "/panel/admin/staff/1/status", { isActive: false }, m)).status === 404 && tables.user[0].isActive === true);
  check("cannot touch a parent or a student account (404)", (await call("PATCH", "/panel/admin/staff/3/status", { isActive: false }, m)).status === 404 && (await call("PATCH", "/panel/admin/staff/4", { firstName: "xx" }, m)).status === 404);

  // ---------------------------------------------------------------------------
  section("8. Deactivate / activate");
  r = await call("PATCH", `/panel/admin/staff/${staff1.id}/status`, { isActive: false }, admin);
  check("admin deactivates the account", r.status === 200 && r.json?.data?.isActive === false);
  check("his EXISTING login token stops working at once (401)", (await call("GET", "/contact", undefined, s1)).status === 401);
  check("he cannot log in again (401)", (await login("09121112222", "Staff-Own-77")).status === 401);
  r = await call("PATCH", `/panel/admin/staff/${staff1.id}/status`, { isActive: true }, admin);
  check("admin activates it again", r.status === 200 && r.json?.data?.isActive === true);
  check("he can log in again", (await login("09121112222", "Staff-Own-77")).status === 200);
  r = await call("PATCH", `/panel/admin/staff/${staff1.id}`, { position: "معاون پرورشی", lastName: "رضایی‌نژاد" }, admin);
  check("admin edits position and name", r.status === 200 && r.json.data.position === "معاون پرورشی" && staff1.lastName === "رضایی‌نژاد");
  r = await call("PATCH", `/panel/admin/staff/${staff1.id}`, { phone: "09120000002" }, admin);
  check("editing to a number that is taken -> 409", r.status === 409);

  // ---------------------------------------------------------------------------
  section("9. Teachers: new teacher account, and an account for an existing teacher");
  r = await call("POST", "/panel/admin/staff", { firstName: "رضا", lastName: "نوری", phone: "09126667777", position: "معلم سوم", role: "TEACHER", nationalCode: "0010000021" }, admin);
  const tUser = tables.user.find((u) => u.phone === "09126667777")!;
  const tRow = tables.teacher.find((t) => t.userId === tUser?.id);
  check("a TEACHER user + a linked Teacher row (hidden from the public site until completed)", r.status === 201 && tUser?.role === "TEACHER" && tUser.mustChangePassword === true && Boolean(tRow) && tRow!.isActive === false);
  const tTemp = r.json.data.credentials.temporaryPassword as string;
  check("a teacher's first password is his national code, the username too", tTemp === "0010000021" && r.json.data.credentials.username === "0010000021");
  r = await login("09126667777", tTemp);
  check("the new teacher logs in with the temporary password", r.status === 200 && r.json?.data?.user?.role === "TEACHER" && r.json?.data?.user?.mustChangePassword === true);
  check("a teacher cannot use the staff API (403)", (await call("GET", "/panel/admin/staff", undefined, r.cookie)).status === 403);

  fault.teacherCreate = true;
  const before = { users: tables.user.length, teachers: tables.teacher.length };
  r = await call("POST", "/panel/admin/staff", { firstName: "رضا", lastName: "نوری", phone: "09128889999", position: "معلم", role: "TEACHER", nationalCode: "0010000038" }, admin);
  fault.teacherCreate = false;
  check("if the Teacher row fails, the User is rolled back too (no half account)", r.status === 500 && tables.user.length === before.users && tables.teacher.length === before.teachers);

  const usersBefore = tables.user.length;
  r = await call("POST", "/panel/admin/staff/teachers/2/account", { phone: "09127778888", nationalCode: "0010000046" }, admin);
  const t2 = tables.teacher.find((t) => t.id === 2)!;
  check("a teacher without account gets one: user created, Teacher.userId linked, must change password", r.status === 201 && t2.userId !== null && tables.user.find((u) => u.id === t2.userId)?.role === "TEACHER" && tables.user.find((u) => u.id === t2.userId)?.mustChangePassword === true && tables.user.length === usersBefore + 1);
  r = await call("POST", "/panel/admin/staff/teachers/2/account", { phone: "09127779999" }, admin);
  check("the same teacher again -> 409, NO second user", r.status === 409 && tables.user.length === usersBefore + 1);
  r = await call("POST", "/panel/admin/staff/teachers/1/account", { phone: "09127770000" }, admin);
  check("the demo teacher already has a user -> 409, nothing created", r.status === 409 && tables.user.length === usersBefore + 1);
  check("unknown teacher -> 404", (await call("POST", "/panel/admin/staff/teachers/99/account", { phone: "09127770001" }, admin)).status === 404);
  r = await call("GET", "/panel/admin/staff", undefined, admin);
  check("the list now shows that teacher WITH an account", r.json.data.find((x: Row) => x.teacherId === 2)?.hasAccount === true);

  // ---------------------------------------------------------------------------
  section("10. My account (everybody)");
  r = await call("PATCH", "/auth/profile", { firstName: "علیرضا" }, s1);
  check("staff changes his own first name (200)", r.status === 200 && staff1.firstName === "علیرضا");
  r = await call("PATCH", "/auth/profile", { phone: "09129990000" }, s1);
  check("changing the mobile number needs the current password (400)", r.status === 400 && staff1.phone === "09121112222");
  r = await call("PATCH", "/auth/profile", { phone: "09129990000", currentPassword: "wrong-Pass1" }, s1);
  check("wrong password (400)", r.status === 400 && staff1.phone === "09121112222");
  r = await call("PATCH", "/auth/profile", { phone: "09120000001", currentPassword: "Staff-Own-77" }, s1);
  check("a number used by another account -> 409", r.status === 409);
  r = await call("PATCH", "/auth/profile", { phone: "09121234567", currentPassword: "Staff-Own-77" }, s1);
  check("a parent's number -> 409", r.status === 409);
  r = await call("PATCH", "/auth/profile", { phone: "abc", currentPassword: "Staff-Own-77" }, s1);
  check("an invalid number -> 400", r.status === 400);
  r = await call("PATCH", "/auth/profile", { phone: "۰۹۱۲۹۹۹۰۰۰۰", currentPassword: "Staff-Own-77" }, s1);
  check("correct password + free number: saved", r.status === 200 && staff1.phone === "09129990000");
  check("he logs in with the NEW number from now on", (await login("09129990000", "Staff-Own-77")).status === 200 && (await login("09121112222", "Staff-Own-77")).status === 401);

  r = await login("09121234567", "Parent@12345");
  const par = r.cookie!;
  r = await call("PATCH", "/auth/profile", { firstName: "حسین", phone: "09121239999", currentPassword: "Parent@12345" }, par);
  check("a parent changes name + number: the Parent row follows (same transaction)", r.status === 200 && tables.parent[0].firstName === "حسین" && tables.parent[0].phone === "09121239999" && tables.user.find((u) => u.id === 3)!.phone === "09121239999");

  r = await login("1405-6-001", "Student@12345");
  r = await call("PATCH", "/auth/profile", { firstName: "نام دیگر" }, r.cookie);
  check("a student cannot edit his record (403)", r.status === 403 && tables.user.find((u) => u.id === 4)!.firstName === "علی");
  r = await login("09120000002", "Teacher@12345");
  const tc = r.cookie!;
  r = await call("PATCH", "/auth/profile", { firstName: "نام دیگر" }, tc);
  check("a teacher cannot change his public name (403)", r.status === 403);
  r = await call("GET", "/auth/me", undefined, tc);
  check("/auth/me: no hash, no email, own data only", r.status === 200 && r.json.data.user.phone === "09120000002" && !/passwordHash/.test(r.text));
  check("profile without login -> 401", (await call("PATCH", "/auth/profile", { firstName: "علی" })).status === 401);

  // ---------------------------------------------------------------------------
  section("11. Other roles are still locked out of the admin area");
  check("student / parent / teacher -> 403 on the admin dashboard and the staff API", (await call("GET", "/panel/admin/stats", undefined, tc)).status === 403 && (await call("GET", "/panel/admin/staff", undefined, par)).status === 403);
  r = await call("POST", "/auth/logout", undefined, admin);
  check("logout works", r.status === 200);

  section("12. No response ever contained a password hash");
  check(`${allText.length} responses checked`, allText.every((t) => !/\$2[aby]\$|"passwordHash"\s*:/.test(t)));

  server.close();
  console.log(`\n${failed === 0 ? "ALL GOOD" : "SOME CHECKS FAILED"}:  ${passed} passed, ${failed} failed.`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => { console.error("Test crashed:", e); process.exit(1); });
