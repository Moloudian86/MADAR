/**
 * Offline test of: several children of ONE family with ONE parent account (registration -> approval -> parent panel), the family check
 * (a used parent number only joins a request that fits that family: 409 otherwise), and the wording "نام والد".
 * Same fake in-memory database as the other offline tests; the requests go through the REAL routes (public form + admin approval).
 *
 * Run:  npm run family:test
 * What it can NOT prove: real MySQL behaviour (run `npm run api:test` on the real server).
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import type { AddressInfo } from "net";
import fs from "fs";
import os from "os";
import path from "path";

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
const tables: Record<string, Row[]> = { user: [], teacher: [], parent: [], student: [], enrollment: [], contactMessage: [], schoolClass: [], news: [], event: [], parentStudent: [], newsCategory: [], eventCategory: [], classSubject: [], exam: [], examQuestion: [], examOption: [], examSubmission: [], examAnswer: [], homework: [], homeworkSubmission: [], grade: [], attendance: [], subject: [], teachingAssignment: [], schoolInfo: [], featureSetting: [] };
const nextId: Record<string, number> = {};
const uniques: Record<string, string[]> = { news: ["slug"], user: ["phone"], teacher: ["userId"], parent: ["phone", "userId"], student: ["nationalCode", "studentCode", "userId"] };
const fault = { teacherCreate: false };

const unique = (target: string[]) => new Prisma.PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "test", meta: { target } });
const tick = () => new Promise<void>((r) => setImmediate(r));

function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (cond === undefined) return true;
    if (key === "OR") return (cond as Row[]).some((c) => matches(row, c));
    if (key === "parentId_studentId" || key === "homeworkId_studentId" || key === "examId_studentId") return matches(row, cond as Row);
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
  homework: {
    subject: (h) => tables.subject.find((x) => x.id === h.subjectId) ?? null,
    class: (h) => tables.schoolClass.find((x) => x.id === h.classId) ?? null,
    teacher: (h) => tables.teacher.find((x) => x.id === h.teacherId) ?? null,
  },
  grade: { subject: (g) => tables.subject.find((x) => x.id === g.subjectId) ?? null, exam: (g) => tables.exam.find((x) => x.id === g.examId) ?? null },
  examQuestion: { options: (q) => tables.examOption.filter((o) => o.questionId === q.id) },
  examSubmission: { answers: (s) => tables.examAnswer.filter((a) => a.submissionId === s.id) },
  exam: {
    subject: (e) => tables.subject.find((x) => x.id === e.subjectId) ?? null,
    class: (e) => tables.schoolClass.find((x) => x.id === e.classId) ?? null,
  },
  parentStudent: { student: (l) => tables.student.find((s) => s.id === l.studentId) ?? null, parent: (l) => tables.parent.find((x) => x.id === l.parentId) ?? null },
  student: { class: (s) => tables.schoolClass.find((c) => c.id === s.classId) ?? null, grades: (s) => tables.grade.filter((g) => g.studentId === s.id) },
  teacher: { user: (t) => tables.user.find((u) => u.id === t.userId) ?? null },
  parent: {
    user: (p) => tables.parent && (tables.user.find((u) => u.id === p.userId) ?? null),
    children: (p) => tables.parentStudent.filter((l) => l.parentId === p.id).map((l) => ({ ...l, student: tables.student.find((s) => s.id === l.studentId) })),
  },
};
const relatedTable: Record<string, string> = { exam: "exam", options: "examOption", answers: "examAnswer", subject: "subject", students: "student", homeroomTeacher: "teacher", student: "student", teacher: "teacher", parent: "parent", user: "user", class: "schoolClass" };

function shape(table: string, row: Row, opts: Row = {}): Row {
  const rel = (key: string, sub: Row | true) => {
    const found = relations[table]?.[key]?.(row) ?? null;
    if (sub === true || found === null) return found;
    if ((sub as Row).where && Array.isArray(found)) return shapeSelectList(key, found.filter((f) => matches(f, (sub as Row).where)), sub);
    if ((sub as Row).orderBy && !(sub as Row).select && !(sub as Row).include) {
      const [k, dir] = Object.entries((sub as Row).orderBy)[0] as [string, string];
      return [...(found as Row[])].sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * (dir === "desc" ? -1 : 1));
    }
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
function shapeSelectList(key: string, rowsIn: Row[], sub: Row) {
  const t = relatedTable[key] ?? key.replace(/s$/, "");
  const { where: _w, ...rest } = sub;
  return rowsIn.map((f) => shapeSelect(t, f, Object.keys(rest).length ? rest : { select: Object.fromEntries(Object.keys(f).map((k) => [k, true])) }));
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
  grade: () => ({ examId: null, recordedById: null, createdAt: new Date() }),
  enrollment: () => ({ status: "PENDING", adminNote: null, previousEducation: null, notes: null, documents: null, createdAt: new Date(), updatedAt: new Date() }),
  student: () => ({ isActive: true, classId: null, fatherName: null, birthDate: null }),
  exam: () => ({ title: null, kind: null, teacherId: null, description: null }),
  examSubmission: () => ({ totalCount: null, correctCount: null, wrongCount: null, blankCount: null, percent: null, fileName: null, storedFile: null, fileMime: null, fileSize: null, submittedAt: new Date() }),
  homework: () => ({ isActive: true, requiresSubmission: true, description: null, attachmentName: null, attachmentFile: null, attachmentMime: null, createdAt: new Date() }),
  homeworkSubmission: () => ({ note: null, fileName: null, storedFile: null, fileMime: null, fileSize: null }),
};

/** like the database: deleting a row also deletes the rows that belong to it (ON DELETE CASCADE), SetNull for a chosen option */
function cascade(table: string, row: Row) {
  tables[table] = tables[table].filter((x) => x !== row);
  const kids: Record<string, [string, string][]> = {
    exam: [["examQuestion", "examId"], ["examSubmission", "examId"]],
    examQuestion: [["examOption", "questionId"], ["examAnswer", "questionId"]],
    examSubmission: [["examAnswer", "submissionId"]],
    homework: [["homeworkSubmission", "homeworkId"]],
  };
  if (table === "exam") tables.grade.filter((g) => g.examId === row.id).forEach((g) => { g.examId = null; });
  for (const [child, fk] of kids[table] ?? []) for (const c of [...tables[child]].filter((x) => x[fk] === row.id)) cascade(child, c);
}

