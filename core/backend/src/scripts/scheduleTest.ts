/**
 * Offline test of the weekly timetable (step 7): admin creates / edits / deletes sessions, clashes are refused, and the
 * teacher, student and parent panels read the SAME rows. The permission is checked by the backend.
 * NO database and NO running server needed: MySQL is replaced by a small in-memory fake (unique indexes give
 * P2002 errors, a failed transaction is undone). The real Express app, the real middleware and the real services run.
 *
 * Run:  npm run schedule:test
 *
 * What it can NOT prove: real MySQL behaviour. For that run `npm run api:test` against the real server.
 */
import "dotenv/config";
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
const tables: Record<string, Row[]> = { user: [], teacher: [], parent: [], student: [], enrollment: [], contactMessage: [], schoolClass: [], news: [], event: [], parentStudent: [], newsCategory: [], eventCategory: [], classSubject: [], exam: [], homework: [], grade: [], attendance: [], subject: [], teachingAssignment: [], schoolInfo: [], featureSetting: [] };
const nextId: Record<string, number> = {};
const uniques: Record<string, string[]> = { news: ["slug"], user: ["phone"], teacher: ["userId"], parent: ["phone", "userId"], student: ["nationalCode", "studentCode", "userId"] };
const fault = { teacherCreate: false };

const unique = (target: string[]) => new Prisma.PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "test", meta: { target } });
const tick = () => new Promise<void>((r) => setImmediate(r));

function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (cond === undefined) return true;
    if (key === "OR") return (cond as Row[]).some((c) => matches(row, c));
    if (key === "parentId_studentId") return matches(row, cond as Row);
    if (key === "AND") return (cond as Row[]).every((c) => matches(row, c));
    if (key === "teachingAssignments" && cond !== null && typeof cond === "object" && "some" in cond)
      return tables.teachingAssignment.some((x) => x.classId === row.id && matches(x, (cond as Row).some));
    if (key === "classSubjects" && cond !== null && typeof cond === "object" && "some" in cond)
      return tables.classSubject.some((x) => x.classId === row.id && matches(x, (cond as Row).some));
    const v = row[key];
    if (cond !== null && typeof cond === "object" && !(cond instanceof Date)) {
      if ("is" in cond && key === "user") { const u = tables.user.find((x) => x.id === row.userId); return !!u && matches(u, cond.is); }
      if ("is" in cond && key === "student") { const st = tables.student.find((x) => x.userId === row.id); return !!st && matches(st, cond.is); }
      if ("in" in cond) return cond.in.includes(v);
      if ("contains" in cond) return typeof v === "string" && v.includes(cond.contains);
      if ("gte" in cond) return v >= cond.gte;
      if ("lte" in cond) return v !== null && v !== undefined && v <= cond.lte;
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
  news: { category: (n) => tables.newsCategory.find((c) => c.id === n.categoryId) ?? null },
  event: { category: (e) => tables.eventCategory.find((c) => c.id === e.categoryId) ?? null },
  schoolClass: {
    teachingAssignments: (c) => tables.teachingAssignment.filter((x) => x.classId === c.id),
    homeroomTeacher: (c) => tables.teacher.find((t) => t.id === c.homeroomTeacherId) ?? null,
    students: (c) => tables.student.filter((s) => s.classId === c.id),
  },
  teachingAssignment: { subject: (a) => tables.subject.find((x) => x.id === a.subjectId) ?? null },
  classSubject: {
    subject: (c) => tables.subject.find((x) => x.id === c.subjectId) ?? null,
    teacher: (c) => tables.teacher.find((t) => t.id === c.teacherId) ?? null,
    class: (c) => tables.schoolClass.find((x) => x.id === c.classId) ?? null,
  },
  student: { class: (s) => tables.schoolClass.find((c) => c.id === s.classId) ?? null },
  teacher: { user: (t) => tables.user.find((u) => u.id === t.userId) ?? null },
  parent: {
    user: (p) => tables.parent && (tables.user.find((u) => u.id === p.userId) ?? null),
    children: (p) => tables.parentStudent.filter((l) => l.parentId === p.id).map((l) => ({ ...l, student: tables.student.find((s) => s.id === l.studentId) })),
  },
};
const relatedTable: Record<string, string> = { subject: "subject", students: "student", homeroomTeacher: "teacher", student: "student", teacher: "teacher", parent: "parent", user: "user", class: "schoolClass" };

