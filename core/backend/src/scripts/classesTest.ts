/**
 * Offline test of the class management (step 6, classes): list / create / edit / delete classes, see a class' students,
 * put a student into a class and move him to another one, and the permission that protects all of it.
 * NO database and NO running server needed: MySQL is replaced by a small in-memory fake (unique indexes give
 * P2002 errors, a failed transaction is undone). The real Express app, the real middleware and the real services run.
 *
 * Run:  npm run classes:test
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
const tables: Record<string, Row[]> = { user: [], teacher: [], parent: [], student: [], enrollment: [], contactMessage: [], schoolClass: [], news: [], event: [], parentStudent: [], newsCategory: [], eventCategory: [], classSubject: [], exam: [], homework: [], grade: [], attendance: [], subject: [], gradeLevel: [], teachingAssignment: [], schoolInfo: [], featureSetting: [] };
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
    if (key === "AND") return (cond as Row[]).every((c) => matches(row, c));
    if (key === "teachingAssignments" && cond !== null && typeof cond === "object" && "some" in cond)
      return tables.teachingAssignment.some((x) => x.classId === row.id && matches(x, (cond as Row).some));
    if (key === "classSubjects" && cond !== null && typeof cond === "object" && "some" in cond)
      return tables.classSubject.some((x) => x.classId === row.id && matches(x, (cond as Row).some));
    const v = row[key];
    if (cond !== null && typeof cond === "object" && !(cond instanceof Date)) {
      if ("is" in cond && key === "user") { const u = tables.user.find((x) => x.id === row.userId); return !!u && matches(u, cond.is); }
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
  student: { class: (s) => tables.schoolClass.find((c) => c.id === s.classId) ?? null },
  teacher: { user: (t) => tables.user.find((u) => u.id === t.userId) ?? null },
  parent: {
    user: (p) => tables.parent && (tables.user.find((u) => u.id === p.userId) ?? null),
    children: (p) => tables.parentStudent.filter((l) => l.parentId === p.id).map((l) => ({ ...l, student: tables.student.find((s) => s.id === l.studentId) })),
  },
};
const relatedTable: Record<string, string> = { students: "student", homeroomTeacher: "teacher", student: "student", teacher: "teacher", parent: "parent", user: "user", class: "schoolClass" };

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
  put("teacher", { id: 1, userId: 2, firstName: "محمد", lastName: "احمدی", position: "معلم ششم" });
  put("teacher", { id: 2, userId: null, firstName: "زهرا", lastName: "کریمی", position: "معلم اول" });
  put("teacher", { id: 3, userId: null, firstName: "مخفی", lastName: "بی‌حساب", position: "-", isActive: false });
  put("user", { id: 4, phone: null, passwordHash: hash("Student@12345"), role: "STUDENT", firstName: "علی", lastName: "رضایی" });
  put("student", { id: 1, userId: 4, firstName: "علی", lastName: "رضایی", studentCode: "1405-6-001", nationalCode: "0013542419", gradeLevel: 6, isActive: true, classId: null });
  put("user", { id: 8, phone: null, passwordHash: hash("Student@12345"), role: "STUDENT", firstName: "سارا", lastName: "محمدی" });
  put("student", { id: 2, userId: 8, firstName: "سارا", lastName: "محمدی", studentCode: "1405-5-001", nationalCode: "0013542427", gradeLevel: 5, isActive: true, classId: null });
  // staff: nothing / only classes (MANAGE_STUDENTS) / only enrollments
  put("user", { id: 5, phone: "09125550005", passwordHash: hash("Staff-Pass-5"), role: "STAFF", firstName: "بی", lastName: "دسترسی", position: "دفتر", permissions: [] });
  put("user", { id: 6, phone: "09125550006", passwordHash: hash("Staff-Pass-6"), role: "STAFF", firstName: "معاون", lastName: "آموزشی", position: "معاون", permissions: ["MANAGE_STUDENTS"] });
  put("user", { id: 7, phone: "09125550007", passwordHash: hash("Staff-Pass-7"), role: "STAFF", firstName: "ثبت", lastName: "نام", position: "ثبت‌نام", permissions: ["MANAGE_ENROLLMENTS"] });

  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  const texts: string[] = [];
  async function call(method: string, path: string, body?: unknown, cookie?: string) {
    const res = await fetch(base + path, { method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await res.text();
    if (res.ok && method === "GET" && /^\/panel\/admin\/(classes|students)/.test(path)) texts.push(text);
    let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json, text, cookie: res.headers.getSetCookie?.()[0]?.split(";")[0] as string | undefined };
  }
  const login = async (identifier: string, password: string) => (await call("POST", "/auth/login", { identifier, password })).cookie!;
  const admin = await login("09120000001", "Admin@12345");
  const noPerm = await login("09125550005", "Staff-Pass-5");
  const classesStaff = await login("09125550006", "Staff-Pass-6");
  const enrollStaff = await login("09125550007", "Staff-Pass-7");
  const student = await login("1405-6-001", "Student@12345");
  const teacher = await login("09120000002", "Teacher@12345");
  let r;

  section("1. Admin lists classes");
  r = await call("GET", "/panel/admin/classes", undefined, admin);
  check("1. admin gets the (still empty) list (200)", r.status === 200 && Array.isArray(r.json?.data) && r.json.data.length === 0, `status ${r.status}`);
  check("... no login: 401", (await call("GET", "/panel/admin/classes")).status === 401);

  section("2. Admin creates classes");
  const body = { name: "ششم الف", gradeLevel: 6, academicYear: "1405-1406", homeroomTeacherId: 1 };
  r = await call("POST", "/panel/admin/classes", body, admin);
  check("2. creates «ششم الف» (201) with its homeroom teacher's name", r.status === 201 && r.json?.data?.name === "ششم الف" && r.json?.data?.homeroomTeacher === "محمد احمدی" && r.json?.data?.studentCount === 0, `${r.status} ${r.text.slice(0, 150)}`);
  const classA = r.json?.data?.id;
  r = await call("POST", "/panel/admin/classes", { ...body, name: "ششم ب", homeroomTeacherId: null }, admin);
  check("creates «ششم ب» without a teacher (201)", r.status === 201 && r.json?.data?.homeroomTeacher === null);
  const classB = r.json?.data?.id;
  r = await call("POST", "/panel/admin/classes", { ...body, name: "پنجم الف", gradeLevel: 5 }, admin);
  const classG5 = r.json?.data?.id;
  check("same name + same year again: 409", (await call("POST", "/panel/admin/classes", body, admin)).status === 409);
  check("bad data: wrong academic year (1405-1407) 400, grade 9 400, empty name 400, unknown field 400", (await call("POST", "/panel/admin/classes", { ...body, name: "x1", academicYear: "1405-1407" }, admin)).status === 400 && (await call("POST", "/panel/admin/classes", { ...body, name: "x2", gradeLevel: 9 }, admin)).status === 400 && (await call("POST", "/panel/admin/classes", { ...body, name: "" }, admin)).status === 400 && (await call("POST", "/panel/admin/classes", { ...body, name: "x3", role: "ADMIN" }, admin)).status === 400);
  check("unknown homeroom teacher: 400", (await call("POST", "/panel/admin/classes", { ...body, name: "x4", homeroomTeacherId: 99 }, admin)).status === 400);
  r = await call("GET", "/panel/admin/classes?gradeLevel=6", undefined, admin);
  check("list can be filtered by grade (2 classes of grade 6)", r.json?.data?.length === 2, JSON.stringify(r.json?.data?.length));
  r = await call("GET", "/panel/admin/classes/teachers", undefined, admin);
  check("teacher choices carry only id + name", r.status === 200 && r.json.data.length >= 1 && r.json.data.every((t: Row) => Object.keys(t).sort().join() === "id,name"), r.text.slice(0, 150));

  section("3. Admin edits a class");
  r = await call("PATCH", `/panel/admin/classes/${classA}`, { homeroomTeacherId: 2, name: "ششم الف (۱)" }, admin);
  check("3. renames + changes the teacher (200)", r.status === 200 && r.json?.data?.name === "ششم الف (۱)" && r.json?.data?.homeroomTeacher === "زهرا کریمی", `${r.status} ${r.text.slice(0, 150)}`);
  check("... and the DB row changed", tables.schoolClass.find((c) => c.id === classA)!.homeroomTeacherId === 2);
  check("rename to a name that exists in that year: 409", (await call("PATCH", `/panel/admin/classes/${classA}`, { name: "ششم ب" }, admin)).status === 409);
  check("edit a class that does not exist: 404", (await call("PATCH", "/panel/admin/classes/9999", { name: "کلاس تست" }, admin)).status === 404);
  check("bad id: 400", (await call("PATCH", "/panel/admin/classes/abc", { name: "q" }, admin)).status === 400);

  section("4. Assign a classless student");
  r = await call("GET", "/panel/admin/students?unassigned=true", undefined, admin);
  check("the students list can show only students WITHOUT a class", r.status === 200 && r.json?.data?.length === 2 && r.json.data.every((s: Row) => s.classId === null), `${r.status} ${r.text.slice(0, 200)}`);
  r = await call("PATCH", "/panel/admin/students/1/class", { classId: classA }, admin);
  check("5. student 1 gets class A (200) and the answer names it", r.status === 200 && r.json?.data?.classId === classA && r.json?.data?.className === "ششم الف (۱)", `${r.status} ${r.text.slice(0, 200)}`);
  check("... DB: student.classId = A", tables.student.find((s) => s.id === 1)!.classId === classA);
  r = await call("PATCH", "/panel/admin/students/2/class", { classId: classA }, admin);
  check("a grade-5 student cannot join a grade-6 class (400)", r.status === 400, String(r.status));
  check("student 2 is unchanged", tables.student.find((s) => s.id === 2)!.classId === null);
  check("unknown class 404, unknown student 404, bad body 400", (await call("PATCH", "/panel/admin/students/1/class", { classId: 9999 }, admin)).status === 404 && (await call("PATCH", "/panel/admin/students/999/class", { classId: classA }, admin)).status === 404 && (await call("PATCH", "/panel/admin/students/1/class", { classId: "x" }, admin)).status === 400 && (await call("PATCH", "/panel/admin/students/1/class", {}, admin)).status === 400);

  r = await call("GET", "/panel/admin/classes", undefined, admin);
  check("the full class list (what the move box shows) has every class with its grade", r.json?.data?.length === 3 && r.json.data.every((c: Row) => typeof c.gradeLevel === "number" && c.name && c.academicYear));
  r = await call("PATCH", "/panel/admin/students/2/class", { classId: classA }, admin);
  check("a class of ANOTHER grade is refused with a clear message (400)", r.status === 400 && /پایه/.test(r.json?.message ?? ""), r.text.slice(0, 160));

  section("5. A class and its students");
  r = await call("GET", `/panel/admin/classes/${classA}`, undefined, admin);
  check("4. class A shows its teacher and its 1 student", r.status === 200 && r.json?.data?.homeroomTeacher === "زهرا کریمی" && r.json.data.students?.length === 1 && r.json.data.students[0].studentCode === "1405-6-001" && r.json.data.studentCount === 1, `${r.status} ${r.text.slice(0, 250)}`);
  check("... a class that does not exist: 404", (await call("GET", "/panel/admin/classes/9999", undefined, admin)).status === 404);
  r = await call("GET", `/panel/admin/students?classId=${classA}`, undefined, admin);
  check("the students list can be filtered by class, and every row says the class", r.json?.data?.length === 1 && r.json.data[0].className === "ششم الف (۱)", r.text.slice(0, 250));
  r = await call("GET", "/panel/student/overview", undefined, student);
  check("the STUDENT's own API already shows class A", r.status === 200 && r.json?.data?.student?.class?.id === classA && r.json.data.student.class.name === "ششم الف (۱)", `${r.status} ${r.text.slice(0, 250)}`);

  section("6. Move the student from A to B");
  check("a class with students cannot change its grade (409)", (await call("PATCH", `/panel/admin/classes/${classA}`, { gradeLevel: 5 }, admin)).status === 409);
  check("a class with students cannot be deleted (409)", (await call("DELETE", `/panel/admin/classes/${classA}`, undefined, admin)).status === 409 && tables.schoolClass.some((c) => c.id === classA));
  r = await call("PATCH", "/panel/admin/students/1/class", { classId: classB }, admin);
  check("6. moved A → B (200)", r.status === 200 && r.json?.data?.classId === classB && r.json.data.className === "ششم ب", `${r.status} ${r.text.slice(0, 200)}`);
  check("7. DB: student.classId is now B (and not A)", tables.student.find((s) => s.id === 1)!.classId === classB);
  r = await call("GET", `/panel/admin/classes/${classB}`, undefined, admin);
  check("8. admin API: class B now has him", r.json?.data?.students?.length === 1 && r.json.data.students[0].id === 1 && r.json.data.studentCount === 1);
  r = await call("GET", `/panel/admin/classes/${classA}`, undefined, admin);
  check("8. admin API: class A is empty again", r.json?.data?.students?.length === 0 && r.json.data.studentCount === 0);
  r = await call("GET", "/panel/student/overview", undefined, student);
  check("8. STUDENT API: his class is now «ششم ب» (no old value)", r.json?.data?.student?.class?.id === classB && r.json.data.student.class.name === "ششم ب", r.text.slice(0, 250));
  r = await call("PATCH", "/panel/admin/students/1/class", { classId: null }, admin);
  check("classId null takes him out of the class", r.status === 200 && r.json?.data?.classId === null && tables.student.find((s) => s.id === 1)!.classId === null);
  await call("PATCH", "/panel/admin/students/1/class", { classId: classB }, admin);

  section("7. Delete only when safe");
  check("a class with a subject plan cannot be deleted (409)", await (async () => { tables.classSubject.push({ id: 1, classId: classG5 }); const s = (await call("DELETE", `/panel/admin/classes/${classG5}`, undefined, admin)).status; tables.classSubject.length = 0; return s === 409; })());
  check("an empty class is deleted (200) and is gone from the DB", (await call("DELETE", `/panel/admin/classes/${classG5}`, undefined, admin)).status === 200 && !tables.schoolClass.some((c) => c.id === classG5));
  check("deleting it again: 404", (await call("DELETE", `/panel/admin/classes/${classG5}`, undefined, admin)).status === 404);

  section("8. Permissions are checked by the BACKEND");
  const classesBefore = JSON.stringify(tables.schoolClass);
  const studentsBefore = JSON.stringify(tables.student);
  const attempts: [string, string, unknown?][] = [
    ["GET", "/panel/admin/classes"], ["GET", `/panel/admin/classes/${classA}`], ["GET", "/panel/admin/classes/teachers"],
    ["POST", "/panel/admin/classes", { ...body, name: "هک" }], ["PATCH", `/panel/admin/classes/${classA}`, { name: "هک شد!" }],
    ["DELETE", `/panel/admin/classes/${classA}`], ["PATCH", "/panel/admin/students/1/class", { classId: classA }],
  ];
  for (const [who, cookie] of [["staff without permission", noPerm], ["student", student], ["teacher", teacher]] as [string, string][]) {
    const codes: number[] = [];
    for (const [m, p, b] of attempts) codes.push((await call(m, p, b, cookie)).status);
    check(`9. ${who}: every class API is refused (403)`, codes.every((c) => c === 403), codes.join(","));
  }
  const noLogin: number[] = [];
  for (const [m, p, b] of attempts) noLogin.push((await call(m, p, b)).status);
  check("no login at all: 401 everywhere", noLogin.every((c) => c === 401), noLogin.join(","));
  check("... and nothing was changed by any of those attempts", JSON.stringify(tables.schoolClass) === classesBefore && JSON.stringify(tables.student) === studentsBefore);
  const enrollCodes = [(await call("GET", "/panel/admin/classes", undefined, enrollStaff)).status, (await call("POST", "/panel/admin/classes", { ...body, name: "هک" }, enrollStaff)).status, (await call("PATCH", "/panel/admin/students/1/class", { classId: classA }, enrollStaff)).status];
  check("staff with only MANAGE_ENROLLMENTS may READ the class list (for the approval box) but not change anything", enrollCodes.join() === "200,403,403", enrollCodes.join(","));
  r = await call("PATCH", "/panel/admin/classes/" + classA, { name: "ششم الف" }, classesStaff);
  check("staff with MANAGE_STUDENTS can edit a class (200)", r.status === 200);
  check("... and move a student (200)", (await call("PATCH", "/panel/admin/students/1/class", { classId: classA }, classesStaff)).status === 200);
  r = await call("PATCH", "/panel/admin/staff/5/permissions", { permissions: ["CLASSES_CREATE", "CLASSES_EDIT"] }, admin);
  check("admin gives CLASSES_CREATE + CLASSES_EDIT to the powerless staff member", r.status === 200);
  check("... effective at once: he can now create a class (201)", (await call("POST", "/panel/admin/classes", { ...body, name: "ششم ج", homeroomTeacherId: null }, noPerm)).status === 201);

  section("10. A teacher created by the admin shows up in the class teacher list (the Task 8 bug)");
  r = await call("POST", "/panel/admin/staff", { firstName: "نرگس", lastName: "تازه‌وارد", phone: "09127770001", nationalCode: "0499370899", position: "معلم علوم", role: "TEACHER" }, admin);
  check("1. admin creates a NEW teacher account (201)", r.status === 201, `${r.status} ${r.text.slice(0, 150)}`);
  const fresh = tables.teacher.find((t) => t.firstName === "نرگس");
  check("2. the Teacher row is saved in the DB (public profile still hidden: isActive false, linked to a user)", !!fresh && fresh.isActive === false && fresh.userId !== null);
  r = await call("GET", "/panel/admin/classes/teachers", undefined, admin);
  const ids = (r.json?.data ?? []).map((t: Row) => t.id);
  check("3-4. GET /classes/teachers contains the new teacher", r.status === 200 && ids.includes(fresh!.id), r.text.slice(0, 200));
  check("... and still the old ones (teacher 1 with account, teacher 2 without account)", ids.includes(1) && ids.includes(2));
  check("... but NOT a hidden teacher who has no account (3)", !ids.includes(3));
  check("7. each row has only id + name (no user, phone, password, permissions)", r.json.data.every((t: Row) => Object.keys(t).sort().join() === "id,name") && !/password|permissions|phone|userId/.test(r.text));
  r = await call("POST", "/panel/admin/classes", { ...body, name: "ششم د", homeroomTeacherId: fresh!.id }, admin);
  check("6. the new teacher can be chosen as the homeroom teacher of a NEW class (201)", r.status === 201 && r.json?.data?.homeroomTeacher === "نرگس تازه‌وارد", `${r.status} ${r.text.slice(0, 150)}`);
  const classD = r.json?.data?.id;
  r = await call("PATCH", `/panel/admin/classes/${classB}`, { homeroomTeacherId: fresh!.id }, admin);
  check("6. ... and of an EXISTING class (edit, 200)", r.status === 200 && r.json?.data?.homeroomTeacher === "نرگس تازه‌وارد" && tables.schoolClass.find((c) => c.id === classB)!.homeroomTeacherId === fresh!.id);
  check("a teacher who is hidden AND has no account is refused (400)", (await call("PATCH", `/panel/admin/classes/${classB}`, { homeroomTeacherId: 3 }, admin)).status === 400);
  check("admin deactivates the new teacher's account (200)", (await call("PATCH", `/panel/admin/staff/${fresh!.userId}/status`, { isActive: false }, admin)).status === 200);
  r = await call("GET", "/panel/admin/classes/teachers", undefined, admin);
  check("... he disappears from the list and cannot be chosen any more (400)", !(r.json?.data ?? []).some((t: Row) => t.id === fresh!.id) && (await call("PATCH", `/panel/admin/classes/${classA}`, { homeroomTeacherId: fresh!.id }, admin)).status === 400);
  check("... but a class that already has him can still be edited (name change, 200)", (await call("PATCH", `/panel/admin/classes/${classD}`, { name: "ششم د (۱)" }, admin)).status === 200);

  section("9. No account secrets in any answer");
  for (const p of ["/panel/admin/classes", `/panel/admin/classes/${classA}`, `/panel/admin/classes/${classB}`, "/panel/admin/classes/teachers", "/panel/admin/students", "/panel/admin/students?unassigned=true"]) await call("GET", p, undefined, admin);
  await call("PATCH", "/panel/admin/students/1/class", { classId: classB }, admin);
  const all = texts.join("\n");
  const forbidden = ["passwordHash", "password", "permissions", "mustChangePassword", "$2a$", "$2b$", "09120000001", "09125550006"];
  const leaked = forbidden.filter((w) => all.includes(w));
  check("10. no passwordHash / password / permissions / hash / phone in the class answers", leaked.length === 0, leaked.join(", "));

  section("10. Teachers of a class, subject by subject (TeachingAssignment)");
  tables.subject.push(
    { id: 1, title: "ریاضی", gradeLevel: 6, isActive: true },
    { id: 2, title: "ورزش", gradeLevel: null, isActive: true },
    { id: 3, title: "فارسی پنجم", gradeLevel: 5, isActive: true },
    { id: 4, title: "درس قدیمی", gradeLevel: 6, isActive: false }
  );
  r = await call("GET", `/panel/admin/classes/${classA}/teachers`, undefined, admin);
  check("GET: homeroom + only active subjects of grade 6 / all grades, nobody assigned yet",
    r.status === 200 && r.json.data.homeroomTeacherId === 2 && r.json.data.subjects.length === 2 && r.json.data.subjects.every((x: Row) => x.teacherId === null), r.text.slice(0, 250));
  r = await call("PUT", `/panel/admin/classes/${classA}/teachers`, { assignments: [{ subjectId: 1, teacherId: 1 }] }, admin);
  check("PUT assigns teacher 1 to Math; the other subject stays unassigned",
    r.status === 200 && r.json.data.subjects.find((x: Row) => x.subjectId === 1).teacherId === 1 && r.json.data.subjects.find((x: Row) => x.subjectId === 2).teacherId === null, r.text.slice(0, 250));
  check("PUT a subject of another grade / an inactive subject / an inactive teacher / an unknown teacher: 400",
    (await call("PUT", `/panel/admin/classes/${classA}/teachers`, { assignments: [{ subjectId: 3, teacherId: 1 }] }, admin)).status === 400 &&
    (await call("PUT", `/panel/admin/classes/${classA}/teachers`, { assignments: [{ subjectId: 4, teacherId: 1 }] }, admin)).status === 400 &&
    (await call("PUT", `/panel/admin/classes/${classA}/teachers`, { assignments: [{ subjectId: 2, teacherId: 3 }] }, admin)).status === 400 &&
    (await call("PUT", `/panel/admin/classes/${classA}/teachers`, { assignments: [{ subjectId: 2, teacherId: 99 }] }, admin)).status === 400);
  r = await call("PUT", `/panel/admin/classes/${classA}/teachers`, { assignments: [{ subjectId: 1, teacherId: null }] }, admin);
  check("PUT teacherId null removes the assignment", r.status === 200 && r.json.data.subjects.every((x: Row) => x.teacherId === null) && tables.teachingAssignment.length === 0);
  r = await call("POST", `/panel/admin/classes/${classA}/teachers/homeroom-all`, {}, admin);
  check("homeroom-all assigns the homeroom teacher (2) to every subject",
    r.status === 200 && r.json.data.subjects.length === 2 && r.json.data.subjects.every((x: Row) => x.teacherId === 2), r.text.slice(0, 250));
  const noHomeroom = (await call("POST", "/panel/admin/classes", { name: "ششم ه", gradeLevel: 6, academicYear: "1405-1406", homeroomTeacherId: null }, admin)).json?.data?.id;
  check("homeroom-all on a class without a homeroom teacher: 400", (await call("POST", `/panel/admin/classes/${noHomeroom}/teachers/homeroom-all`, {}, admin)).status === 400);
  check("no permission: GET/PUT teachers 403 for staff without classes permission",
    (await call("GET", `/panel/admin/classes/${classA}/teachers`, undefined, enrollStaff)).status === 403 &&
    (await call("PUT", `/panel/admin/classes/${classA}/teachers`, { assignments: [] }, enrollStaff)).status === 403);
  check("unknown class: 404", (await call("GET", "/panel/admin/classes/9999/teachers", undefined, admin)).status === 404);

  console.log(`\n${failed === 0 ? "ALL GOOD" : "SOME CHECKS FAILED"}:  ${passed} passed, ${failed} failed.`);
  server.close();
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => { console.error("Test crashed:", e); process.exit(1); });