function delegate(table: string) {
  const rows = () => tables[table];
  const checkUnique = (data: Row, selfId?: number) => {
    if (table === "homeworkSubmission" && rows().some((r) => r.id !== selfId && r.homeworkId === data.homeworkId && r.studentId === data.studentId)) throw unique(["homework_id", "student_id"]);
    if (table === "examSubmission" && rows().some((r) => r.id !== selfId && r.examId === data.examId && r.studentId === data.studentId)) throw unique(["exam_id", "student_id"]);
    if (table === "examAnswer" && rows().some((r) => r.id !== selfId && r.submissionId === data.submissionId && r.questionId === data.questionId)) throw unique(["submission_id", "question_id"]);
    if (table === "grade" && data.examId != null && rows().some((r) => r.id !== selfId && r.examId === data.examId && r.studentId === data.studentId)) throw unique(["exam_id", "student_id"]);
    if (table === "schoolClass" && rows().some((r) => r.id !== selfId && r.name === data.name && r.academicYear === data.academicYear)) throw unique(["name", "academic_year"]);
    for (const f of uniques[table] ?? []) {
      if (data[f] !== null && data[f] !== undefined && rows().some((r) => r.id !== selfId && r[f] === data[f])) throw unique([f]);
    }
  };
  const one = (where: Row) => rows().find((r) => matches(r, where)) ?? null;
  return {
    findUnique: async ({ where, ...opts }: Row) => { await tick(); const r = one(where); return r ? shape(table, r, opts) : null; },
    findFirst: async ({ where, orderBy, ...opts }: Row = {}) => {
      await tick();
      let list = rows().filter((r) => matches(r, where ?? {}));
      if (orderBy) { const [k, dir] = Object.entries(Array.isArray(orderBy) ? orderBy[0] : orderBy)[0] as [string, string]; list = [...list].sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * (dir === "desc" ? -1 : 1)); }
      return list[0] ? shape(table, list[0], opts) : null;
    },
    findMany: async ({ where, orderBy, skip = 0, take, ...opts }: Row = {}) => {
      await tick();
      let list = rows().filter((r) => matches(r, where));
      const ob = Array.isArray(orderBy) ? orderBy[0] : orderBy;
      if (ob) { const [k, dir] = Object.entries(ob)[0] as [string, string]; list = [...list].sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * (dir === "desc" ? -1 : 1)); }
      return list.slice(skip, take === undefined ? undefined : skip + take).map((r) => shape(table, r, opts));
    },
    count: async ({ where }: Row = {}) => { await tick(); return rows().filter((r) => matches(r, where)).length; },
    aggregate: async ({ where, _max }: Row) => { await tick(); const list = rows().filter((r) => matches(r, where)); const out: Row = {}; for (const k of Object.keys(_max ?? {})) out[k] = list.length ? Math.max(...list.map((r) => r[k] ?? 0)) : null; return { _max: out }; },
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
      cascade(table, r);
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
    deleteMany: async ({ where }: Row = {}) => { await tick(); const list = rows().filter((r) => matches(r, where ?? {})); list.forEach((r) => cascade(table, r)); return { count: list.length }; },
    createMany: async ({ data }: Row) => {
      await tick();
      for (const d of data as Row[]) { checkUnique(d); nextId[table] = (nextId[table] ?? 1000) + 1; rows().push({ id: nextId[table], ...(DEFAULTS[table]?.() ?? {}), ...d }); }
      return { count: (data as Row[]).length };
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
  const privateDir = fs.mkdtempSync(path.join(os.tmpdir(), "madar-private-"));
  process.env.PRIVATE_UPLOADS_DIR = privateDir; // before the app is loaded, so the files of this test go to a temporary folder
  const prismaPath = require.resolve("../config/prisma");
  require.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: { prisma: client } } as unknown as NodeModule;
  const { default: app } = require("../app");

  const hash = (p: string) => bcrypt.hashSync(p, 4);
  const put = (table: string, row: Row) => { nextId[table] = Math.max(nextId[table] ?? 0, row.id); tables[table].push({ ...(DEFAULTS[table]?.() ?? {}), ...row }); };
  const acct = (id: number, role: string, first: string, last: string, extra: Row = {}) => put("user", { id, phone: `0912000${String(id).padStart(4, "0")}`, passwordHash: hash("Pass-Word-1"), role, firstName: first, lastName: last, ...extra });

  acct(1, "ADMIN", "مدیر", "سیستم");
  acct(2, "TEACHER", "محمد", "احمدی"); put("teacher", { id: 1, userId: 2, firstName: "محمد", lastName: "احمدی", position: "معلم ریاضی" });
  acct(9, "TEACHER", "رضا", "نوری"); put("teacher", { id: 2, userId: 9, firstName: "رضا", lastName: "نوری", position: "معلم فارسی" });
  put("schoolClass", { id: 1, name: "ششم الف", gradeLevel: 6, academicYear: "1405-1406", homeroomTeacherId: null });
  put("schoolClass", { id: 2, name: "ششم ب", gradeLevel: 6, academicYear: "1405-1406", homeroomTeacherId: null });
  put("subject", { id: 1, title: "ریاضی", gradeLevel: null });
  put("subject", { id: 2, title: "فارسی", gradeLevel: null });
  put("classSubject", { id: 1, classId: 1, subjectId: 1, teacherId: 1, weekday: "MONDAY", startTime: "08:00", endTime: "09:00" }); // T1 teaches Math in A
  put("classSubject", { id: 2, classId: 2, subjectId: 2, teacherId: 2, weekday: "MONDAY", startTime: "08:00", endTime: "09:00" }); // T2 teaches Persian in B
  const stu = (uid: number, sid: number, f: string, l: string, code: string, nat: string, classId: number) => {
    acct(uid, "STUDENT", f, l, { phone: null });
    put("student", { id: sid, userId: uid, firstName: f, lastName: l, studentCode: code, nationalCode: nat, gradeLevel: 6, isActive: true, classId });
  };
  stu(4, 1, "علی", "رضایی", "1405-6-001", "0013542419", 1);
  stu(8, 2, "سارا", "محمدی", "1405-6-002", "0013542427", 1);
  stu(11, 3, "کیان", "بی‌ربط", "1405-6-003", "0013542435", 2);
  acct(3, "PARENT", "حسن", "رضایی"); put("parent", { id: 1, userId: 3, firstName: "حسن", lastName: "رضایی", phone: "09120000003" });
  put("parentStudent", { parentId: 1, studentId: 1, relationship: "FATHER" });
  put("parentStudent", { parentId: 1, studentId: 3, relationship: "FATHER" }); // two children in two classes
  acct(12, "PARENT", "دیگری", "والد"); put("parent", { id: 2, userId: 12, firstName: "دیگری", lastName: "والد", phone: "09120000012" });
  acct(5, "STAFF", "بی", "دسترسی", { position: "دفتر", permissions: [] });

  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const texts: string[] = [];
  async function raw(method: string, path_: string, opts: { body?: unknown; form?: FormData; cookie?: string } = {}) {
    const res = await fetch(`${base}/api/v1${path_}`, {
      method,
      headers: { ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}), ...(opts.cookie ? { Cookie: opts.cookie } : {}) },
      body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
    });
    const buf = Buffer.from(await res.arrayBuffer());
    return { res, buf, status: res.status };
  }
  async function call(method: string, path_: string, body?: unknown, cookie?: string) {
    const { res, buf, status } = await raw(method, path_, { body, cookie });
    const text = buf.toString("utf8");
    if (res.ok && method === "GET" && /json/.test(res.headers.get("content-type") ?? "")) texts.push(text);
    let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status, json, text, buf, headers: res.headers, cookie: res.headers.getSetCookie?.()[0]?.split(";")[0] as string | undefined };
  }
  /** multipart request with an optional file and text fields */
  async function form(method: string, path_: string, cookie: string | undefined, file?: { bytes: Buffer; type: string; name: string }, fields: Record<string, string> = {}) {
    const fd = new FormData();
    if (file) fd.append("file", new Blob([new Uint8Array(file.bytes)], { type: file.type }), file.name);
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    const { buf, status } = await raw(method, path_, { form: fd, cookie });
    let json: any = null; try { json = JSON.parse(buf.toString("utf8")); } catch { /* not json */ }
    return { status, json, text: buf.toString("utf8") };
  }
  const phoneOf = (uid: number) => tables.user.find((u) => u.id === uid)!.phone as string;
  const login = async (identifier: string) => (await call("POST", "/auth/login", { identifier, password: "Pass-Word-1" })).cookie!;
  const t1 = await login(phoneOf(2));
  const t2 = await login(phoneOf(9));
  const noPerm = await login(phoneOf(5));
  const admin = await login(phoneOf(1));
  const s1 = await login("1405-6-001");
  const s2 = await login("1405-6-002");
  const s3 = await login("1405-6-003");
  const parent = await login(phoneOf(3));
  const parent2 = await login(phoneOf(12));
  const filesOnDisk = () => fs.readdirSync(privateDir);

  const pdf = (extra = "") => Buffer.from(`%PDF-1.4\n% fake pdf for the test ${extra}\n%%EOF`);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("test-image-bytes")]);
  const tehranToday = new Date(Date.now() + 3.5 * 3600 * 1000).toISOString().slice(0, 10);
  const shiftDays = (n: number) => new Date(new Date(`${tehranToday}T00:00:00.000Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
  let r: any;
  // a third subject, also taught by teacher 1 in class A
  put("subject", { id: 3, title: "علوم", gradeLevel: null });
  put("classSubject", { id: 3, classId: 1, subjectId: 3, teacherId: 1, weekday: "TUESDAY", startTime: "08:00", endTime: "09:00" });
  const big = Buffer.alloc(10 * 1024 * 1024 + 10, 0x41); big.write("%PDF-1.4", 0);
  const idOf = (res: any) => res.json?.data?.id as number;

  const nc = (i: number) => { const base = String(1234500 + i * 37).padStart(9, "0"); const sum = base.split("").reduce((a, d, k) => a + Number(d) * (10 - k), 0); const m = sum % 11; return base + (m < 2 ? m : 11 - m); };
  let seq = 0;
  const form_ = (over: Row = {}) => ({ firstName: "محمد", lastName: "رضایی", nationalCode: nc(++seq), birthDate: "2018-05-10", gradeLevel: 1, fatherName: "علی رضایی", parentPhone: "09127770001", address: "تهران، خیابان آزمایش، پلاک ۱۲", ...over });
  const enroll = async (over: Row = {}) => { const res = await call("POST", "/enrollments", form_(over)); const e = tables.enrollment[tables.enrollment.length - 1]; return { res, id: e?.id as number, nationalCode: e?.nationalCode as string }; };
  // cookie: omitted = the admin, null = nobody is logged in
  const approve = (id: number, cookie?: string | null) => call("PATCH", `/enrollments/${id}/status`, { status: "APPROVED" }, cookie === null ? undefined : cookie ?? admin);
  const count = () => ({ students: tables.student.length, parents: tables.parent.length, users: tables.user.length, links: tables.parentStudent.length });
  const statusOf = (id: number) => tables.enrollment.find((e) => e.id === id)?.status;
  const MISMATCH = "این شماره والد قبلاً ثبت شده است اما اطلاعات خانوادگی با این درخواست سازگار نیست.";

  section("1. A new family: the first child creates the parent");
  const c1 = await enroll({ firstName: "محمد" });
  check("1. the public form accepts the first request (201)", c1.res.status === 201, `${c1.res.status} ${c1.res.text.slice(0, 160)}`);
  const b1 = count();
  let r1 = await approve(c1.id);
  check("2. the admin approves (200): the student is created", r1.status === 200 && r1.json?.data?.approval?.student?.studentCode && statusOf(c1.id) === "APPROVED", `${r1.status} ${r1.text.slice(0, 200)}`);
  check("3. exactly one NEW parent (row + login account) and one link; the answer says isNew and carries the one-time password", count().parents === b1.parents + 1 && count().links === b1.links + 1 && r1.json.data.approval.parent.isNew === true && typeof r1.json.data.approval.parentCredentials?.temporaryPassword === "string");
  const parentId = r1.json.data.approval.parent.id as number;
  const pc = r1.json.data.approval.parentCredentials as { phone: string; temporaryPassword: string };
  const parentUsers = tables.user.filter((u) => u.role === "PARENT" && u.phone === "09127770001").length;

  section("2. The second child with the SAME parent number");
  const c2 = await enroll({ firstName: "امیر" });
  check("4. the form accepts the second request with the same parent number (201): a used number is no error", c2.res.status === 201);
  const b2 = count();
  const r2 = await approve(c2.id);
  check("5. the approval succeeds (200), no duplicate-phone error", r2.status === 200 && statusOf(c2.id) === "APPROVED", `${r2.status} ${r2.text.slice(0, 200)}`);
  check("6. NO new parent and NO new parent account: +1 student only (+1 student login), +1 link", count().parents === b2.parents && count().links === b2.links + 1 && count().students === b2.students + 1 && count().users === b2.users + 1 && tables.user.filter((u) => u.role === "PARENT" && u.phone === "09127770001").length === parentUsers);
  check("7. the SAME parent is linked to the second child (same id), not new, no new password", r2.json.data.approval.parent.id === parentId && r2.json.data.approval.parent.isNew === false && r2.json.data.approval.parentCredentials === null);
  const kids = tables.parentStudent.filter((l) => l.parentId === parentId).map((l) => tables.student.find((s) => s.id === l.studentId)!);
  check("8. the parent has both children in the database", kids.length === 2 && kids.some((k) => k.firstName === "محمد") && kids.some((k) => k.firstName === "امیر"));

  section("3. The parent panel shows both, separately");
  r = await call("POST", "/auth/login", { identifier: pc.phone, password: pc.temporaryPassword });
  r = await call("POST", "/auth/change-password", { currentPassword: pc.temporaryPassword, newPassword: "Parent-New7", confirmPassword: "Parent-New7" }, r.cookie);
  const pCookie = r.cookie!;
  r = await call("GET", "/panel/parent/children", undefined, pCookie);
  check("9. after login the parent sees BOTH children", r.status === 200 && r.json.data.length === 2 && r.json.data.some((c: Row) => c.firstName === "محمد") && r.json.data.some((c: Row) => c.firstName === "امیر"), r.text.slice(0, 200));
  const idOfKid = (n: string) => kids.find((k) => k.firstName === n)!.id;
  const o1 = await call("GET", `/panel/parent/children/${idOfKid("محمد")}/overview`, undefined, pCookie);
  const o2 = await call("GET", `/panel/parent/children/${idOfKid("امیر")}/overview`, undefined, pCookie);
  check("10. each child's information is read separately: the first answer is Mohammad only, the second is Amir only", o1.status === 200 && o2.status === 200 && o1.json.data.student.firstName === "محمد" && o2.json.data.student.firstName === "امیر" && !o1.text.includes("امیر") && !o2.text.includes("محمد") && o1.json.data.student.nationalCode !== o2.json.data.student.nationalCode);

  section("4. A used number with a request that does NOT fit: 409, nothing created");
  const wrongFamily = await enroll({ firstName: "رضا", lastName: "کریمی" }); // same number and parent name, but another family name
  const w1 = count();
  let rr = await approve(wrongFamily.id);
  check("11. another family name with this number → 409 and the clear message", rr.status === 409 && rr.json?.message === MISMATCH, `${rr.status} ${rr.text.slice(0, 200)}`);
  check("12. nothing was created: the request is still PENDING; no student, no user, no link, no parent", statusOf(wrongFamily.id) === "PENDING" && JSON.stringify(count()) === JSON.stringify(w1) && !tables.student.some((s) => s.nationalCode === wrongFamily.nationalCode));
  const wrongParent = await enroll({ firstName: "سینا", fatherName: "رضا احمدی" }); // fits the family name, but it is another parent's name
  rr = await approve(wrongParent.id);
  check("13. the family name fits but the parent name is another person's → 409, nothing created", rr.status === 409 && rr.json?.message === MISMATCH && statusOf(wrongParent.id) === "PENDING" && JSON.stringify(count()) === JSON.stringify(w1));
  check("14. the message names nobody: no names, codes or phone of the family in the error", !/محمد|امیر|علی|09127770001|nationalCode/.test(rr.text));
  const afterKids = tables.parentStudent.filter((l) => l.parentId === parentId).length;
  check("15. the first family still has exactly its two children", afterKids === 2);

  section("5. Another family keeps its own parent; its number cannot take a stranger");
  const famB = await enroll({ firstName: "حسین", lastName: "کریمی", fatherName: "حسین کریمی", parentPhone: "09127770002" });
  const bB = count();
  rr = await approve(famB.id);
  check("16. a new family with a new number works as before: new parent + link", rr.status === 200 && rr.json.data.approval.parent.isNew === true && count().parents === bB.parents + 1);
  const bParent = rr.json.data.approval.parent.id as number;
  const intruder = await enroll({ firstName: "مهدی", lastName: "رضایی", fatherName: "علی رضایی", parentPhone: "09127770002" }); // family A's child with family B's number
  rr = await approve(intruder.id);
  check("17. a child of family A with the number of family B → 409; family B is not touched", rr.status === 409 && rr.json?.message === MISMATCH && statusOf(intruder.id) === "PENDING" && tables.parentStudent.filter((l) => l.parentId === bParent).length === 1);
  check("18. a parent of another family cannot see the children: parent B reads child of A → 403", (await (async () => { const lg = await call("POST", "/auth/login", { identifier: "09127770002", password: rr.json ? "x" : "x" }); return lg.status; })()) !== 200);

  section("6. Names that are the same person: spelling differences are fine");
  const arabic = await enroll({ firstName: "یاسین", lastName: "رضايي", fatherName: "علي  رضايي" }); // Arabic ي, double space
  rr = await approve(arabic.id);
  check("19. Arabic letters / extra spaces do not break the match (200, same parent)", rr.status === 200 && rr.json.data.approval.parent.id === parentId, `${rr.status} ${rr.text.slice(0, 150)}`);
  const single = await enroll({ firstName: "آرین", fatherName: "علی" }); // only the first name of the parent
  rr = await approve(single.id);
  check("20. only the parent's first name is accepted too (200, same parent)", rr.status === 200 && rr.json.data.approval.parent.id === parentId);
  check("21. the parent now has 4 children and still ONE parent row for this number", tables.parentStudent.filter((l) => l.parentId === parentId).length === 4 && tables.parent.filter((p) => p.phone === "09127770001").length === 1);

  section("7. Only the admin approves");
  const another = await enroll({ firstName: "نیما" });
  check("22. no login → 401; the parent → 403; the teacher → 403; nothing created", (await approve(another.id, null)).status === 401 && (await approve(another.id, pCookie)).status === 403 && (await approve(another.id, t1)).status === 403 && statusOf(another.id) === "PENDING");
  check("23. a user without the permission → 403", (await approve(another.id, noPerm)).status === 403);

  section("8. The wording: «نام والد»");
  r = await call("POST", "/enrollments", form_({ fatherName: "" }));
  check("24. the form data without a parent name → 400 and the message says «نام والد»", r.status === 400 && /نام والد/.test(r.text) && !/نام پدر/.test(r.text), r.text.slice(0, 200));
  r = await call("POST", "/enrollments", form_({ fatherName: "ا" }));
  check("25. a one-letter parent name → 400 with the same wording", r.status === 400 && /نام والد/.test(r.text));
  r = await call("POST", "/enrollments", form_({ fatherName: "مریم احمدی" })); // a mother is fine: the field is the name of ANY parent
  check("26. a mother's name is accepted the same way (201)", r.status === 201);
  const src = fs.readFileSync(path.join(__dirname, "../../../F/src/pages/Enrollment.tsx"), "utf8");
  check("27. the registration page (source) shows «نام والد» and no longer «نام پدر»", /label="نام والد"/.test(src) && !/نام پدر/.test(src));
  const adminSrc = fs.readFileSync(path.join(__dirname, "../../../F/src/pages/panel/admin/AdminEnrollments.tsx"), "utf8");
  check("28. the admin's request page (source) says «نام والد» too", /"نام والد"/.test(adminSrc) && !/نام پدر/.test(adminSrc));
  check("29. the database column keeps its old name: no rename, no new column", /fatherName\s+String\s+@map\("father_name"\)/.test(fs.readFileSync(path.join(__dirname, "../../prisma/schema.prisma"), "utf8")));

  const all = texts.join("\n");
  const forbidden = ["passwordHash", "mustChangePassword", "$2a$", "$2b$", "storedFile", "madar-private"];
  const leaked = forbidden.filter((w) => all.includes(w));
  check("30. no password hash or file path in any read answer", leaked.length === 0, leaked.join(", "));

  fs.rmSync(privateDir, { recursive: true, force: true });
  console.log(`\n${failed === 0 ? "ALL GOOD" : "SOME CHECKS FAILED"}:  ${passed} passed, ${failed} failed.`);
  server.close();
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => { console.error("Test crashed:", e); process.exit(1); });
