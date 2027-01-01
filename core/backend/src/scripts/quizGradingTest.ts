/**
 * Offline test of the automatic marking of MULTIPLE-CHOICE online exams: the score (out of 20), the result the student / parent sees,
 * the record in the EXISTING grade table (Grade, one row per exam + student, title = Exam.title), and that the hand-entered
 * "آزمونک" grade of the teacher still works and is never mixed up with it. Same fake in-memory database as the other offline tests.
 *
 * Run:  npm run quizgrading:test
 * What it can NOT prove: real MySQL behaviour (run `npm run api:test` on the real server).
 */
import "dotenv/config";
import { termOf } from "../modules/panel/exams.rules";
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
  put("schoolInfo", { id: 1, gradingMode: "NUMERIC", descriptiveMaxGrade: 6 }); // this test is about numeric scores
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

  const today = tehranToday;
  const putExam = (id: number, subjectId: number, title: string, date: string, startTime = "00:00", endTime = "23:58") =>
    put("exam", { id, classId: 1, subjectId, kind: "MULTIPLE_CHOICE", title, teacherId: 1, examDate: new Date(`${date}T00:00:00.000Z`), startTime, endTime });
  putExam(101, 1, "آزمون ریاضی فصل ۱", today);
  putExam(102, 3, "آزمون علوم فصل ۲", today);
  putExam(103, 1, "آزمون ریاضی آینده", shiftDays(4));
  // exam 101: 4 questions, option index 1 is the correct one of every question
  let oid = 300;
  for (let q = 1; q <= 4; q++) {
    put("examQuestion", { id: 200 + q, examId: 101, text: `سؤال ${q}`, position: q });
    for (let o = 0; o < 3; o++) put("examOption", { id: ++oid, questionId: 200 + q, text: `گزینه ${o + 1}`, position: o + 1, isCorrect: o === 1 });
  }
  const optOf = (q: number, i: number) => 300 + (q - 1) * 3 + i + 1; // option i (0..2) of question q
  const sheet = (picks: (number | null)[]) => ({ answers: picks.map((p, i) => ({ questionId: 201 + i, optionId: p === null ? null : optOf(i + 1, p) })) });

  section("1. Before sending: nothing leaks");
  r = await call("GET", "/panel/student/exams/101", undefined, s1);
  check("1. the student gets the 4 questions with their options", r.status === 200 && r.json?.data?.questions?.length === 4 && r.json.data.questions[0].options.length === 3);
  check("2. the correct option is NOT in the answer (no isCorrect / correct field, no score yet)", !/isCorrect|correctOptionId|correct/i.test(JSON.stringify(r.json.data.questions)) && r.json.data.result === null && r.json.data.submission === null);
  check("3. the list says: not taken; no grade exists yet", tables.grade.length === 0 && (await call("GET", "/panel/student/overview", undefined, s1)).json.data.exams.find((e: Row) => e.id === 101)?.status === "NOT_TAKEN");
  r = await call("GET", "/panel/parent/children/1/exams/101", undefined, parent);
  check("the parent does not get the questions before the child has sent the exam", r.status === 200 && r.json.data.questions === null && r.json.data.result === null);
  check("401 without login; a teacher / parent cannot send (403)", (await call("POST", "/panel/student/exams/101/submit", sheet([1, 1, 1, 1]))).status === 401 && (await call("POST", "/panel/student/exams/101/submit", sheet([1, 1, 1, 1]), t1)).status === 403 && (await call("POST", "/panel/student/exams/101/submit", sheet([1, 1, 1, 1]), parent)).status === 403);
  check("nothing was saved by the refused calls", tables.examSubmission.length === 0 && tables.grade.length === 0);

  section("2. Sending and marking");
  r = await call("POST", "/panel/student/exams/101/submit", sheet([1, 0, 1, null]), s1); // correct, wrong, correct, blank
  const sub = r.json?.data?.submission;
  check("4. student 1 sends (200): 2 correct, 1 wrong, 1 blank, of 4", r.status === 200 && sub?.correctCount === 2 && sub?.wrongCount === 1 && sub?.blankCount === 1 && sub?.totalCount === 4, `${r.status} ${r.text.slice(0, 150)}`);
  check("5. percent 50 and score 10 / 20", sub?.percent === 50 && sub?.score === 10 && sub?.maxScore === 20);
  check("6. the status is GRADED", r.json?.data?.status === "GRADED");
  const sRow = tables.examSubmission.find((x) => x.examId === 101 && x.studentId === 1);
  check("7. saved in the database: one sheet with the counts and percent, 4 answer rows (one blank)", !!sRow && sRow.correctCount === 2 && sRow.percent === 50 && tables.examAnswer.filter((a) => a.submissionId === sRow.id).length === 4 && tables.examAnswer.filter((a) => a.submissionId === sRow.id && a.optionId === null).length === 1);
  const g = tables.grade.filter((x) => x.studentId === 1);
  check("8. ONE grade row in the existing Grade table: Math, QUIZ, 10, linked to the exam, recorded for its teacher", g.length === 1 && g[0].subjectId === 1 && g[0].examId === 101 && Number(g[0].score) === 10 && g[0].examType === "QUIZ" && g[0].recordedById === 1 && [1, 2].includes(g[0].term));
  r = await call("GET", "/panel/student/exams/101", undefined, s1);
  const res = r.json?.data?.result as Row[];
  check("9. the result shows every question: ✓ correct / ✗ wrong / blank, with his option and the correct one", r.status === 200 && res?.length === 4 && res[0].isCorrect === true && res[1].isCorrect === false && res[2].isCorrect === true && res[3].isCorrect === null && res[1].correctOptionId === optOf(2, 1) && res[1].selectedOptionId === optOf(2, 0));
  check("... the questions field is gone after sending (nothing to answer any more)", r.json.data.questions === null);
  check("10. sending again is refused (409); the sheet and the grade stay the same", (await call("POST", "/panel/student/exams/101/submit", sheet([1, 1, 1, 1]), s1)).status === 409 && tables.examSubmission.length === 1 && tables.grade.length === 1 && Number(tables.grade[0].score) === 10);

  section("3. Grades page: subject + exam title");
  r = await call("GET", "/panel/student/overview", undefined, s1);
  const gr: Row[] = r.json?.data?.grades ?? [];
  check("11. the student's grades have the exam: subject Math, title = Exam.title, score 10", gr.length === 1 && gr[0].subject === "ریاضی" && gr[0].title === "آزمون ریاضی فصل ۱" && gr[0].score === 10 && gr[0].examId === 101, JSON.stringify(gr));
  check("12. the exam list shows his score 10 / 20 and GRADED", r.json.data.exams.find((e: Row) => e.id === 101)?.submission?.score === 10 && r.json.data.exams.find((e: Row) => e.id === 101)?.status === "GRADED");
  check("13. the card of the subject counts it as graded", r.json.data.examSubjects.find((c: Row) => c.subject === "ریاضی")?.graded === 1);

  section("4. Student 2 and the other class: only their own result");
  r = await call("GET", "/panel/student/overview", undefined, s2);
  check("14. student 2 (same class, did not send) has no grade and no result", r.json.data.grades.length === 0 && r.json.data.exams.find((e: Row) => e.id === 101)?.submission === null);
  r = await call("POST", "/panel/student/exams/101/submit", sheet([1, 1, 1, 1]), s2);
  check("15. student 2 sends all correct: 20 / 20, his own grade row (two rows now, not mixed up)", r.status === 200 && r.json.data.submission.score === 20 && tables.grade.length === 2 && Number(tables.grade.find((x) => x.studentId === 2)!.score) === 20 && Number(tables.grade.find((x) => x.studentId === 1)!.score) === 10);
  r = await call("GET", "/panel/student/exams/101", undefined, s2);
  check("16. student 2 sees 4 / 4 and his own answers, never the ones of student 1", r.json.data.submission.correctCount === 4 && r.json.data.result.every((q: Row) => q.isCorrect === true));
  check("17. student 3 (class B) cannot open or send exam 101 (404) and has no grade", (await call("GET", "/panel/student/exams/101", undefined, s3)).status === 404 && (await call("POST", "/panel/student/exams/101/submit", sheet([1, 1, 1, 1]), s3)).status === 404 && tables.grade.every((x) => x.studentId !== 3));
  r = await call("GET", "/panel/student/overview", undefined, s3);
  check("student 3's grades are empty", r.json.data.grades.length === 0);

  section("5. Parent: read only, the child's own result");
  r = await call("GET", "/panel/parent/children/1/overview", undefined, parent);
  check("18. the parent sees the grade of child 1 (title, 10, Math) in the grades", r.status === 200 && r.json.data.grades.length === 1 && r.json.data.grades[0].title === "آزمون ریاضی فصل ۱" && r.json.data.grades[0].score === 10);
  r = await call("GET", "/panel/parent/children/1/exams/101", undefined, parent);
  check("19. the parent sees the result of child 1: 10 / 20 and each question, not the result of student 2", r.status === 200 && r.json.data.submission.score === 10 && r.json.data.result.length === 4 && r.json.data.result[1].isCorrect === false);
  r = await call("GET", "/panel/parent/children/3/overview", undefined, parent);
  check("20. child 3 (other class) has his own empty grades: nothing is mixed", r.json.data.grades.length === 0);
  check("21. the parent cannot read an exam of class A through child 3 (404), nor a child of another parent (403)", (await call("GET", "/panel/parent/children/3/exams/101", undefined, parent)).status === 404 && (await call("GET", "/panel/parent/children/1/exams/101", undefined, parent2)).status === 403);
  check("22. the parent cannot send or change anything: 403 on the student route, and the grade stays", (await call("POST", "/panel/student/exams/101/submit", sheet([1, 1, 1, 1]), parent)).status === 403 && (await call("PUT", "/panel/teacher/grades", { studentId: 1, subjectId: 1, term: 1, examType: "QUIZ", score: 20 }, parent)).status === 403 && Number(tables.grade.find((x) => x.studentId === 1)!.score) === 10);

  section("6. Teacher: only his exams");
  r = await call("GET", "/panel/teacher/exams/101/submissions", undefined, t1);
  check("23. teacher 1 sees the percent and counts of every student of the class (s1 50, s2 100)", r.status === 200 && r.json.data.students.find((s: Row) => s.studentId === 1)?.percent === 50 && r.json.data.students.find((s: Row) => s.studentId === 2)?.percent === 100);
  check("24. teacher 2 (not his class) gets 404 for the exam and its sheets", (await call("GET", "/panel/teacher/exams/101/submissions", undefined, t2)).status === 404 && (await call("GET", "/panel/teacher/exams/101", undefined, t2)).status === 404);
  check("25. no login: 401; a student on the teacher route: 403", (await call("GET", "/panel/teacher/exams/101/submissions")).status === 401 && (await call("GET", "/panel/teacher/exams/101/submissions", undefined, s1)).status === 403);

  section("7. آزمونک (the hand-entered grade) still works and is separate");
  const term = tables.grade.find((x) => x.studentId === 1)!.term as number;
  r = await call("PUT", "/panel/teacher/grades", { studentId: 1, subjectId: 1, term, examType: "QUIZ", score: 17.5 }, t1);
  check("26. the teacher saves an آزمونک grade for the SAME student, subject, term (200)", r.status === 200 && r.json?.data?.score === 17.5, `${r.status} ${r.text.slice(0, 100)}`);
  const s1grades = tables.grade.filter((x) => x.studentId === 1);
  check("27. it is a NEW row; the online exam grade is not overwritten (10 stays, linked to the exam)", s1grades.length === 2 && s1grades.some((x) => x.examId === 101 && Number(x.score) === 10) && s1grades.some((x) => x.examId === null && Number(x.score) === 17.5));
  r = await call("PUT", "/panel/teacher/grades", { studentId: 1, subjectId: 1, term, examType: "QUIZ", score: 18 }, t1);
  check("28. saving the آزمونک again changes ITS row (no third row)", r.status === 200 && tables.grade.filter((x) => x.studentId === 1).length === 2 && Number(tables.grade.find((x) => x.studentId === 1 && x.examId === null)!.score) === 18 && Number(tables.grade.find((x) => x.studentId === 1 && x.examId === 101)!.score) === 10);
  r = await call("GET", `/panel/teacher/classes/1/grades?subjectId=1&term=${term}`, undefined, t1);
  const rowS1 = (r.json?.data?.students ?? []).find((x: Row) => x.studentId === 1);
  check("29. the teacher's grade table (آزمونک column) shows 18, not the online exam's 10; student 2 has no آزمونک", r.status === 200 && rowS1?.scores?.QUIZ === 18 && (r.json.data.students.find((x: Row) => x.studentId === 2)?.scores?.QUIZ ?? null) === null, r.text.slice(0, 200));
  check("30. validation still works: score above 20 → 400, below 0 → 400; a class he does not teach → 403; no login → 401", (await call("PUT", "/panel/teacher/grades", { studentId: 1, subjectId: 1, term, examType: "QUIZ", score: 21 }, t1)).status === 400 && (await call("PUT", "/panel/teacher/grades", { studentId: 1, subjectId: 1, term, examType: "QUIZ", score: -1 }, t1)).status === 400 && (await call("PUT", "/panel/teacher/grades", { studentId: 1, subjectId: 1, term, examType: "QUIZ", score: 10 }, t2)).status === 403 && (await call("PUT", "/panel/teacher/grades", { studentId: 1, subjectId: 1, term, examType: "QUIZ", score: 10 })).status === 401);
  r = await call("GET", "/panel/student/overview", undefined, s1);
  check("31. the student sees both: the آزمونک (no title, label by type) and the online exam (with its title)", r.json.data.grades.length === 2 && r.json.data.grades.some((x: Row) => x.title === "آزمون ریاضی فصل ۱" && x.score === 10) && r.json.data.grades.some((x: Row) => x.title === null && x.score === 18));

  section("8. Scoring rules and the other exam");
  r = await call("POST", "/panel/student/exams/102/submit", { answers: [] }, s1);
  check("32. an exam without questions cannot be sent (409), no grade", r.status === 409 && tables.grade.every((x) => x.examId !== 102));
  check("33. an exam that has not started cannot be sent (409), no grade", (await call("POST", "/panel/student/exams/103/submit", { answers: [] }, s1)).status === 409 && tables.grade.every((x) => x.examId !== 103));
  check("34. a student of another class sending answers gets 404 (bad answers → 400 is covered in onlineexams:test)", (await call("POST", "/panel/student/exams/101/submit", { answers: [{ questionId: 201, optionId: optOf(2, 0) }] }, s3)).status === 404);
  // all-wrong sheet for a new student in class A: score 0 is a valid grade
  put("user", { id: 40, phone: null, passwordHash: bcrypt.hashSync("Pass-Word-1", 4), role: "STUDENT", firstName: "نیما", lastName: "صفر" });
  put("student", { id: 4, userId: 40, firstName: "نیما", lastName: "صفر", studentCode: "1405-6-004", nationalCode: "0013542443", gradeLevel: 6, isActive: true, classId: 1 });
  const s4 = await login("1405-6-004");
  r = await call("POST", "/panel/student/exams/101/submit", sheet([0, 0, 0, 0]), s4);
  check("35. all wrong: 0 / 20 is saved as a real grade (0), status GRADED", r.status === 200 && r.json.data.submission.score === 0 && Number(tables.grade.find((x) => x.studentId === 4)!.score) === 0);
  put("user", { id: 41, phone: null, passwordHash: bcrypt.hashSync("Pass-Word-1", 4), role: "STUDENT", firstName: "رضا", lastName: "خالی" });
  put("student", { id: 5, userId: 41, firstName: "رضا", lastName: "خالی", studentCode: "1405-6-005", nationalCode: "0013542451", gradeLevel: 6, isActive: true, classId: 1 });
  const s5 = await login("1405-6-005");
  r = await call("POST", "/panel/student/exams/101/submit", sheet([1, 1, 0, null]), s5); // 2 of 4 correct... = 10; one wrong; one blank
  check("36. 2 of 4 → 10 / 20; the percent→score rule: 1 of 3 would be 33.33 % = 6.67", r.status === 200 && r.json.data.submission.score === 10);
  check("37. the exam's date decides the term (autumn → 1, spring → 2)", [["2026-10-27", 1], ["2027-01-20", 1], ["2027-01-21", 2], ["2027-03-10", 2], ["2026-09-22", 2], ["2026-09-23", 1], ["2026-12-31", 1]].every(([d, t]) => termOf(new Date(`${d}T00:00:00.000Z`)) === t));

  section("9. Deleting an exam keeps the grade");
  r = await call("DELETE", "/panel/teacher/exams/102", undefined, t1);
  check("38. (exam 102 had no sheets) the teacher deletes it (200)", r.status === 200);
  r = await call("DELETE", "/panel/teacher/exams/101", undefined, t1);
  check("39. deleting exam 101 removes its sheets but KEEPS the grades (link set to empty)", r.status === 200 && tables.examSubmission.length === 0 && tables.grade.filter((x) => x.studentId === 2).length === 1 && tables.grade.find((x) => x.studentId === 2)!.examId === null);

  const all = texts.join("\n");
  const forbidden = ["passwordHash", "password", "permissions", "mustChangePassword", "$2a$", "$2b$", "storedFile", "stored_file", "madar-private", "userId", "09120000002", "09120000003"];
  const leaked = forbidden.filter((w) => all.includes(w));
  check("40. no passwordHash / permissions / phone / stored file names / paths in any answer", leaked.length === 0, leaked.join(", "));

  section("10. Descriptive grading, then grading OFF (owner-managed mode)");
  tables.schoolInfo[0].gradingMode = "DESCRIPTIVE";
  r = await call("PUT", "/panel/teacher/grades", { studentId: 1, subjectId: 1, term, examType: "MIDTERM", level: "GOOD" }, t1);
  check("41. descriptive: the teacher saves a LEVEL (score stays null, academic year of the class)",
    r.status === 200 && r.json.data.level === "GOOD" && r.json.data.score === null && r.json.data.academicYear === "1405-1406" &&
    tables.grade.some((x) => x.studentId === 1 && x.examType === "MIDTERM" && x.level === "GOOD" && x.score === null), r.text.slice(0, 200));
  check("42. descriptive: a numeric score is refused (400)",
    (await call("PUT", "/panel/teacher/grades", { studentId: 1, subjectId: 1, term, examType: "FINAL", score: 18 }, t1)).status === 400);
  r = await call("GET", `/panel/teacher/classes/1/grades?subjectId=1&term=${term}`, undefined, t1);
  check("43. the grade sheet says mode DESCRIPTIVE + academicYear and carries levels",
    r.status === 200 && r.json.data.mode === "DESCRIPTIVE" && r.json.data.academicYear === "1405-1406" &&
    r.json.data.students.find((x: Row) => x.studentId === 1)?.levels?.MIDTERM === "GOOD", r.text.slice(0, 250));
  r = await call("GET", "/panel/student/overview", undefined, s1);
  check("44. student overview: gradingMode DESCRIPTIVE, the level grade has score null",
    r.json.data.gradingMode === "DESCRIPTIVE" && r.json.data.grades.some((g: Row) => g.level === "GOOD" && g.score === null && g.academicYear === "1405-1406"), r.text.slice(0, 250));
  tables.schoolInfo[0].gradingMode = "OFF";
  r = await call("GET", `/panel/teacher/classes/1/grades?subjectId=1&term=${term}`, undefined, t1);
  check("45. OFF: the grade sheet answers 403 «ارزشیابی برای این مدرسه غیرفعال است»", r.status === 403 && r.json.message === "ارزشیابی برای این مدرسه غیرفعال است", r.text.slice(0, 200));
  check("46. OFF: saving a grade is refused (403)",
    (await call("PUT", "/panel/teacher/grades", { studentId: 1, subjectId: 1, term, examType: "FINAL", level: "GOOD" }, t1)).status === 403);
  r = await call("GET", "/panel/student/overview", undefined, s1);
  check("47. OFF: student overview hides grades, grade subjects and the report card",
    r.json.data.gradingMode === "OFF" && r.json.data.grades.length === 0 && r.json.data.gradeSubjects.length === 0 && r.json.data.reportCard.subjects.length === 0, r.text.slice(0, 250));

  fs.rmSync(privateDir, { recursive: true, force: true });
  console.log(`\n${failed === 0 ? "ALL GOOD" : "SOME CHECKS FAILED"}:  ${passed} passed, ${failed} failed.`);
  server.close();
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => { console.error("Test crashed:", e); process.exit(1); });