function shape(table: string, row: Row, opts: Row = {}): Row {
  const rel = (key: string, sub: Row | true) => {
    const found = relations[table]?.[key]?.(row) ?? null;
    if (sub === true || found === null) return found;
    const t = relatedTable[key] ?? "";
    return Array.isArray(found) ? found.map((f) => shapeSelect(t, f, sub)) : shapeSelect(t, found, sub);
  };
  if (opts.select) {
    const out: Row = {};
    for (const [k, v] of Object.entries(opts.select)) {
      if (k === "_count") {
        const counts: Record<string, number> = {};
        for (const name of Object.keys((v as Row).select)) {
          counts[name] = name === "students" ? tables.student.filter((s) => s.classId === row.id).length : name === "classSubjects" ? tables.classSubject.filter((x) => x.classId === row.id).length : tables.homework.filter((x) => x.classId === row.id).length;
        }
        out._count = counts;
      } else out[k] = v === true ? row[k] : rel(k, v as Row);
    }
    return out;
  }
  const out = { ...row };
  for (const [k, v] of Object.entries(opts.include ?? {})) out[k] = rel(k, v as Row | true);
  return out;
}
function shapeSelect(table: string, row: Row, sub: Row) {
  const inner = sub.select || sub.include ? sub : { select: sub };
  return shape(table, row, inner);
}

const DEFAULTS: Record<string, () => Row> = {
  user: () => ({ isActive: true, phone: null, mustChangePassword: false, passwordChangedAt: null, permissions: null, position: null, createdAt: new Date(), updatedAt: new Date() }),
  teacher: () => ({ isActive: true, userId: null, sortOrder: 0, createdAt: new Date() }),
  parent: () => ({ userId: null, createdAt: new Date() }),
  subject: () => ({ isActive: true }),
};

