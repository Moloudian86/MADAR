/**
 * Offline test of subjects management + the exam timetable (step 9): subject CRUD and activate / deactivate,
 * exam CRUD with all its rules, who sees which exams (admin / teacher / student / parent) and the permissions
 * MANAGE_SUBJECTS / MANAGE_EXAMS checked by the backend. Same fake in-memory database as the other offline tests.
 *
 * Run:  npm run exams:test
 * What it can NOT prove: real MySQL behaviour (run `npm run api:test` and the migration on the real server).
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
const tables: Record<string, Row[]> = { user: [], teacher: [], parent: [], student: [], enrollment: [], contactMessage: [], schoolClass: [], news: [], event: [], parentStudent: [], newsCategory: [], eventCategory: [], classSubject: [], exam: [], examQuestion: [], examOption: [], examSubmission: [], examAnswer: [], homework: [], grade: [], attendance: [], subject: [], gradeLevel: [], teachingAssignment: [], schoolInfo: [], featureSetting: [] };
// the school's own list of grades (table grade_levels): the services check every class / subject / enrollment grade against it
for (let n = 1; n <= 6; n++) tables.gradeLevel.push({ id: n, level: n, name: `پایه ${n}`, sortOrder: n, isActive: true });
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
    if (cond instanceof Date) return v instanceof Date && v.getTime() === cond.getTime();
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
  exam: {
    subject: (e) => tables.subject.find((x) => x.id === e.subjectId) ?? null,
    class: (e) => tables.schoolClass.find((x) => x.id === e.classId) ?? null,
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
  const acct = (id: number, role: string, first: string, last: string, extra: Row = {}) => put("user", { id, phone: `0912000${String(id).padStart(4, "0")}`, passwordHash: hash("Pass-Word-1"), role, firstName: first, lastName: last, ...extra });

  acct(1, "ADMIN", "مدیر", "سیستم");
  acct(2, "TEACHER", "محمد", "احمدی"); put("teacher", { id: 1, userId: 2, firstName: "محمد", lastName: "احمدی", position: "معلم" });
  acct(9, "TEACHER", "رضا", "نوری"); put("teacher", { id: 2, userId: 9, firstName: "رضا", lastName: "نوری", position: "معلم" });
  acct(13, "TEACHER", "بی‌ارتباط", "معلم"); put("teacher", { id: 3, userId: 13, firstName: "بی‌ارتباط", lastName: "معلم", position: "معلم" });
  put("schoolClass", { id: 1, name: "ششم الف", gradeLevel: 6, academicYear: "1405-1406", homeroomTeacherId: 1 });
  put("schoolClass", { id: 2, name: "ششم ب", gradeLevel: 6, academicYear: "1405-1406", homeroomTeacherId: null });
  put("schoolClass", { id: 3, name: "پنجم الف", gradeLevel: 5, academicYear: "1405-1406", homeroomTeacherId: null });
  put("subject", { id: 1, title: "ریاضی", gradeLevel: null });
  put("subject", { id: 2, title: "فارسی", gradeLevel: null });
  put("subject", { id: 3, title: "علوم پنجم", gradeLevel: 5 });
  put("subject", { id: 4, title: "درس منسوخ", gradeLevel: null, isActive: false });
  // existing timetable: class B has Persian with teacher 2 and Math with nobody; the old lesson with the inactive subject stays
  put("classSubject", { id: 1, classId: 2, subjectId: 2, teacherId: 2, weekday: "MONDAY", startTime: "08:00", endTime: "09:00" });
  put("classSubject", { id: 2, classId: 2, subjectId: 1, teacherId: null, weekday: "TUESDAY", startTime: "08:00", endTime: "09:00" });
  put("classSubject", { id: 3, classId: 1, subjectId: 4, teacherId: null, weekday: "SUNDAY", startTime: "10:00", endTime: "11:00" });
  acct(4, "STUDENT", "علی", "رضایی", { phone: null }); put("student", { id: 1, userId: 4, firstName: "علی", lastName: "رضایی", studentCode: "1405-6-001", nationalCode: "0013542419", gradeLevel: 6, isActive: true, classId: 1 });
  acct(8, "STUDENT", "سارا", "محمدی", { phone: null }); put("student", { id: 2, userId: 8, firstName: "سارا", lastName: "محمدی", studentCode: "1405-6-002", nationalCode: "0013542427", gradeLevel: 6, isActive: true, classId: 2 });
  acct(11, "STUDENT", "بی", "کلاس", { phone: null }); put("student", { id: 3, userId: 11, firstName: "بی", lastName: "کلاس", studentCode: "1405-6-003", nationalCode: "0013542435", gradeLevel: 6, isActive: true, classId: null });
  acct(3, "PARENT", "حسن", "رضایی"); put("parent", { id: 1, userId: 3, firstName: "حسن", lastName: "رضایی", phone: "09120000003" });
  put("parentStudent", { parentId: 1, studentId: 1, relationship: "FATHER" });
  put("parentStudent", { parentId: 1, studentId: 2, relationship: "FATHER" });
  acct(12, "PARENT", "دیگری", "والد"); put("parent", { id: 2, userId: 12, firstName: "دیگری", lastName: "والد", phone: "09120000012" });
  acct(5, "STAFF", "بی", "دسترسی", { position: "دفتر", permissions: [] });
  acct(6, "STAFF", "مسئول", "درس‌ها", { position: "آموزش", permissions: ["MANAGE_SUBJECTS"] });
  acct(7, "STAFF", "مسئول", "امتحانات", { position: "آموزش", permissions: ["MANAGE_EXAMS"] });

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
  const phoneOf = (uid: number) => tables.user.find((u) => u.id === uid)!.phone as string;
  const login = async (identifier: string) => (await call("POST", "/auth/login", { identifier, password: "Pass-Word-1" })).cookie!;
  const admin = await login(phoneOf(1));
  const noPerm = await login(phoneOf(5));
  const subjStaff = await login(phoneOf(6));
  const examStaff = await login(phoneOf(7));
  const teacher1 = await login(phoneOf(2));
  const teacher2 = await login(phoneOf(9));
  const teacher3 = await login(phoneOf(13));
  const student = await login("1405-6-001");
  const classless = await login("1405-6-003");
  const parent = await login(phoneOf(3));
  const parent2 = await login(phoneOf(12));
  let r: any;

  section("1. Subjects: list, create, edit");
  r = await call("GET", "/panel/admin/subjects", undefined, admin);
  check("admin lists the subjects (4) with isActive and grade", r.status === 200 && r.json?.data?.length === 4 && r.json.data.every((s: Row) => typeof s.isActive === "boolean" && "gradeLevel" in s), r.text.slice(0, 150));
  r = await call("POST", "/panel/admin/subjects", { title: "هنر", gradeLevel: null }, admin);
  check("admin creates «هنر» for all grades (201, active by default), saved in the DB", r.status === 201 && r.json?.data?.isActive === true && tables.subject.some((s) => s.title === "هنر" && s.gradeLevel === null));
  const artId = r.json?.data?.id;
  r = await call("POST", "/panel/admin/subjects", { title: "تاریخ ششم", gradeLevel: 6, isActive: false }, admin);
  check("... a subject only for grade 6, created inactive (201)", r.status === 201 && r.json?.data?.gradeLevel === 6 && r.json.data.isActive === false);
  check("same name + same grade again: 409", (await call("POST", "/panel/admin/subjects", { title: " هنر ", gradeLevel: null }, admin)).status === 409);
  check("same name for ANOTHER grade is fine (201)", (await call("POST", "/panel/admin/subjects", { title: "هنر", gradeLevel: 4 }, admin)).status === 201);
  check("bad name (1 letter, empty, 101 letters) 400; grade 7 / 0 / '3' 400; unknown field 400", (await call("POST", "/panel/admin/subjects", { title: "x" }, admin)).status === 400 && (await call("POST", "/panel/admin/subjects", { title: "" }, admin)).status === 400 && (await call("POST", "/panel/admin/subjects", { title: "ب".repeat(101) }, admin)).status === 400 && (await call("POST", "/panel/admin/subjects", { title: "درس تازه", gradeLevel: 7 }, admin)).status === 400 && (await call("POST", "/panel/admin/subjects", { title: "درس تازه", gradeLevel: 0 }, admin)).status === 400 && (await call("POST", "/panel/admin/subjects", { title: "درس تازه", gradeLevel: "3" }, admin)).status === 400 && (await call("POST", "/panel/admin/subjects", { title: "درس تازه", price: 5 }, admin)).status === 400);
  r = await call("PATCH", `/panel/admin/subjects/${artId}`, { title: "هنر و خلاقیت" }, admin);
  check("admin renames it (200)", r.status === 200 && tables.subject.find((s) => s.id === artId)!.title === "هنر و خلاقیت");
  check("rename into an existing name (فارسی): 409", (await call("PATCH", `/panel/admin/subjects/${artId}`, { title: "فارسی" }, admin)).status === 409);
  check("empty edit 400, unknown id 404, bad id 400, bad title 400", (await call("PATCH", `/panel/admin/subjects/${artId}`, {}, admin)).status === 400 && (await call("PATCH", "/panel/admin/subjects/999", { title: "چیزی" }, admin)).status === 404 && (await call("PATCH", "/panel/admin/subjects/abc", { title: "چیزی" }, admin)).status === 400 && (await call("PATCH", `/panel/admin/subjects/${artId}`, { title: "x" }, admin)).status === 400);
  check("admin limits it to grade 5 (200), then back to all grades (200)", (await call("PATCH", `/panel/admin/subjects/${artId}`, { gradeLevel: 5 }, admin)).status === 200 && (await call("PATCH", `/panel/admin/subjects/${artId}`, { gradeLevel: null }, admin)).status === 200);

  section("2. Deactivate / activate");
  r = await call("PATCH", `/panel/admin/subjects/${artId}`, { isActive: false }, admin);
  check("admin deactivates «هنر و خلاقیت» (200), DB isActive = false", r.status === 200 && r.json?.data?.isActive === false && tables.subject.find((s) => s.id === artId)!.isActive === false);
  check("a deactivated subject cannot be chosen for a NEW lesson (400)", (await call("POST", "/panel/admin/classes/1/schedule", { weekday: "MONDAY", startTime: "08:00", endTime: "09:00", subjectId: artId }, admin)).status === 400);
  check("... nor for a NEW exam (400)", (await call("POST", "/panel/admin/exams", { classId: 1, subjectId: artId, examDate: "2026-11-10", startTime: "08:00", endTime: "09:00" }, admin)).status === 400);
  r = await call("GET", "/panel/admin/schedule/subjects", undefined, admin);
  check("the timetable form's list still carries isActive (so the page can hide it)", r.json?.data?.find((s: Row) => s.id === artId)?.isActive === false);
  r = await call("GET", "/panel/admin/classes/1/schedule", undefined, admin);
  check("the OLD lesson that uses an inactive subject (منسوخ) is still shown", r.json?.data?.sessions?.some((x: Row) => x.subject === "درس منسوخ"));
  check("... and its time can still be edited (200)", (await call("PATCH", "/panel/admin/schedule/3", { endTime: "11:30" }, admin)).status === 200);
  check("... but it cannot be switched TO another inactive subject (400)", (await call("PATCH", "/panel/admin/schedule/1", { subjectId: 4 }, admin)).status === 400);
  check("admin activates it again (200) and now it can be used (201)", (await call("PATCH", `/panel/admin/subjects/${artId}`, { isActive: true }, admin)).status === 200 && (await call("POST", "/panel/admin/classes/1/schedule", { weekday: "THURSDAY", startTime: "08:00", endTime: "09:00", subjectId: artId }, admin)).status === 201);
  check("a used subject cannot be limited to ANOTHER grade (409: class A is grade 6)", (await call("PATCH", `/panel/admin/subjects/${artId}`, { gradeLevel: 5 }, admin)).status === 409 && tables.subject.find((s) => s.id === artId)!.gradeLevel === null);
  check("... but limiting it to the grade it is used in is fine (200)", (await call("PATCH", `/panel/admin/subjects/${artId}`, { gradeLevel: 6 }, admin)).status === 200);

  section("3. Exams: create / list / edit / delete");
  const exam = { classId: 1, subjectId: 1, examDate: "2026-11-10", startTime: "08:00", endTime: "09:30", description: "فصل ۱ تا ۳" };
  r = await call("POST", "/panel/admin/exams", exam, admin);
  check("admin creates an exam (201) with class + subject names", r.status === 201 && r.json?.data?.className === "ششم الف" && r.json.data.subject === "ریاضی" && r.json.data.examDate === "2026-11-10" && r.json.data.description === "فصل ۱ تا ۳", `${r.status} ${r.text.slice(0, 200)}`);
  const examId = r.json?.data?.id;
  check("... it is in the database", tables.exam.some((e) => e.id === examId && e.classId === 1 && e.subjectId === 1 && e.startTime === "08:00" && e.endTime === "09:30"));
  r = await call("POST", "/panel/admin/exams", { classId: 2, subjectId: 2, examDate: "2026-11-10", startTime: "08:00", endTime: "09:00" }, admin);
  const examB = r.json?.data?.id;
  check("an exam of another class at the same time is fine (201), no description (null)", r.status === 201 && r.json.data.description === null);
  r = await call("POST", "/panel/admin/exams", { classId: 2, subjectId: 1, examDate: "2026-11-12", startTime: "10:00", endTime: "11:00" }, admin);
  const examB2 = r.json?.data?.id;
  r = await call("GET", "/panel/admin/exams", undefined, admin);
  check("admin lists all exams sorted by date (3)", r.status === 200 && r.json?.data?.length === 3 && r.json.data[2].examDate === "2026-11-12");
  r = await call("GET", "/panel/admin/exams?classId=2", undefined, admin);
  check("... and can filter by class (2)", r.json?.data?.length === 2 && r.json.data.every((e: Row) => e.classId === 2));
  check("filter with a bad class id: 400", (await call("GET", "/panel/admin/exams?classId=abc", undefined, admin)).status === 400);

  section("4. Exam rules");
  const post = (b: Row, cookie = admin) => call("POST", "/panel/admin/exams", b, cookie);
  const n = tables.exam.length;
  check("end before start / equal to start: 400", (await post({ ...exam, examDate: "2026-11-20", startTime: "10:00", endTime: "09:00" })).status === 400 && (await post({ ...exam, examDate: "2026-11-20", startTime: "10:00", endTime: "10:00" })).status === 400);
  check("bad time text (8:00, 24:00): 400", (await post({ ...exam, examDate: "2026-11-20", startTime: "8:00" })).status === 400 && (await post({ ...exam, examDate: "2026-11-20", endTime: "24:00" })).status === 400);
  check("bad date (31 Feb, text, missing): 400", (await post({ ...exam, examDate: "2026-02-31" })).status === 400 && (await post({ ...exam, examDate: "فردا" })).status === 400 && (await post({ classId: 1, subjectId: 1, startTime: "08:00", endTime: "09:00" })).status === 400);
  check("unknown class: 404; unknown subject: 404", (await post({ ...exam, examDate: "2026-11-20", classId: 99 })).status === 404 && (await post({ ...exam, examDate: "2026-11-20", subjectId: 99 })).status === 404);
  check("a subject of ANOTHER grade (علوم پنجم in a grade-6 class): 400, but fine in the grade-5 class (201)", (await post({ ...exam, examDate: "2026-11-20", subjectId: 3 })).status === 400 && (await post({ classId: 3, subjectId: 3, examDate: "2026-11-20", startTime: "08:00", endTime: "09:00" })).status === 201);
  check("an inactive subject: 400", (await post({ ...exam, examDate: "2026-11-20", subjectId: 4 })).status === 400);
  check("unknown field / classId as text: 400", (await post({ ...exam, examDate: "2026-11-20", room: 5 })).status === 400 && (await post({ ...exam, examDate: "2026-11-20", classId: "1" })).status === 400);
  r = await post({ ...exam, subjectId: 2, startTime: "09:00", endTime: "10:00" });
  check("overlap with another exam of the SAME class (09:00–10:00 vs 08:00–09:30): 409 with a message", r.status === 409 && /امتحان/.test(r.json?.message ?? ""), `${r.status} ${r.text.slice(0, 150)}`);
  check("an exam that starts exactly when the other ends (09:30) is fine (201)", (await post({ ...exam, subjectId: 2, startTime: "09:30", endTime: "10:30", description: null })).status === 201);
  check("... the refused attempts left nothing behind (3 + grade-5 exam + touching = 5)", tables.exam.length === n + 2, `${tables.exam.length} vs ${n + 2}`);
  const touching = tables.exam.find((e) => e.startTime === "09:30" && e.classId === 1)!.id;

  section("5. Edit and delete");
  r = await call("PATCH", `/panel/admin/exams/${examId}`, { startTime: "08:15", description: "فصل ۱ تا ۴" }, admin);
  check("admin edits the time and the description (200), DB changed", r.status === 200 && r.json?.data?.startTime === "08:15" && tables.exam.find((e) => e.id === examId)!.description === "فصل ۱ تا ۴");
  check("an edit does not clash with itself (200)", (await call("PATCH", `/panel/admin/exams/${examId}`, { startTime: "08:15" }, admin)).status === 200);
  check("edit into a clash (end 10:00 would touch the 09:30 exam): 409, nothing changed", (await call("PATCH", `/panel/admin/exams/${examId}`, { endTime: "10:00" }, admin)).status === 409 && tables.exam.find((e) => e.id === examId)!.endTime === "09:30");
  check("end before start: 400 (checked against the stored start too)", (await call("PATCH", `/panel/admin/exams/${examId}`, { endTime: "08:00" }, admin)).status === 400);
  check("move to another date (200)", (await call("PATCH", `/panel/admin/exams/${examId}`, { examDate: "2026-11-11" }, admin)).status === 200 && tables.exam.find((e) => e.id === examId)!.examDate.toISOString().slice(0, 10) === "2026-11-11");
  check("change the subject to a grade-5 subject: 400; to an inactive one: 400; to Persian: 200", (await call("PATCH", `/panel/admin/exams/${examId}`, { subjectId: 3 }, admin)).status === 400 && (await call("PATCH", `/panel/admin/exams/${examId}`, { subjectId: 4 }, admin)).status === 400 && (await call("PATCH", `/panel/admin/exams/${examId}`, { subjectId: 2 }, admin)).status === 200);
  check("the class cannot be changed through an edit (400), empty edit 400, unknown id 404", (await call("PATCH", `/panel/admin/exams/${examId}`, { classId: 2 }, admin)).status === 400 && (await call("PATCH", `/panel/admin/exams/${examId}`, {}, admin)).status === 400 && (await call("PATCH", "/panel/admin/exams/999", { startTime: "08:00" }, admin)).status === 404);
  check("a deactivated subject keeps its OLD exam: the exam can still be edited (time), the list shows it", await (async () => {
    await call("PATCH", "/panel/admin/subjects/2", { isActive: false }, admin);
    const e = await call("PATCH", `/panel/admin/exams/${examId}`, { description: "هنوز درست است" }, admin);
    const l = await call("GET", "/panel/admin/exams?classId=1", undefined, admin);
    await call("PATCH", "/panel/admin/subjects/2", { isActive: true }, admin);
    return e.status === 200 && l.json.data.some((x: Row) => x.id === examId && x.subject === "فارسی");
  })());
  check("admin deletes the touching exam (200): gone from the DB; again: 404", (await call("DELETE", `/panel/admin/exams/${touching}`, undefined, admin)).status === 200 && !tables.exam.some((e) => e.id === touching) && (await call("DELETE", `/panel/admin/exams/${touching}`, undefined, admin)).status === 404);

  section("6. Who sees which exams");
  r = await call("GET", "/panel/student/overview", undefined, student);
  const mine = r.json?.data?.exams ?? [];
  check("student (class A) sees ONLY class A exams (the Persian one that was edited)", r.status === 200 && mine.length === 1 && mine[0].id === examId && mine.every((e: Row) => e.classId === 1), r.text.slice(0, 120));
  r = await call("GET", "/panel/student/overview", undefined, classless);
  check("a student without a class: exams = [] (200)", r.status === 200 && Array.isArray(r.json?.data?.exams) && r.json.data.exams.length === 0);
  r = await call("GET", "/panel/parent/children/1/overview", undefined, parent);
  check("parent: child 1's exams are class A's", r.status === 200 && r.json.data.exams.length === 1 && r.json.data.exams[0].className === "ششم الف");
  r = await call("GET", "/panel/parent/children/2/overview", undefined, parent);
  check("parent: child 2's exams are class B's (2), separately", r.status === 200 && r.json.data.exams.length === 2 && r.json.data.exams.every((e: Row) => e.className === "ششم ب"));
  check("a parent cannot see another family's child (403)", (await call("GET", "/panel/parent/children/1/overview", undefined, parent2)).status === 403);
  r = await call("GET", "/panel/teacher/exams", undefined, teacher1);
  check("teacher 1 (homeroom of A) sees all of class A's exams (1)", r.status === 200 && r.json.data.length === 1 && r.json.data[0].className === "ششم الف", r.text.slice(0, 150));
  r = await call("GET", "/panel/teacher/exams", undefined, teacher2);
  check("teacher 2 (teaches PERSIAN in class B) sees only the Persian exam of B — not the Math exam of B, not class A", r.status === 200 && r.json.data.length === 1 && r.json.data[0].id === examB && r.json.data[0].subject === "فارسی", r.text.slice(0, 200));
  r = await call("GET", "/panel/teacher/exams", undefined, teacher3);
  check("a teacher with no class and no lesson sees nothing ([])", r.status === 200 && r.json.data.length === 0);
  check("the exam lists are closed to the wrong roles (teacher route: student 403; student route: teacher 403; no login 401)", (await call("GET", "/panel/teacher/exams", undefined, student)).status === 403 && (await call("GET", "/panel/student/overview", undefined, teacher1)).status === 403 && (await call("GET", "/panel/teacher/exams")).status === 401);
  void examB2;

  section("7. Permissions are checked by the BACKEND");
  const before = JSON.stringify([tables.exam, tables.subject]);
  const attempts: [string, string, unknown?][] = [
    ["GET", "/panel/admin/exams"], ["POST", "/panel/admin/exams", { ...exam, examDate: "2026-12-01" }], ["PATCH", `/panel/admin/exams/${examId}`, { startTime: "07:00", endTime: "07:30" }], ["DELETE", `/panel/admin/exams/${examId}`],
    ["POST", "/panel/admin/subjects", { title: "هک" }], ["PATCH", "/panel/admin/subjects/1", { title: "هک شد" }], ["GET", "/panel/admin/subjects"],
  ];
  for (const [who, cookie] of [["staff without permission", noPerm], ["teacher", teacher1], ["student", student], ["parent", parent]] as [string, string][]) {
    const codes: number[] = [];
    for (const [m, p, b] of attempts) codes.push((await call(m, p, b, cookie)).status);
    check(`${who}: every exam / subject API is refused (403)`, codes.every((c) => c === 403), codes.join(","));
  }
  const noLogin: number[] = [];
  for (const [m, p, b] of attempts) noLogin.push((await call(m, p, b)).status);
  check("no login: 401 everywhere", noLogin.every((c) => c === 401), noLogin.join(","));
  check("... and nothing was changed by any of those attempts", JSON.stringify([tables.exam, tables.subject]) === before);
  const subjCodes: number[] = [];
  for (const [m, p, b] of attempts.slice(0, 4)) subjCodes.push((await call(m, p, b, subjStaff)).status);
  check("staff with ONLY MANAGE_SUBJECTS cannot touch exams (403 x4)", subjCodes.every((c) => c === 403), subjCodes.join(","));
  check("... but he manages subjects: create 201, edit 200, list 200", (await call("POST", "/panel/admin/subjects", { title: "قرآن" }, subjStaff)).status === 201 && (await call("PATCH", "/panel/admin/subjects/1", { isActive: true }, subjStaff)).status === 200 && (await call("GET", "/panel/admin/subjects", undefined, subjStaff)).status === 200);
  const examCodes = [(await call("POST", "/panel/admin/subjects", { title: "هک" }, examStaff)).status, (await call("PATCH", "/panel/admin/subjects/1", { title: "هک شد" }, examStaff)).status];
  check("staff with ONLY MANAGE_EXAMS cannot change subjects (403 x2) ...", examCodes.every((c) => c === 403), examCodes.join(","));
  check("... but may READ the subjects and the classes (for the exam form) (200 x2)", (await call("GET", "/panel/admin/subjects", undefined, examStaff)).status === 200 && (await call("GET", "/panel/admin/classes", undefined, examStaff)).status === 200);
  check("... and may not read the class teachers / change classes (403)", (await call("GET", "/panel/admin/classes/teachers", undefined, examStaff)).status === 403 && (await call("POST", "/panel/admin/classes", { name: "هک", gradeLevel: 6, academicYear: "1405-1406" }, examStaff)).status === 403);
  const c = await post({ ...exam, examDate: "2026-12-02" }, examStaff);
  const e = await call("PATCH", `/panel/admin/exams/${c.json?.data?.id}`, { endTime: "10:00" }, examStaff);
  const d = await call("DELETE", `/panel/admin/exams/${c.json?.data?.id}`, undefined, examStaff);
  check("... and manages exams: create 201, edit 200, delete 200", c.status === 201 && e.status === 200 && d.status === 200);
  r = await call("PATCH", "/panel/admin/staff/5/permissions", { permissions: ["EXAMS_CREATE"] }, admin);
  check("admin gives EXAMS_CREATE to the powerless staff member (200); the new names are accepted", r.status === 200 && r.json?.data?.permissions?.includes("EXAMS_CREATE"));
  check("... effective at once: he can create an exam (201), still not a subject (403)", (await post({ ...exam, examDate: "2026-12-03" }, noPerm)).status === 201 && (await call("POST", "/panel/admin/subjects", { title: "هک" }, noPerm)).status === 403);
  check("a staff member cannot give himself MANAGE_SUBJECTS (403)", (await call("PATCH", "/panel/admin/staff/5/permissions", { permissions: ["MANAGE_SUBJECTS"] }, noPerm)).status === 403);

  section("8. No account secrets in any answer");
  for (const p of ["/panel/admin/exams", "/panel/admin/subjects", "/panel/teacher/exams"]) await call("GET", p, undefined, p.startsWith("/panel/teacher") ? teacher1 : admin);
  const all = texts.join("\n");
  const forbidden = ["passwordHash", "password", "permissions", "mustChangePassword", "$2a$", "$2b$", "09120000001", "userId"];
  const leaked = forbidden.filter((w) => all.includes(w));
  check("no passwordHash / permissions / phone / user id in the subject, exam and overview answers", leaked.length === 0, leaked.join(", "));

  console.log(`\n${failed === 0 ? "ALL GOOD" : "SOME CHECKS FAILED"}:  ${passed} passed, ${failed} failed.`);
  server.close();
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => { console.error("Test crashed:", e); process.exit(1); });
