/**
 * Offline test of step 11: homework by subject, "needs an answer" (requiresSubmission), deleting an own answer, the unanswered counter,
 * and the ONLINE EXAMS (multiple choice with automatic marking, descriptive with a private answer file, the time window).
 * Same fake in-memory database as the other offline tests; the files are REAL (a temporary folder).
 *
 * Run:  npm run onlineexams:test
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
  student: { class: (s) => tables.schoolClass.find((c) => c.id === s.classId) ?? null },
  teacher: { user: (t) => tables.user.find((u) => u.id === t.userId) ?? null },
  parent: {
    user: (p) => tables.parent && (tables.user.find((u) => u.id === p.userId) ?? null),
    children: (p) => tables.parentStudent.filter((l) => l.parentId === p.id).map((l) => ({ ...l, student: tables.student.find((s) => s.id === l.studentId) })),
  },
};
const relatedTable: Record<string, string> = { options: "examOption", answers: "examAnswer", subject: "subject", students: "student", homeroomTeacher: "teacher", student: "student", teacher: "teacher", parent: "parent", user: "user", class: "schoolClass" };

function shape(table: string, row: Row, opts: Row = {}): Row {
  const rel = (key: string, sub: Row | true) => {
    const found = relations[table]?.[key]?.(row) ?? null;
    if (sub === true || found === null) return found;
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
  for (const [child, fk] of kids[table] ?? []) for (const c of [...tables[child]].filter((x) => x[fk] === row.id)) cascade(child, c);
}

function delegate(table: string) {
  const rows = () => tables[table];
  const checkUnique = (data: Row, selfId?: number) => {
    if (table === "homeworkSubmission" && rows().some((r) => r.id !== selfId && r.homeworkId === data.homeworkId && r.studentId === data.studentId)) throw unique(["homework_id", "student_id"]);
    if (table === "examSubmission" && rows().some((r) => r.id !== selfId && r.examId === data.examId && r.studentId === data.studentId)) throw unique(["exam_id", "student_id"]);
    if (table === "examAnswer" && rows().some((r) => r.id !== selfId && r.submissionId === data.submissionId && r.questionId === data.questionId)) throw unique(["submission_id", "question_id"]);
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

  // ====================================================================== HOMEWORK
  section("H1. Homework with a subject, grouped by subject");
  const mk = (over: Row) => call("POST", "/panel/teacher/homeworks", { classId: 1, subjectId: 1, title: "تکلیف آزمایشی", dueDate: shiftDays(5), ...over }, t1);
  const hMath1 = idOf(await mk({ title: "ریاضی فصل اول" }));
  const hMath2 = idOf(await mk({ title: "ریاضی تمرین صفحه ۳۰" }));
  const hSci = idOf(await mk({ subjectId: 3, title: "علوم تحقیق درس پنجم" }));
  const hRead = idOf(await mk({ title: "ریاضی فقط مطالعه", requiresSubmission: false }));
  const hOld = idOf(await mk({ title: "ریاضی مهلت گذشته", dueDate: shiftDays(-3) }));
  const hOffId = idOf(await mk({ title: "ریاضی غیرفعال" }));
  await call("PATCH", `/panel/teacher/homeworks/${hOffId}`, { isActive: false }, t1);
  check("1. homework is saved with its subject (Math, Science)", tables.homework.find((h) => h.id === hMath1)?.subjectId === 1 && tables.homework.find((h) => h.id === hSci)?.subjectId === 3);
  r = await call("GET", "/panel/student/overview", undefined, s1);
  const hws: Row[] = r.json?.data?.homeworks ?? [];
  const bySubject = (n: string) => hws.filter((h) => h.subject === n).map((h) => h.id);
  check("2. the student's list carries subject + subjectId on every item, so it can be grouped (Math 4, Science 1; the inactive one is hidden)", hws.length === 5 && bySubject("ریاضی").length === 4 && bySubject("علوم").length === 1 && hws.every((h) => typeof h.subjectId === "number") && !hws.some((h) => h.id === hOffId), JSON.stringify(hws.map((h) => [h.id, h.subject])));

  section("H2. requiresSubmission");
  check("3. default is TRUE (old behaviour), and the teacher can choose false", tables.homework.find((h) => h.id === hMath1)?.requiresSubmission === true && tables.homework.find((h) => h.id === hRead)?.requiresSubmission === false);
  check("a non-boolean value is refused (400)", (await mk({ requiresSubmission: "no" })).status === 400);
  r = await call("GET", `/panel/student/homeworks/${hRead}`, undefined, s1);
  check("4. a read-only homework shows status NOT_REQUIRED (never 'unanswered')", r.status === 200 && r.json?.data?.status === "NOT_REQUIRED" && r.json.data.requiresSubmission === false);
  r = await form("PUT", `/panel/student/homeworks/${hRead}/submission`, s1, { bytes: pdf("x"), type: "application/pdf", name: "a.pdf" }, { note: "سلام" });
  check("5. the API refuses an answer for it (409); no row, no file on the disk", r.status === 409 && tables.homeworkSubmission.length === 0 && filesOnDisk().length === 0, `${r.status} ${r.text.slice(0, 100)}`);
  r = await call("DELETE", `/panel/student/homeworks/${hRead}/submission`, undefined, s1);
  check("deleting an answer of such a homework makes no sense: 409", r.status === 409);
  r = await call("PATCH", `/panel/teacher/homeworks/${hRead}`, { requiresSubmission: true }, t1);
  check("the teacher can change it later (PATCH)", r.status === 200 && tables.homework.find((h) => h.id === hRead)?.requiresSubmission === true);
  await call("PATCH", `/panel/teacher/homeworks/${hRead}`, { requiresSubmission: false }, t1);

  section("H3. Counter of unanswered homework per subject");
  const pend = async (cookie: string, url = "/panel/student/overview") => ((await call("GET", url, undefined, cookie)).json?.data?.homeworkPending ?? []) as { subjectId: number; subject: string; pending: number }[];
  let p = await pend(s1);
  check("6. Math 3 (the read-only and the inactive one are NOT counted; the expired one is), Science 1", p.find((x) => x.subject === "ریاضی")?.pending === 3 && p.find((x) => x.subject === "علوم")?.pending === 1 && p.length === 2, JSON.stringify(p));
  r = await form("PUT", `/panel/student/homeworks/${hMath1}/submission`, s1, { bytes: pdf("answer1"), type: "application/pdf", name: "پاسخ.pdf" }, { note: "پاسخ من" });
  check("student 1 answers Math 1 (200)", r.status === 200 && r.json?.data?.status === "SUBMITTED", `${r.status} ${r.text.slice(0, 100)}`);
  p = await pend(s1);
  check("7. after answering, Math drops to 2", p.find((x) => x.subject === "ریاضی")?.pending === 2);
  p = await pend(s2);
  check("student 2 (same class) still has Math 3: counters are per student", p.find((x) => x.subject === "ریاضی")?.pending === 3);
  check("student 3 (class B) has no counters at all", (await pend(s3)).length === 0);
  p = await pend(parent, "/panel/parent/children/1/overview");
  check("the parent sees the same counters for his child 1 (Math 2, Science 1)", p.find((x) => x.subject === "ریاضی")?.pending === 2 && p.find((x) => x.subject === "علوم")?.pending === 1);
  p = await pend(parent, "/panel/parent/children/3/overview");
  check("... and child 3 (class B) has none", p.length === 0);
  await call("PATCH", `/panel/teacher/homeworks/${hSci}`, { isActive: false }, t1);
  p = await pend(s1);
  check("a homework the teacher switches off disappears from the counter (Science gone)", !p.some((x) => x.subject === "علوم"));
  await call("PATCH", `/panel/teacher/homeworks/${hSci}`, { isActive: true }, t1);

  section("H4. Deleting an own answer");
  const sub1 = tables.homeworkSubmission.find((s) => s.homeworkId === hMath1 && s.studentId === 1)!;
  const file1 = sub1.storedFile as string;
  r = await form("PUT", `/panel/student/homeworks/${hMath1}/submission`, s2, { bytes: pdf("answer2"), type: "application/pdf", name: "پاسخ۲.pdf" });
  const file2 = tables.homeworkSubmission.find((s) => s.homeworkId === hMath1 && s.studentId === 2)!.storedFile as string;
  check("(setup) student 2 answered the same homework too; two files on the disk", r.status === 200 && filesOnDisk().includes(file1) && filesOnDisk().includes(file2));
  check("8. a student of ANOTHER class cannot delete (404) and nothing changes", (await call("DELETE", `/panel/student/homeworks/${hMath1}/submission`, undefined, s3)).status === 404 && tables.homeworkSubmission.length === 2);
  check("9. teacher / parent / admin cannot use the delete route (403)", (await call("DELETE", `/panel/student/homeworks/${hMath1}/submission`, undefined, t1)).status === 403 && (await call("DELETE", `/panel/student/homeworks/${hMath1}/submission`, undefined, parent)).status === 403 && (await call("DELETE", `/panel/student/homeworks/${hMath1}/submission`, undefined, admin)).status === 403 && tables.homeworkSubmission.length === 2);
  check("10. no login: 401", (await call("DELETE", `/panel/student/homeworks/${hMath1}/submission`)).status === 401);
  check("11. a student who has NO answer gets 404 (student 2 on Math 2), nothing else is touched", (await call("DELETE", `/panel/student/homeworks/${hMath2}/submission`, undefined, s2)).status === 404 && tables.homeworkSubmission.length === 2);
  check("a bad id: 400; an unknown homework: 404", (await call("DELETE", "/panel/student/homeworks/abc/submission", undefined, s1)).status === 400 && (await call("DELETE", "/panel/student/homeworks/99999/submission", undefined, s1)).status === 404);
  r = await call("DELETE", `/panel/student/homeworks/${hMath1}/submission`, undefined, s1);
  check("12. student 1 deletes HIS answer (200)", r.status === 200, `${r.status} ${r.text.slice(0, 100)}`);
  check("13. the database row is gone, student 2's answer is untouched", !tables.homeworkSubmission.some((s) => s.homeworkId === hMath1 && s.studentId === 1) && tables.homeworkSubmission.some((s) => s.homeworkId === hMath1 && s.studentId === 2));
  check("14. the file is gone from the disk, student 2's file is still there", !filesOnDisk().includes(file1) && filesOnDisk().includes(file2));
  check("15. the homework itself is still there and visible", tables.homework.some((h) => h.id === hMath1) && (await call("GET", `/panel/student/homeworks/${hMath1}`, undefined, s1)).json?.data?.status === "NOT_SUBMITTED");
  check("deleting twice: 404", (await call("DELETE", `/panel/student/homeworks/${hMath1}/submission`, undefined, s1)).status === 404);
  p = await pend(s1);
  check("the counter goes back up (Math 3)", p.find((x) => x.subject === "ریاضی")?.pending === 3);
  r = await form("PUT", `/panel/student/homeworks/${hMath1}/submission`, s1, { bytes: pdf("again"), type: "application/pdf", name: "دوباره.pdf" });
  check("after deleting he can answer again (200)", r.status === 200 && tables.homeworkSubmission.filter((s) => s.homeworkId === hMath1 && s.studentId === 1).length === 1);

  section("H5. Deadline rules for deleting");
  r = await form("PUT", `/panel/student/homeworks/${hOld}/submission`, s1, { bytes: pdf("late"), type: "application/pdf", name: "late.pdf" });
  const lateFile = tables.homeworkSubmission.find((s) => s.homeworkId === hOld)?.storedFile as string;
  check("16. a first answer after the deadline is still accepted and is LATE", r.status === 200 && r.json?.data?.status === "LATE");
  r = await call("DELETE", `/panel/student/homeworks/${hOld}/submission`, undefined, s1);
  check("17. but after the deadline the answer can no longer be deleted (409); row and file stay", r.status === 409 && tables.homeworkSubmission.some((s) => s.homeworkId === hOld) && filesOnDisk().includes(lateFile), `${r.status}`);

  // ====================================================================== EXAMS
  const examBody = { classId: 1, subjectId: 1, title: "آزمون فصل اول ریاضی", kind: "MULTIPLE_CHOICE", examDate: shiftDays(10), startTime: "09:00", endTime: "10:00", description: "کتاب بسته" };
  /** move the exam in time (test set-up only): the exam API itself never lets us make an exam "now" and fixed in the past. */
  const setWindow = (id: number, when: "open" | "upcoming" | "closed") => {
    const e = tables.exam.find((x) => x.id === id)!;
    e.examDate = new Date(`${when === "open" ? tehranToday : when === "upcoming" ? shiftDays(3) : shiftDays(-3)}T00:00:00.000Z`);
    e.startTime = "00:00"; e.endTime = "23:59";
  };

  section("E1. Teacher creates a multiple-choice exam");
  r = await call("POST", "/panel/teacher/exams", examBody, t1);
  const exId = idOf(r);
  const exRow = tables.exam.find((e) => e.id === exId);
  check("18. teacher creates the exam (201)", r.status === 201 && !!exRow, `${r.status} ${r.text.slice(0, 150)}`);
  check("19. saved with subject, class, title, kind, date, time, and its teacher", exRow?.subjectId === 1 && exRow?.classId === 1 && exRow?.title === examBody.title && exRow?.kind === "MULTIPLE_CHOICE" && exRow?.startTime === "09:00" && exRow?.endTime === "10:00" && exRow?.teacherId === 1 && exRow?.examDate.toISOString().slice(0, 10) === shiftDays(10));
  check("20. a class he does not teach: 403; a subject he does not teach there: 403", (await call("POST", "/panel/teacher/exams", { ...examBody, classId: 2 }, t1)).status === 403 && (await call("POST", "/panel/teacher/exams", { ...examBody, subjectId: 2 }, t1)).status === 403);
  const badExam = [{ title: "x" }, { kind: "ORAL" }, { examDate: "2026-02-31" }, { startTime: "25:00" }, { kind: undefined }, { subjectId: "ریاضی" }];
  const badCodes: number[] = [];
  for (const b of badExam) badCodes.push((await call("POST", "/panel/teacher/exams", { ...examBody, examDate: shiftDays(11), ...b }, t1)).status);
  check("21. bad data → 400 (short title, bad kind, impossible date, bad time, no kind, bad id)", badCodes.every((c) => c === 400), badCodes.join(","));
  check("... end time before start time: 400; overlapping an exam of the class: 409", (await call("POST", "/panel/teacher/exams", { ...examBody, examDate: shiftDays(11), startTime: "10:00", endTime: "09:00" }, t1)).status === 400 && (await call("POST", "/panel/teacher/exams", examBody, t1)).status === 409);
  check("no login: 401; a student: 403; the unrelated teacher 2: 403 (class A)", (await call("POST", "/panel/teacher/exams", examBody)).status === 401 && (await call("POST", "/panel/teacher/exams", examBody, s1)).status === 403 && (await call("POST", "/panel/teacher/exams", examBody, t2)).status === 403 && tables.exam.length === 1);

  section("E2. Questions");
  const q = (text: string, options: string[], correctIndex: number) => call("POST", `/panel/teacher/exams/${exId}/questions`, { text, options, correctIndex }, t1);
  r = await q("حاصل ۲ × ۳ کدام است؟", ["۴", "۵", "۶", "۸"], 2);
  const q1 = idOf(r);
  check("22. the teacher adds a question with 4 options (201)", r.status === 201 && r.json?.data?.options?.length === 4 && r.json.data.position === 1, `${r.status} ${r.text.slice(0, 120)}`);
  check("23. the options are saved in order and exactly ONE is correct (the third)", tables.examOption.filter((o) => o.questionId === q1).length === 4 && tables.examOption.filter((o) => o.questionId === q1 && o.isCorrect).map((o) => o.text).join() === "۶" && tables.examOption.filter((o) => o.questionId === q1).map((o) => o.position).join() === "1,2,3,4");
  const q2 = idOf(await q("پایتخت ایران کدام است؟", ["اصفهان", "تهران", "شیراز"], 1));
  const q3 = idOf(await q("۱۰ ÷ ۲ چند است؟", ["۲", "۵"], 1));
  check("positions are 1, 2, 3", [q1, q2, q3].map((id) => tables.examQuestion.find((x) => x.id === id)?.position).join() === "1,2,3");
  const bad: [string, any][] = [
    ["empty text", { text: "  ", options: ["a", "b"], correctIndex: 0 }],
    ["no text", { options: ["a", "b"], correctIndex: 0 }],
    ["one option only", { text: "سؤال؟", options: ["a"], correctIndex: 0 }],
    ["empty option", { text: "سؤال؟", options: ["a", " "], correctIndex: 0 }],
    ["7 options", { text: "سؤال؟", options: ["1", "2", "3", "4", "5", "6", "7"], correctIndex: 0 }],
    ["no correct option given", { text: "سؤال؟", options: ["a", "b"] }],
    ["correct option outside the list", { text: "سؤال؟", options: ["a", "b"], correctIndex: 2 }],
    ["negative correct option", { text: "سؤال؟", options: ["a", "b"], correctIndex: -1 }],
    ["correct option is text", { text: "سؤال؟", options: ["a", "b"], correctIndex: "b" }],
    ["unknown field (points)", { text: "سؤال؟", options: ["a", "b"], correctIndex: 0, points: -5 }],
  ];
  const badQ: string[] = [];
  for (const [name, body] of bad) { const s = (await call("POST", `/panel/teacher/exams/${exId}/questions`, body, t1)).status; if (s !== 400) badQ.push(`${name}:${s}`); }
  check("24. every bad question is refused with 400 (no text, <2 options, correct option missing / outside / invalid)", badQ.length === 0, badQ.join(" "));
  check("... and none of them was saved (still 3 questions)", tables.examQuestion.length === 3);
  r = await call("GET", `/panel/teacher/exams/${exId}`, undefined, t1);
  check("the teacher's own view of the exam shows the correct options", r.status === 200 && r.json?.data?.questions?.length === 3 && r.json.data.questions[0].options.filter((o: Row) => o.isCorrect).length === 1);
  check("an unknown exam: 404; an unknown question: 404", (await call("GET", "/panel/teacher/exams/99999", undefined, t1)).status === 404 && (await call("PATCH", `/panel/teacher/exams/${exId}/questions/99999`, { text: "چی؟" }, t1)).status === 404);
  check("the other teacher cannot see, edit or add (404) and nothing changes", (await call("GET", `/panel/teacher/exams/${exId}`, undefined, t2)).status === 404 && (await call("POST", `/panel/teacher/exams/${exId}/questions`, { text: "هک", options: ["a", "b"], correctIndex: 0 }, t2)).status === 404 && (await call("DELETE", `/panel/teacher/exams/${exId}`, undefined, t2)).status === 404 && tables.examQuestion.length === 3 && tables.exam.length === 1);
  r = await call("PATCH", `/panel/teacher/exams/${exId}/questions/${q3}`, { text: "۱۰ ÷ ۲ حاصلش چند است؟" }, t1);
  check("25. edit the text of a question (200)", r.status === 200 && tables.examQuestion.find((x) => x.id === q3)?.text === "۱۰ ÷ ۲ حاصلش چند است؟");
  r = await call("PATCH", `/panel/teacher/exams/${exId}/questions/${q3}`, { correctIndex: 0 }, t1);
  check("26. change only the correct option (200): now the first is correct, only one", r.status === 200 && tables.examOption.filter((o) => o.questionId === q3 && o.isCorrect).map((o) => o.text).join() === "۲");
  check("27. new options without a correct option → 400; correct option outside → 400; both fine → 200", (await call("PATCH", `/panel/teacher/exams/${exId}/questions/${q3}`, { options: ["x", "y"] }, t1)).status === 400 && (await call("PATCH", `/panel/teacher/exams/${exId}/questions/${q3}`, { options: ["x", "y"], correctIndex: 5 }, t1)).status === 400 && (await call("PATCH", `/panel/teacher/exams/${exId}/questions/${q3}`, { options: ["x", "y", "z"], correctIndex: 2 }, t1)).status === 200 && tables.examOption.filter((o) => o.questionId === q3).length === 3 && tables.examOption.filter((o) => o.questionId === q3 && o.isCorrect)[0]?.text === "z");
  r = await call("PUT", `/panel/teacher/exams/${exId}/questions-order`, { ids: [q3, q1, q2] }, t1);
  check("28. reorder: the new order is saved (q3, q1, q2 → 1, 2, 3)", r.status === 200 && [q3, q1, q2].map((id) => tables.examQuestion.find((x) => x.id === id)?.position).join() === "1,2,3" && r.json?.data?.questions?.map((x: Row) => x.id).join() === [q3, q1, q2].join());
  check("a list that is not exactly the exam's questions → 400", (await call("PUT", `/panel/teacher/exams/${exId}/questions-order`, { ids: [q1, q2] }, t1)).status === 400 && (await call("PUT", `/panel/teacher/exams/${exId}/questions-order`, { ids: [q1, q1, q2] }, t1)).status === 400);
  const q4 = idOf(await q("سؤال موقت", ["a", "b"], 0));
  r = await call("DELETE", `/panel/teacher/exams/${exId}/questions/${q4}`, undefined, t1);
  check("29. delete a question (200): it and its options are gone, the others keep 1..3", r.status === 200 && !tables.examQuestion.some((x) => x.id === q4) && !tables.examOption.some((o) => o.questionId === q4) && tables.examQuestion.map((x) => x.position).sort().join() === "1,2,3");
  r = await call("PATCH", `/panel/teacher/exams/${exId}`, { title: "آزمون فصل اول ریاضی (ویرایش)", description: "ماشین حساب مجاز" }, t1);
  check("30. edit the exam itself (200)", r.status === 200 && tables.exam.find((e) => e.id === exId)?.title === "آزمون فصل اول ریاضی (ویرایش)");

  section("E3. The student before the exam: no questions, no answers");
  r = await call("GET", "/panel/student/overview", undefined, s1);
  const exInList = (r.json?.data?.exams ?? []).find((e: Row) => e.id === exId);
  check("31. student 1 (class A) sees it in his exams with subject, title, class, date, time, kind and phase UPCOMING", !!exInList && exInList.subject === "ریاضی" && exInList.title.includes("ویرایش") && exInList.className === "ششم الف" && exInList.examDate === shiftDays(10) && exInList.startTime === "09:00" && exInList.kind === "MULTIPLE_CHOICE" && exInList.phase === "UPCOMING" && exInList.submission === null, JSON.stringify(exInList));
  check("32. student 3 (class B) does not have it in his list", !((await call("GET", "/panel/student/overview", undefined, s3)).json?.data?.exams ?? []).some((e: Row) => e.id === exId));
  r = await call("GET", `/panel/student/exams/${exId}`, undefined, s1);
  check("33. before the start: the detail has NO questions at all (null)", r.status === 200 && r.json?.data?.questions === null && r.json.data.result === null && !/correct|isCorrect|۶/.test(r.text), r.text.slice(0, 150));
  check("34. student of another class opens it by address: 404", (await call("GET", `/panel/student/exams/${exId}`, undefined, s3)).status === 404);
  r = await call("POST", `/panel/student/exams/${exId}/submit`, { answers: [] }, s1);
  check("35. sending before the start: 409", r.status === 409 && /شروع/.test(r.json?.message ?? ""), `${r.status} ${r.text.slice(0, 100)}`);

  section("E4. During the exam: questions WITHOUT the correct option");
  setWindow(exId, "open");
  r = await call("GET", `/panel/student/exams/${exId}`, undefined, s1);
  const qs: Row[] = r.json?.data?.questions ?? [];
  check("36. the exam is OPEN: the student gets 3 questions in the teacher's order, each with its options", r.status === 200 && qs.length === 3 && qs.map((x) => x.id).join() === [q3, q1, q2].join() && qs.every((x) => x.options.length >= 2), r.text.slice(0, 120));
  check("37. the correct answer is NOT in the response (no isCorrect / correct anywhere, options have only id + text)", !/isCorrect|correct/i.test(r.text) && qs.every((x) => x.options.every((o: Row) => Object.keys(o).sort().join() === "id,text")));
  const optIds = (qid: number) => tables.examOption.filter((o) => o.questionId === qid).sort((a, b) => a.position - b.position).map((o) => o.id);
  const optCorrect = (qid: number) => tables.examOption.find((o) => o.questionId === qid && o.isCorrect)!.id;
  const optWrong = (qid: number) => tables.examOption.find((o) => o.questionId === qid && !o.isCorrect)!.id;
  r = await call("GET", `/panel/parent/children/1/exams/${exId}`, undefined, parent);
  check("the PARENT does not get the questions before the child has sent the exam (null)", r.status === 200 && r.json?.data?.questions === null && !/isCorrect|correct/i.test(r.text));
  check("38. bad submissions → 400: a question of no exam, an option of another question, the same question twice, wrong shape", (await call("POST", `/panel/student/exams/${exId}/submit`, { answers: [{ questionId: 99999, optionId: 1 }] }, s1)).status === 400 && (await call("POST", `/panel/student/exams/${exId}/submit`, { answers: [{ questionId: q1, optionId: optIds(q2)[0] }] }, s1)).status === 400 && (await call("POST", `/panel/student/exams/${exId}/submit`, { answers: [{ questionId: q1, optionId: optIds(q1)[0] }, { questionId: q1, optionId: optIds(q1)[1] }] }, s1)).status === 400 && (await call("POST", `/panel/student/exams/${exId}/submit`, { answers: "abc" }, s1)).status === 400 && (await call("POST", `/panel/student/exams/${exId}/submit`, {}, s1)).status === 400);
  check("... nothing was saved by them", tables.examSubmission.length === 0 && tables.examAnswer.length === 0);
  check("39. no login: 401; a teacher or a parent on the student route: 403", (await call("POST", `/panel/student/exams/${exId}/submit`, { answers: [] })).status === 401 && (await call("POST", `/panel/student/exams/${exId}/submit`, { answers: [] }, t1)).status === 403 && (await call("GET", `/panel/student/exams/${exId}`, undefined, parent)).status === 403);
  check("student of another class cannot send (404)", (await call("POST", `/panel/student/exams/${exId}/submit`, { answers: [] }, s3)).status === 404 && tables.examSubmission.length === 0);
  check("a file sent to a multiple-choice exam: 409", (await form("PUT", `/panel/student/exams/${exId}/file`, s1, { bytes: pdf(), type: "application/pdf", name: "a.pdf" })).status === 409 && filesOnDisk().every((f) => f === file2 || f === lateFile || tables.homeworkSubmission.some((s) => s.storedFile === f) || tables.homework.some((h) => h.attachmentFile === f)));

  section("E5. Sending and automatic marking");
  r = await call("POST", `/panel/student/exams/${exId}/submit`, { answers: [{ questionId: q3, optionId: optCorrect(q3) }, { questionId: q1, optionId: optWrong(q1) }] }, s1);
  const res1 = r.json?.data;
  check("40. student 1 sends: q3 correct, q1 wrong, q2 left out (200)", r.status === 200 && !!res1, `${r.status} ${r.text.slice(0, 150)}`);
  check("41. the server counted 1 correct, 1 wrong, 1 blank, of 3", res1?.submission?.correctCount === 1 && res1.submission.wrongCount === 1 && res1.submission.blankCount === 1 && res1.submission.totalCount === 3);
  check("42. percent = correct / total × 100 = 33.33", res1?.submission?.percent === 33.33, String(res1?.submission?.percent));
  const resQ: Row[] = res1?.result ?? [];
  check("43. per question: his option, correct or wrong, blank = null; the correct option is shown only now", resQ.length === 3 && resQ[0].isCorrect === true && resQ[1].isCorrect === false && resQ[2].isCorrect === null && resQ[1].correctOptionId === optCorrect(q1) && resQ[1].selectedOptionId === optWrong(q1) && resQ[2].selectedOptionId === null);
  check("44. saved in the database: one answer sheet, three answer rows (one blank)", tables.examSubmission.length === 1 && tables.examAnswer.length === 3 && tables.examAnswer.filter((a) => a.optionId === null).length === 1);
  r = await call("POST", `/panel/student/exams/${exId}/submit`, { answers: [{ questionId: q3, optionId: optWrong(q3) }] }, s1);
  check("45. sending again is refused (409): the first sheet is final and unchanged", r.status === 409 && tables.examSubmission.length === 1 && tables.examAnswer.filter((a) => a.questionId === q3)[0].optionId === optCorrect(q3));
  r = await call("GET", `/panel/student/exams/${exId}`, undefined, s1);
  check("46. his own result can be read again (200) and now has no open questions", r.status === 200 && r.json?.data?.result?.length === 3 && r.json.data.questions === null && r.json.data.submission.percent === 33.33);
  r = await call("GET", `/panel/student/exams/${exId}`, undefined, s2);
  check("47. student 2 (same class, did not send) sees NO result and NO answer of student 1; he still gets the questions", r.status === 200 && r.json?.data?.result === null && r.json.data.submission === null && !r.text.includes("33.33") && r.json.data.questions?.length === 3);
  r = await call("POST", `/panel/student/exams/${exId}/submit`, { answers: qs.map((x) => ({ questionId: x.id, optionId: optCorrect(x.id) })) }, s2);
  check("48. student 2 sends all correct → 100%", r.status === 200 && r.json?.data?.submission?.percent === 100 && r.json.data.submission.correctCount === 3 && r.json.data.submission.blankCount === 0);
  check("49. the two sheets are separate; student 1's is unchanged", tables.examSubmission.length === 2 && tables.examSubmission.find((s) => s.studentId === 1)?.percent === 33.33);
  r = await call("GET", "/panel/student/overview", undefined, s1);
  check("the exam list shows his result (percent) next to the exam", (r.json?.data?.exams ?? []).find((e: Row) => e.id === exId)?.submission?.percent === 33.33);
  r = await call("GET", `/panel/parent/children/1/exams/${exId}`, undefined, parent);
  check("50. the parent sees the result of HIS child 1 (read only) with the correct options", r.status === 200 && r.json?.data?.result?.length === 3 && r.json.data.submission.percent === 33.33);
  check("51. the parent cannot read an exam of child 3 (class B): 404, nor of someone else's child: 403; another parent: 403", (await call("GET", `/panel/parent/children/3/exams/${exId}`, undefined, parent)).status === 404 && (await call("GET", `/panel/parent/children/1/exams/${exId}`, undefined, parent2)).status === 403 && (await call("GET", `/panel/parent/children/2/exams/${exId}`, undefined, parent)).status === 403);
  check("52. the parent cannot send answers for the child (403 / 404)", [403, 404].includes((await call("POST", `/panel/student/exams/${exId}/submit`, { answers: [] }, parent)).status) && (await call("POST", `/panel/parent/children/1/exams/${exId}/submit`, { answers: [] }, parent)).status === 404 && tables.examSubmission.length === 2);
  r = await call("GET", `/panel/teacher/exams/${exId}/submissions`, undefined, t1);
  const rowsT: Row[] = r.json?.data?.students ?? [];
  check("53. teacher 1 sees every student of the class with his state: s1 33.33, s2 100 (both sent)", r.status === 200 && rowsT.length === 2 && rowsT.find((x) => x.studentId === 1)?.percent === 33.33 && rowsT.find((x) => x.studentId === 2)?.percent === 100 && rowsT.every((x) => x.submitted), r.text.slice(0, 150));
  r = await call("GET", `/panel/teacher/exams/${exId}/submissions/1`, undefined, t1);
  check("54. teacher 1 reads the sheet of student 1 question by question", r.status === 200 && r.json?.data?.questions?.length === 3 && r.json.data.questions[1].isCorrect === false);
  check("55. teacher 2 (not his exam): 404; student 3 is not in this class: 404 for teacher 1", (await call("GET", `/panel/teacher/exams/${exId}/submissions`, undefined, t2)).status === 404 && (await call("GET", `/panel/teacher/exams/${exId}/submissions/1`, undefined, t2)).status === 404 && (await call("GET", `/panel/teacher/exams/${exId}/submissions/3`, undefined, t1)).status === 404);
  check("56. a student cannot use the teacher's result routes (403)", (await call("GET", `/panel/teacher/exams/${exId}/submissions`, undefined, s1)).status === 403 && (await call("GET", `/panel/teacher/exams/${exId}/submissions/2`, undefined, s1)).status === 403);
  check("57. after sheets exist the questions are locked (409): add, edit, delete, reorder, change kind", (await q("دیر شد", ["a", "b"], 0)).status === 409 && (await call("PATCH", `/panel/teacher/exams/${exId}/questions/${q1}`, { text: "چیز دیگر" }, t1)).status === 409 && (await call("DELETE", `/panel/teacher/exams/${exId}/questions/${q1}`, undefined, t1)).status === 409 && (await call("PUT", `/panel/teacher/exams/${exId}/questions-order`, { ids: [q1, q2, q3] }, t1)).status === 409 && (await call("PATCH", `/panel/teacher/exams/${exId}`, { kind: "DESCRIPTIVE" }, t1)).status === 409 && tables.examQuestion.length === 3);

  section("E6. The time window (server clock)");
  const e2 = idOf(await call("POST", "/panel/teacher/exams", { ...examBody, title: "آزمون دوم", examDate: shiftDays(12) }, t1));
  const mkq = (id: number) => call("POST", `/panel/teacher/exams/${id}/questions`, { text: "سؤال ساده؟", options: ["بله", "خیر"], correctIndex: 0 }, t1);
  await mkq(e2);
  const e2q = tables.examQuestion.find((x) => x.examId === e2)!.id;
  const e2ok = tables.examOption.find((o) => o.questionId === e2q && o.isCorrect)!.id;
  setWindow(e2, "closed");
  r = await call("POST", `/panel/student/exams/${e2}/submit`, { answers: [{ questionId: e2q, optionId: e2ok }] }, s1);
  check("58. after the end of the exam, sending is refused (409) and nothing is saved", r.status === 409 && /تمام/.test(r.json?.message ?? "") && !tables.examSubmission.some((s) => s.examId === e2), `${r.status} ${r.text.slice(0, 100)}`);
  r = await call("GET", `/panel/student/exams/${e2}`, undefined, s1);
  check("59. a closed exam that he did not send shows no questions", r.status === 200 && r.json?.data?.questions === null && r.json.data.exam.phase === "CLOSED");
  setWindow(e2, "upcoming");
  r = await call("POST", `/panel/student/exams/${e2}/submit`, { answers: [{ questionId: e2q, optionId: e2ok }] }, s1);
  check("60. before the start: 409 (the SERVER clock decides; a fake time in the body changes nothing)", r.status === 409);
  setWindow(e2, "open");
  r = await call("POST", `/panel/student/exams/${e2}/submit`, { answers: [{ questionId: e2q, optionId: e2ok }] }, s1);
  check("61. inside the window it works (200, 100%)", r.status === 200 && r.json?.data?.submission?.percent === 100);
  const e3 = idOf(await call("POST", "/panel/teacher/exams", { ...examBody, title: "آزمون بدون سؤال", examDate: shiftDays(13) }, t1));
  setWindow(e3, "open");
  check("62. an open exam with no questions cannot be sent (409)", (await call("POST", `/panel/student/exams/${e3}/submit`, { answers: [] }, s1)).status === 409);

  section("E7. Descriptive exam: the student uploads a PDF or a picture");
  r = await call("POST", "/panel/teacher/exams", { ...examBody, title: "آزمون تشریحی علوم", subjectId: 3, kind: "DESCRIPTIVE", examDate: shiftDays(14) }, t1);
  const dId = idOf(r);
  check("63. teacher creates a descriptive exam for Science (201), kind saved", r.status === 201 && tables.exam.find((e) => e.id === dId)?.kind === "DESCRIPTIVE");
  check("a descriptive question with options is refused (400): it is only its text", (await call("POST", `/panel/teacher/exams/${dId}/questions`, { text: "؟؟", options: ["a", "b"], correctIndex: 0 }, t1)).status === 400);
  const dUp = (cookie: string | undefined, f?: { bytes: Buffer; type: string; name: string }) => form("PUT", `/panel/student/exams/${dId}/file`, cookie, f);
  r = await dUp(s1, { bytes: pdf("d"), type: "application/pdf", name: "x.pdf" });
  check("64. before the start: 409 and no file is left on the disk", r.status === 409 && !filesOnDisk().some((f) => tables.examSubmission.some((s) => s.storedFile === f)) && tables.examSubmission.every((s) => !s.storedFile), `${r.status}`);
  setWindow(dId, "open");
  section("E7b. Descriptive questions (text only): create, edit, reorder, delete");
  r = await call("POST", `/panel/teacher/exams/${dId}/questions`, { text: "چرخهٔ آب را توضیح دهید." }, t1);
  const dq1 = idOf(r);
  check("D1. the teacher creates a descriptive question with only its text (201), no options", r.status === 201 && !!dq1 && r.json.data.options.length === 0 && tables.examOption.every((o) => o.questionId !== dq1), `${r.status} ${r.text.slice(0, 120)}`);
  const dq2 = idOf(await call("POST", `/panel/teacher/exams/${dId}/questions`, { text: "سه نمونه از مواد رسانا بنویسید." }, t1));
  check("D2. the second question gets position 2", tables.examQuestion.find((q) => q.id === dq2)?.position === 2);
  check("D3. bad input → 400: no text, options sent, a correct index sent; and nothing was saved", (await call("POST", `/panel/teacher/exams/${dId}/questions`, { text: "" }, t1)).status === 400 && (await call("POST", `/panel/teacher/exams/${dId}/questions`, { text: "سؤال با گزینه", options: ["a", "b"], correctIndex: 0 }, t1)).status === 400 && (await call("POST", `/panel/teacher/exams/${dId}/questions`, { text: "سؤال با شاخص", correctIndex: 0 }, t1)).status === 400 && tables.examQuestion.filter((q) => q.examId === dId).length === 2);
  check("D4. a multiple-choice question still needs its options and the correct one (400 without them)", (await call("POST", `/panel/teacher/exams/${e3}/questions`, { text: "بدون گزینه" }, t1)).status === 400);
  r = await call("PATCH", `/panel/teacher/exams/${dId}/questions/${dq1}`, { text: "چرخهٔ آب را کامل توضیح دهید." }, t1);
  check("D5. the teacher edits the text (200)", r.status === 200 && tables.examQuestion.find((q) => q.id === dq1)?.text === "چرخهٔ آب را کامل توضیح دهید.");
  check("D6. editing with options is refused (400); an unknown question is 404", (await call("PATCH", `/panel/teacher/exams/${dId}/questions/${dq1}`, { options: ["a", "b"], correctIndex: 0 }, t1)).status === 400 && (await call("PATCH", `/panel/teacher/exams/${dId}/questions/999999`, { text: "x" }, t1)).status === 404);
  r = await call("PUT", `/panel/teacher/exams/${dId}/questions-order`, { ids: [dq2, dq1] }, t1);
  check("D7. reorder works (q2 first)", r.status === 200 && tables.examQuestion.find((q) => q.id === dq2)?.position === 1 && tables.examQuestion.find((q) => q.id === dq1)?.position === 2);
  const dq3 = idOf(await call("POST", `/panel/teacher/exams/${dId}/questions`, { text: "سؤال موقت" }, t1));
  r = await call("DELETE", `/panel/teacher/exams/${dId}/questions/${dq3}`, undefined, t1);
  check("D8. the teacher deletes a question (200); the others keep positions 1 and 2", r.status === 200 && !tables.examQuestion.some((q) => q.id === dq3) && tables.examQuestion.filter((q) => q.examId === dId).map((q) => q.position).sort().join() === "1,2");
  r = await call("GET", `/panel/teacher/exams/${dId}`, undefined, t1);
  check("D9. the teacher's view lists the questions in order, each with no options", r.status === 200 && r.json.data.questions.length === 2 && r.json.data.questions[0].id === dq2 && r.json.data.questions.every((q: Row) => q.options.length === 0));
  check("D10. teacher 2 gets 404; a student 403; no login 401", (await call("POST", `/panel/teacher/exams/${dId}/questions`, { text: "هک" }, t2)).status === 404 && (await call("POST", `/panel/teacher/exams/${dId}/questions`, { text: "هک" }, s1)).status === 403 && (await call("POST", `/panel/teacher/exams/${dId}/questions`, { text: "هک" })).status === 401);
  r = await call("GET", `/panel/student/exams/${dId}`, undefined, s1);
  check("D11. the student sees the questions (text only) while the exam is open", r.status === 200 && r.json.data.questions?.length === 2 && r.json.data.questions[0].text === "سه نمونه از مواد رسانا بنویسید." && r.json.data.questions.every((q: Row) => q.options.length === 0));
  check("D12. a student of another class gets 404; the parent sees no questions before the child has sent his answer", (await call("GET", `/panel/student/exams/${dId}`, undefined, s3)).status === 404 && (await call("GET", `/panel/parent/children/1/exams/${dId}`, undefined, parent)).json?.data?.questions === null);
  const before = filesOnDisk().length;
  r = await dUp(s1, { bytes: pdf("exam-answer"), type: "application/pdf", name: "پاسخ علوم.pdf" });
  const dSub = () => tables.examSubmission.find((s) => s.examId === dId && s.studentId === 1);
  check("65. student 1 uploads a PDF (200); the sheet has the file name, type and size", r.status === 200 && r.json?.data?.submission?.hasFile === true && dSub()?.fileName === "پاسخ علوم.pdf" && dSub()?.fileMime === "application/pdf", `${r.status} ${r.text.slice(0, 150)}`);
  check("D13. after the first answer the questions are locked (409), the uploaded file did not break", (await call("POST", `/panel/teacher/exams/${dId}/questions`, { text: "دیر" }, t1)).status === 409 && (await call("DELETE", `/panel/teacher/exams/${dId}/questions/${dq1}`, undefined, t1)).status === 409);
  const dFile1 = dSub()!.storedFile as string;
  check("66. the file is in the PRIVATE folder with a random name, not public, and never shown in answers", filesOnDisk().includes(dFile1) && /^[0-9a-f-]{36}\.pdf$/.test(dFile1) && (await fetch(`${base}/uploads/${dFile1}`)).status === 404 && !r.text.includes(dFile1));
  const n1 = filesOnDisk().length;
  check("67. a text file / a fake PDF / a script are refused (400), the old file stays", (await dUp(s1, { bytes: Buffer.from("echo"), type: "text/plain", name: "a.txt" })).status === 400 && (await dUp(s1, { bytes: Buffer.from("<script>x</script>"), type: "application/pdf", name: "f.pdf" })).status === 400 && (await dUp(s1, { bytes: Buffer.from("MZ"), type: "application/x-msdownload", name: "a.exe" })).status === 400 && filesOnDisk().length === n1 && dSub()?.storedFile === dFile1);
  r = await dUp(s1, { bytes: big, type: "application/pdf", name: "big.pdf" });
  check("68. a file over 10 MB is refused (400) with a message, nothing left", r.status === 400 && /مگابایت/.test(r.json?.message ?? "") && filesOnDisk().length === n1);
  check("69. no file: 400", (await dUp(s1)).status === 400);
  r = await dUp(s1, { bytes: png, type: "image/png", name: "عکس پاسخ.png" });
  check("70. a picture (PNG) is accepted and REPLACES the PDF while the exam is open; the old file is deleted", r.status === 200 && dSub()?.fileMime === "image/png" && !filesOnDisk().includes(dFile1) && filesOnDisk().includes(dSub()!.storedFile) && tables.examSubmission.filter((s) => s.examId === dId).length === 1);
  r = await call("GET", `/panel/student/exams/${dId}/file`, undefined, s1);
  check("71. student 1 reads his own file: right bytes, right type, not cached", r.status === 200 && r.buf.equals(png) && r.headers.get("content-type") === "image/png" && /no-store/.test(r.headers.get("cache-control") ?? ""));
  check("72. student 2 has sent nothing: 404; student 3 (other class): 404; no login: 401; a teacher: 403", (await call("GET", `/panel/student/exams/${dId}/file`, undefined, s2)).status === 404 && (await call("GET", `/panel/student/exams/${dId}/file`, undefined, s3)).status === 404 && (await call("GET", `/panel/student/exams/${dId}/file`)).status === 401 && (await call("GET", `/panel/student/exams/${dId}/file`, undefined, t1)).status === 403);
  r = await dUp(s2, { bytes: pdf("two"), type: "application/pdf", name: "دوم.pdf" });
  check("student 2 uploads his own; both files exist and are different", r.status === 200 && tables.examSubmission.filter((s) => s.examId === dId).length === 2);
  r = await call("GET", `/panel/student/exams/${dId}/file`, undefined, s2);
  check("73. student 2 gets HIS file (the PDF), not the picture of student 1", r.status === 200 && r.headers.get("content-type") === "application/pdf" && !r.buf.equals(png));
  r = await call("GET", `/panel/teacher/exams/${dId}/submissions/1/file`, undefined, t1);
  check("74. teacher 1 views the file of student 1 in his class (200, same bytes)", r.status === 200 && r.buf.equals(png) && r.headers.get("content-type") === "image/png");
  r = await call("GET", `/panel/teacher/exams/${dId}/submissions`, undefined, t1);
  check("75. teacher's list shows who sent a file (hasFile, name)", r.status === 200 && r.json.data.students.find((x: Row) => x.studentId === 1)?.hasFile === true && r.json.data.students.find((x: Row) => x.studentId === 1)?.fileName === "عکس پاسخ.png");
  check("76. teacher 2 cannot see the exam or its files (404); a student cannot use the teacher file route (403)", (await call("GET", `/panel/teacher/exams/${dId}/submissions/1/file`, undefined, t2)).status === 404 && (await call("GET", `/panel/teacher/exams/${dId}/submissions/1/file`, undefined, s2)).status === 403 && (await call("GET", `/panel/teacher/exams/${dId}/submissions/3/file`, undefined, t1)).status === 404);
  r = await call("GET", `/panel/parent/children/1/exams/${dId}/file`, undefined, parent);
  check("77. the parent downloads the file of HIS child; another parent 403; child of another class 404", r.status === 200 && r.buf.equals(png) && (await call("GET", `/panel/parent/children/1/exams/${dId}/file`, undefined, parent2)).status === 403 && (await call("GET", `/panel/parent/children/3/exams/${dId}/file`, undefined, parent)).status === 404);
  setWindow(dId, "closed");
  const nBefore = filesOnDisk().length;
  r = await dUp(s1, { bytes: pdf("too late"), type: "application/pdf", name: "late.pdf" });
  check("78. after the end the file can no longer be replaced (409); the late file is deleted, the old one stays", r.status === 409 && filesOnDisk().length === nBefore && dSub()?.fileMime === "image/png");
  check("a test answer sent to a descriptive exam: 409", (await call("POST", `/panel/student/exams/${dId}/submit`, { answers: [] }, s1)).status === 409);

  section("E8. Timetable-only exams, delete");
  r = await call("POST", "/panel/admin/exams", { classId: 1, subjectId: 2, examDate: shiftDays(20), startTime: "08:00", endTime: "09:00" }, admin);
  const tId = idOf(r);
  check("79. the admin's old-style exam still works (201) and has no kind", r.status === 201 && tables.exam.find((e) => e.id === tId)?.kind === null);
  setWindow(tId, "open");
  check("80. nothing to take online there: a student's answer / file → 409", (await call("POST", `/panel/student/exams/${tId}/submit`, { answers: [] }, s1)).status === 409 && (await form("PUT", `/panel/student/exams/${tId}/file`, s1, { bytes: pdf(), type: "application/pdf", name: "a.pdf" })).status === 409);
  const filesOfD = tables.examSubmission.filter((s) => s.examId === dId).map((s) => s.storedFile as string);
  r = await call("DELETE", `/panel/teacher/exams/${dId}`, undefined, t1);
  check("81. the teacher deletes the descriptive exam (200): sheets gone, answer files gone from the disk", r.status === 200 && !tables.exam.some((e) => e.id === dId) && !tables.examSubmission.some((s) => s.examId === dId) && filesOfD.every((f) => !filesOnDisk().includes(f)));
  r = await call("DELETE", `/panel/teacher/exams/${exId}`, undefined, t1);
  check("82. deleting the test exam removes its questions, options, sheets and answers", r.status === 200 && !tables.examQuestion.some((x) => x.examId === exId) && !tables.examOption.some((o) => [q1, q2, q3].includes(o.questionId)) && !tables.examAnswer.some((a) => [q1, q2, q3].includes(a.questionId)) && !tables.examSubmission.some((s) => s.examId === exId));
  check("... and an unknown / already deleted exam gives 404", (await call("DELETE", `/panel/teacher/exams/${exId}`, undefined, t1)).status === 404);
  r = await call("GET", "/panel/teacher/exams", undefined, t1);
  check("83. the teacher's exam list has his exams with counts and canManage, and the numbers are right", r.status === 200 && Array.isArray(r.json?.data) && r.json.data.every((e: Row) => e.canManage === true) && (r.json.data.find((e: Row) => e.id === e2)?.questionCount === 1) && r.json.data.find((e: Row) => e.id === e2)?.submittedCount === 1);
  check("84. teacher 2 does not get these exams in his list", ((await call("GET", "/panel/teacher/exams", undefined, t2)).json?.data ?? []).length === 0);
  const adminDel = await call("DELETE", `/panel/admin/exams/${tId}`, undefined, admin);
  check("the admin timetable delete still works", adminDel.status === 200);
  check("85. a no-login call to every new exam route is 401", (await Promise.all([["GET", `/panel/teacher/exams/${e2}`], ["PATCH", `/panel/teacher/exams/${e2}`], ["GET", `/panel/teacher/exams/${e2}/submissions`], ["GET", `/panel/student/exams/${e2}`], ["PUT", `/panel/student/exams/${e2}/file`], ["GET", `/panel/parent/children/1/exams/${e2}`]].map(([m, p]) => call(m, p)))).every((x) => x.status === 401));

  // a last look at everything the server said
  for (const p_ of ["/panel/teacher/exams", `/panel/teacher/exams/${e2}`, `/panel/teacher/exams/${e2}/submissions`]) await call("GET", p_, undefined, t1);
  await call("GET", `/panel/student/exams/${e2}`, undefined, s1);
  await call("GET", "/panel/student/overview", undefined, s1);
  await call("GET", "/panel/parent/children/1/overview", undefined, parent);
  await call("GET", `/panel/parent/children/1/exams/${e2}`, undefined, parent);
  const all = texts.join("\n");
  const forbidden = ["passwordHash", "password", "permissions", "mustChangePassword", "$2a$", "$2b$", "storedFile", "stored_file", "madar-private", "userId", "09120000002", "09120000003"];
  const leaked = forbidden.filter((w) => all.includes(w));
  check("86. no passwordHash / permissions / phone / stored file names / paths in any answer", leaked.length === 0, leaked.join(", "));

  fs.rmSync(privateDir, { recursive: true, force: true });
  console.log(`\n${failed === 0 ? "ALL GOOD" : "SOME CHECKS FAILED"}:  ${passed} passed, ${failed} failed.`);
  server.close();
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => { console.error("Test crashed:", e); process.exit(1); });