function delegate(table: string) {
  const rows = () => tables[table];
  const checkUnique = (data: Row, selfId?: number) => {
    if (table === "schoolClass" && rows().some((r) => r.id !== selfId && r.name === data.name && r.academicYear === data.academicYear)) throw unique(["name", "academic_year"]);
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
    delete: async ({ where }: Row) => {
      await tick();
      const r = one(where);
      if (!r) throw new Prisma.PrismaClientKnownRequestError("not found", { code: "P2025", clientVersion: "test" });
      tables[table] = tables[table].filter((x) => x !== r);
      return r;
    },
    upsert: async ({ where, create, update, ...opts }: Row) => {
      await tick();
      const key = (where.classId_subjectId ?? where) as Row;
      const r = rows().find((x) => matches(x, key));
      if (r) { Object.assign(r, update, { updatedAt: new Date() }); return shape(table, r, opts); }
      nextId[table] = (nextId[table] ?? 1000) + 1;
      const row = { id: nextId[table], ...(DEFAULTS[table]?.() ?? {}), ...create };
      rows().push(row);
      return shape(table, row, opts);
    },
    deleteMany: async ({ where }: Row = {}) => { await tick(); const list = rows().filter((r) => matches(r, where ?? {})); tables[table] = tables[table].filter((r) => !list.includes(r)); return { count: list.length }; },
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

  put("user", { id: 1, phone: "09120000001", passwordHash: hash("Admin@12345"), role: "ADMIN", firstName: "مدیر", lastName: "سیستم" });
  put("user", { id: 2, phone: "09120000002", passwordHash: hash("Teacher@12345"), role: "TEACHER", firstName: "محمد", lastName: "احمدی" });
  put("teacher", { id: 1, userId: 2, firstName: "محمد", lastName: "احمدی", position: "معلم ریاضی" });
  put("user", { id: 9, phone: "09120000009", passwordHash: hash("Teacher@12345"), role: "TEACHER", firstName: "رضا", lastName: "نوری" });
  put("teacher", { id: 2, userId: 9, firstName: "رضا", lastName: "نوری", position: "معلم فارسی" });
  put("teacher", { id: 3, userId: null, firstName: "غیر", lastName: "فعال", position: "-", isActive: false });
  put("schoolClass", { id: 1, name: "ششم الف", gradeLevel: 6, academicYear: "1405-1406", homeroomTeacherId: 1 });
  put("schoolClass", { id: 2, name: "ششم ب", gradeLevel: 6, academicYear: "1405-1406", homeroomTeacherId: null });
  put("subject", { id: 1, title: "ریاضی", gradeLevel: null });
  put("subject", { id: 2, title: "فارسی", gradeLevel: null });
  put("subject", { id: 3, title: "درس پایهٔ اول", gradeLevel: 1 });
  put("user", { id: 4, phone: null, passwordHash: hash("Student@12345"), role: "STUDENT", firstName: "علی", lastName: "رضایی" });
  put("student", { id: 1, userId: 4, firstName: "علی", lastName: "رضایی", studentCode: "1405-6-001", nationalCode: "0013542419", gradeLevel: 6, isActive: true, classId: 1 });
  put("user", { id: 8, phone: null, passwordHash: hash("Student@12345"), role: "STUDENT", firstName: "سارا", lastName: "محمدی" });
  put("student", { id: 2, userId: 8, firstName: "سارا", lastName: "محمدی", studentCode: "1405-6-002", nationalCode: "0013542427", gradeLevel: 6, isActive: true, classId: 2 });
  put("user", { id: 11, phone: null, passwordHash: hash("Student@12345"), role: "STUDENT", firstName: "بی", lastName: "کلاس" });
  put("student", { id: 3, userId: 11, firstName: "بی", lastName: "کلاس", studentCode: "1405-6-003", nationalCode: "0013542435", gradeLevel: 6, isActive: true, classId: null });
  put("user", { id: 3, phone: "09121234567", passwordHash: hash("Parent@12345"), role: "PARENT", firstName: "حسن", lastName: "رضایی" });
  put("parent", { id: 1, userId: 3, firstName: "حسن", lastName: "رضایی", phone: "09121234567" });
  put("parentStudent", { parentId: 1, studentId: 1, relationship: "FATHER" });
  put("parentStudent", { parentId: 1, studentId: 2, relationship: "FATHER" }); // two children, two different classes
  put("user", { id: 12, phone: "09121234568", passwordHash: hash("Parent@12345"), role: "PARENT", firstName: "دیگری", lastName: "والد" });
  put("parent", { id: 2, userId: 12, firstName: "دیگری", lastName: "والد", phone: "09121234568" });
  put("user", { id: 5, phone: "09125550005", passwordHash: hash("Staff-Pass-5"), role: "STAFF", firstName: "بی", lastName: "دسترسی", position: "دفتر", permissions: [] });
  put("user", { id: 6, phone: "09125550006", passwordHash: hash("Staff-Pass-6"), role: "STAFF", firstName: "معاون", lastName: "آموزشی", position: "معاون", permissions: ["MANAGE_STUDENTS"] });

  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  const texts: string[] = [];
  async function call(method: string, path: string, body?: unknown, cookie?: string) {
    const res = await fetch(base + path, { method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await res.text();
    if (res.ok && method === "GET") texts.push(text);
    let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json, text, cookie: res.headers.getSetCookie?.()[0]?.split(";")[0] as string | undefined };
  }
  const login = async (identifier: string, password: string) => (await call("POST", "/auth/login", { identifier, password })).cookie!;
  const admin = await login("09120000001", "Admin@12345");
  const noPerm = await login("09125550005", "Staff-Pass-5");
  const deputy = await login("09125550006", "Staff-Pass-6");
  const teacher1 = await login("09120000002", "Teacher@12345");
  const teacher2 = await login("09120000009", "Teacher@12345");
  const student = await login("1405-6-001", "Student@12345");
  const classless = await login("1405-6-003", "Student@12345");
  const parent = await login("09121234567", "Parent@12345");
  const parent2 = await login("09121234568", "Parent@12345");
  let r;
  const mathMon = { weekday: "MONDAY", startTime: "08:00", endTime: "09:00", subjectId: 1, teacherId: 1 };

  section("1. Admin creates sessions");
  r = await call("GET", "/panel/admin/classes/1/schedule", undefined, admin);
  check("the timetable of class A starts empty (200)", r.status === 200 && r.json?.data?.sessions?.length === 0 && r.json.data.class.name === "ششم الف", r.text.slice(0, 150));
  r = await call("GET", "/panel/admin/schedule/subjects", undefined, admin);
  check("the subject list (for the form) is served", r.status === 200 && r.json?.data?.length === 3);
  r = await call("POST", "/panel/admin/classes/1/schedule", mathMon, admin);
  check("1. admin adds «ریاضی دوشنبه ۰۸:۰۰–۰۹:۰۰» (201)", r.status === 201 && r.json?.data?.subject === "ریاضی" && r.json.data.teacher === "محمد احمدی" && r.json.data.weekday === "MONDAY", `${r.status} ${r.text.slice(0, 200)}`);
  const sessionId = r.json?.data?.id;
  check("2. it is saved in the database (classSubject row)", tables.classSubject.some((x) => x.id === sessionId && x.classId === 1 && x.subjectId === 1 && x.teacherId === 1 && x.weekday === "MONDAY" && x.startTime === "08:00" && x.endTime === "09:00"));
  r = await call("POST", "/panel/admin/classes/1/schedule", { weekday: "MONDAY", startTime: "09:00", endTime: "10:00", subjectId: 2, teacherId: 2 }, admin);
  check("a lesson that starts exactly when the other ends is fine (201)", r.status === 201);
  const persianId = r.json?.data?.id;
  r = await call("POST", "/panel/admin/classes/1/schedule", { weekday: "SATURDAY", startTime: "08:00", endTime: "08:45", subjectId: 2 }, admin);
  check("a lesson without a teacher is allowed (the schema does not force one) (201)", r.status === 201 && r.json?.data?.teacher === null);
  const noTeacherId = r.json?.data?.id;

  section("2. Admin sees the whole timetable");
  r = await call("GET", "/panel/admin/classes/1/schedule", undefined, admin);
  const order = (r.json?.data?.sessions ?? []).map((x: Row) => `${x.weekday}-${x.startTime}`).join(",");
  check("3. admin sees 3 sessions, sorted by day then time (Saturday first)", r.json?.data?.sessions?.length === 3 && order === "SATURDAY-08:00,MONDAY-08:00,MONDAY-09:00", order);
  check("... a class that does not exist gives 404", (await call("GET", "/panel/admin/classes/999/schedule", undefined, admin)).status === 404);

  section("3. Wrong data and clashes are refused");
  const post = (b: Row, cls = 1, cookie = admin) => call("POST", `/panel/admin/classes/${cls}/schedule`, b, cookie);
  check("7. end before start: 400", (await post({ ...mathMon, weekday: "TUESDAY", startTime: "10:00", endTime: "09:00" })).status === 400);
  check("end equal to start: 400", (await post({ ...mathMon, weekday: "TUESDAY", startTime: "10:00", endTime: "10:00" })).status === 400);
  check("bad time text («8:00», «25:00»): 400", (await post({ ...mathMon, weekday: "TUESDAY", startTime: "8:00" })).status === 400 && (await post({ ...mathMon, weekday: "TUESDAY", endTime: "25:00" })).status === 400);
  check("no subject: 400", (await post({ weekday: "TUESDAY", startTime: "08:00", endTime: "09:00", teacherId: 1 })).status === 400);
  check("no weekday / bad weekday / unknown field: 400", (await post({ startTime: "08:00", endTime: "09:00", subjectId: 1 })).status === 400 && (await post({ ...mathMon, weekday: "FRIDAY" })).status === 400 && (await post({ ...mathMon, weekday: "TUESDAY", classId: 2 })).status === 400);
  check("unknown subject / unknown teacher / inactive teacher: 400", (await post({ ...mathMon, weekday: "TUESDAY", subjectId: 99 })).status === 400 && (await post({ ...mathMon, weekday: "TUESDAY", teacherId: 99 })).status === 400 && (await post({ ...mathMon, weekday: "TUESDAY", teacherId: 3 })).status === 400);
  check("a subject of another grade: 400", (await post({ ...mathMon, weekday: "TUESDAY", subjectId: 3 })).status === 400);
  check("a class that does not exist: 404 (also with a bad body: nothing is created)", (await post({ ...mathMon, weekday: "TUESDAY" }, 999)).status === 404);
  r = await post({ weekday: "MONDAY", startTime: "08:30", endTime: "09:30", subjectId: 2, teacherId: 2 });
  check("7. the same class in the same time (overlap 08:30–09:30): 409", r.status === 409, `${r.status} ${r.text.slice(0, 120)}`);
  r = await post({ weekday: "MONDAY", startTime: "08:30", endTime: "09:30", subjectId: 2, teacherId: 1 }, 2);
  check("7. the same teacher in ANOTHER class at an overlapping time: 409, and the message names the class", r.status === 409 && /ششم الف/.test(r.json?.message ?? ""), `${r.status} ${r.text.slice(0, 160)}`);
  check("... another teacher in another class at that time is fine (201)", (await post({ weekday: "MONDAY", startTime: "08:00", endTime: "08:45", subjectId: 2, teacherId: 2 }, 2)).status === 201);
  const classBSession = tables.classSubject.find((x) => x.classId === 2)!.id;
  check("... another day, same teacher: fine (201)", (await post({ ...mathMon, weekday: "TUESDAY" }, 2)).status === 201);
  check("... and none of the refused attempts left a row behind", tables.classSubject.length === 5, String(tables.classSubject.length));

  section("4. Edit and delete");
  r = await call("PATCH", `/panel/admin/schedule/${sessionId}`, { startTime: "08:10", endTime: "09:00" }, admin);
  check("9. edit the time (200): the new time is in the answer and in the DB", r.status === 200 && r.json?.data?.startTime === "08:10" && tables.classSubject.find((x) => x.id === sessionId)!.startTime === "08:10", `${r.status} ${r.text.slice(0, 150)}`);
  check("an edit does not clash with ITSELF (same time again: 200)", (await call("PATCH", `/panel/admin/schedule/${sessionId}`, { startTime: "08:10" }, admin)).status === 200);
  check("edit into a clash with the class's other lesson: 409", (await call("PATCH", `/panel/admin/schedule/${sessionId}`, { endTime: "09:30" }, admin)).status === 409);
  check("... the clashing edit changed nothing", tables.classSubject.find((x) => x.id === sessionId)!.endTime === "09:00");
  check("edit so that end < start: 400 (checked against the stored start too)", (await call("PATCH", `/panel/admin/schedule/${sessionId}`, { endTime: "08:00" }, admin)).status === 400);
  check("edit teacher into a clash (teacher 2 is teaching class B on Monday 08:00-08:45): 409", (await call("PATCH", `/panel/admin/schedule/${sessionId}`, { teacherId: 2 }, admin)).status === 409);
  r = await call("PATCH", `/panel/admin/schedule/${persianId}`, { weekday: "WEDNESDAY", teacherId: null }, admin);
  check("move a lesson to another day and take the teacher off (200)", r.status === 200 && r.json?.data?.weekday === "WEDNESDAY" && r.json.data.teacher === null);
  check("empty edit: 400, unknown field: 400, unknown id: 404, bad id: 400", (await call("PATCH", `/panel/admin/schedule/${sessionId}`, {}, admin)).status === 400 && (await call("PATCH", `/panel/admin/schedule/${sessionId}`, { classId: 2 }, admin)).status === 400 && (await call("PATCH", "/panel/admin/schedule/999", { startTime: "08:00" }, admin)).status === 404 && (await call("PATCH", "/panel/admin/schedule/abc", { startTime: "08:00" }, admin)).status === 400);
  check("9. delete the no-teacher lesson (200): gone from the DB", (await call("DELETE", `/panel/admin/schedule/${noTeacherId}`, undefined, admin)).status === 200 && !tables.classSubject.some((x) => x.id === noTeacherId));
  check("... deleting it again: 404", (await call("DELETE", `/panel/admin/schedule/${noTeacherId}`, undefined, admin)).status === 404);
  r = await call("GET", "/panel/admin/classes/1/schedule", undefined, admin);
  check("admin sees the changed timetable (2 lessons)", r.json?.data?.sessions?.length === 2);
  void classBSession;

  section("5. Teacher / student / parent read the SAME rows");
  r = await call("GET", "/panel/teacher/schedule", undefined, teacher1);
  check("4. teacher 1 sees only HIS lessons (math Monday in class A + Tuesday in class B)", r.status === 200 && r.json.data.length === 2 && r.json.data.every((x: Row) => x.subject === "ریاضی") && r.json.data.some((x: Row) => x.className === "ششم الف" && x.startTime === "08:10"), r.text.slice(0, 250));
  r = await call("GET", "/panel/teacher/schedule", undefined, teacher2);
  check("4. teacher 2 sees only HIS lesson (Persian, class B)", r.json?.data?.length === 1 && r.json.data[0].subject === "فارسی" && r.json.data[0].className === "ششم ب", r.text.slice(0, 250));
  r = await call("GET", "/panel/student/overview", undefined, student);
  const sch = r.json?.data?.schedule ?? [];
  check("5. the student sees the timetable of HIS class (A): 2 lessons, with teacher name", r.status === 200 && sch.length === 2 && sch.some((x: Row) => x.subject === "ریاضی" && x.teacher === "محمد احمدی" && x.startTime === "08:10"), r.text.slice(0, 200));
  check("... and not the lessons of class B", !sch.some((x: Row) => x.subject === "فارسی" && x.weekday === "MONDAY"));
  r = await call("GET", "/panel/student/overview", undefined, classless);
  check("5. a student with no class: 200, no class, empty timetable (the page shows a message)", r.status === 200 && r.json?.data?.student?.class === null && r.json.data.schedule.length === 0, r.text.slice(0, 150));
  r = await call("GET", "/panel/parent/children/1/overview", undefined, parent);
  check("6. the parent sees child 1's timetable (class A)", r.status === 200 && r.json?.data?.schedule?.length === 2);
  r = await call("GET", "/panel/parent/children/2/overview", undefined, parent);
  check("6. ... and child 2's own timetable (class B) separately", r.status === 200 && r.json?.data?.schedule?.length === 2 && r.json.data.schedule.some((x: Row) => x.subject === "فارسی" && x.weekday === "MONDAY"));
  check("... a parent cannot see a child that is not his (403)", (await call("GET", "/panel/parent/children/1/overview", undefined, parent2)).status === 403);
  // edit in the admin panel -> every panel shows the change at once
  await call("PATCH", `/panel/admin/schedule/${sessionId}`, { startTime: "10:00", endTime: "11:00" }, admin);
  r = await call("GET", "/panel/student/overview", undefined, student);
  check("a later edit shows up in the student's panel at once (no copy of the data)", r.json?.data?.schedule?.some((x: Row) => x.startTime === "10:00"));
  await call("PATCH", `/panel/admin/schedule/${sessionId}`, { startTime: "08:10", endTime: "09:00" }, admin);

  section("6. Permissions are checked by the BACKEND");
  const before = JSON.stringify(tables.classSubject);
  const attempts: [string, string, unknown?][] = [
    ["GET", "/panel/admin/classes/1/schedule"], ["GET", "/panel/admin/schedule/subjects"],
    ["POST", "/panel/admin/classes/1/schedule", { ...mathMon, weekday: "SUNDAY" }],
    ["PATCH", `/panel/admin/schedule/${sessionId}`, { startTime: "07:00", endTime: "07:30" }], ["DELETE", `/panel/admin/schedule/${sessionId}`],
  ];
  for (const [who, cookie] of [["staff without permission", noPerm], ["teacher", teacher1], ["student", student], ["parent", parent]] as [string, string][]) {
    const codes: number[] = [];
    for (const [m, p, b] of attempts) codes.push((await call(m, p, b, cookie)).status);
    check(`8. ${who}: every timetable API is refused (403)`, codes.every((c) => c === 403), codes.join(","));
  }
  const noLogin: number[] = [];
  for (const [m, p, b] of attempts) noLogin.push((await call(m, p, b)).status);
  check("no login: 401 everywhere", noLogin.every((c) => c === 401), noLogin.join(","));
  check("8. ... and nothing changed in the database", JSON.stringify(tables.classSubject) === before);
  check("staff with MANAGE_STUDENTS may manage the timetable (create 201, edit 200, delete 200)", await (async () => {
    const c = await post({ weekday: "SUNDAY", startTime: "11:00", endTime: "12:00", subjectId: 1, teacherId: 1 }, 1, deputy);
    const id = c.json?.data?.id;
    const e = await call("PATCH", `/panel/admin/schedule/${id}`, { endTime: "12:30" }, deputy);
    const d = await call("DELETE", `/panel/admin/schedule/${id}`, undefined, deputy);
    return c.status === 201 && e.status === 200 && d.status === 200;
  })());
  check("admin gives SCHEDULE_EDIT to the powerless staff: effective at once (201)", (await call("PATCH", "/panel/admin/staff/5/permissions", { permissions: ["SCHEDULE_EDIT"] }, admin)).status === 200 && (await post({ weekday: "SUNDAY", startTime: "11:00", endTime: "12:00", subjectId: 1, teacherId: 1 }, 1, noPerm)).status === 201);

  section("7. No account secrets in any answer");
  const all = texts.join("\n");
  const forbidden = ["passwordHash", "password", "permissions", "mustChangePassword", "$2a$", "$2b$", "09120000001", "09120000002", "09121234567", "userId"];
  const leaked = forbidden.filter((w) => all.includes(w));
  check("no passwordHash / permissions / phone / user id in the timetable answers (admin, teacher, student)", leaked.length === 0, leaked.join(", "));

  section("8. A timetable lesson also assigns the teacher to the subject (TeachingAssignment)");
  check("sessions created above assigned teacher 1 to Math in class 1", tables.teachingAssignment.some((a) => a.classId === 1 && a.subjectId === 1 && a.teacherId === 1), JSON.stringify(tables.teachingAssignment));
  const persian = await post({ weekday: "THURSDAY", startTime: "11:00", endTime: "12:00", subjectId: 2, teacherId: 2 }, 1, admin);
  check("a new Persian lesson assigns teacher 2 to Persian in class 1", persian.status === 201 && tables.teachingAssignment.some((a) => a.classId === 1 && a.subjectId === 2 && a.teacherId === 2), persian.text.slice(0, 200));
  const del = await call("DELETE", `/panel/admin/schedule/${persian.json?.data?.id}`, undefined, admin);
  check("deleting the session does NOT delete the assignment", del.status === 200 && tables.teachingAssignment.some((a) => a.classId === 1 && a.subjectId === 2 && a.teacherId === 2));

  console.log(`\n${failed === 0 ? "ALL GOOD" : "SOME CHECKS FAILED"}:  ${passed} passed, ${failed} failed.`);
  server.close();
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => { console.error("Test crashed:", e); process.exit(1); });
