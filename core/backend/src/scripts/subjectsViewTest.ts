/**
 * Offline test of the SUBJECT categories (homework + exams): the subject cards the student panel shows (with the counters),
 * the homework / exams of ONE subject, and who may see what (student / parent / teacher). Same fake in-memory database as the other offline tests.
 *
 * Run:  npm run subjects-view:test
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

  const mkHw = (over: Row, cookie = t1) => call("POST", "/panel/teacher/homeworks", { classId: 1, subjectId: 1, title: "تکلیف آزمایشی", dueDate: shiftDays(5), ...over }, cookie);
  const subj = (list: Row[] | undefined, title: string) => (list ?? []).find((c) => c.subject === title);

  section("1. Homework: the subject cards come from the API");
  const m1 = idOf(await mkHw({ title: "ریاضی ۱" }));
  const m2 = idOf(await mkHw({ title: "ریاضی ۲" }));
  const mRead = idOf(await mkHw({ title: "ریاضی فقط مطالعه", requiresSubmission: false }));
  const mOff = idOf(await mkHw({ title: "ریاضی غیرفعال" }));
  await call("PATCH", `/panel/teacher/homeworks/${mOff}`, { isActive: false }, t1);
  const sci1 = idOf(await mkHw({ subjectId: 3, title: "علوم ۱" }));
  r = await call("GET", "/panel/student/overview", undefined, s1);
  const ov = r.json?.data;
  const hs: Row[] = ov?.homeworkSubjects ?? [];
  check("1. the student gets one card per subject that has active homework (Math, Science), nothing hard-coded", r.status === 200 && hs.length === 2 && !!subj(hs, "ریاضی") && !!subj(hs, "علوم"), JSON.stringify(hs));
  check("2. Math: 3 active homework (the inactive one is hidden), 2 unanswered (the read-only one is not counted)", subj(hs, "ریاضی")?.total === 3 && subj(hs, "ریاضی")?.pending === 2, JSON.stringify(subj(hs, "ریاضی")));
  check("3. Science: 1 homework, 1 unanswered", subj(hs, "علوم")?.total === 1 && subj(hs, "علوم")?.pending === 1);
  check("every card has the subject id of the database", subj(hs, "ریاضی")?.subjectId === 1 && subj(hs, "علوم")?.subjectId === 3);
  const list: Row[] = ov?.homeworks ?? [];
  const ofSubject = (id: number) => list.filter((h) => h.subjectId === id);
  check("4. the homework of ONE subject is found by its subjectId: Math 3, Science 1, and each item names its own subject", ofSubject(1).length === 3 && ofSubject(1).every((h) => h.subject === "ریاضی") && ofSubject(3).length === 1 && ofSubject(3)[0].subject === "علوم" && ofSubject(2).length === 0);
  check("the card total always equals the number of items of that subject", hs.every((c) => ofSubject(c.subjectId).length === c.total));

  section("2. The counter follows the student's own answers");
  r = await form("PUT", `/panel/student/homeworks/${m1}/submission`, s1, undefined, { note: "پاسخ من" });
  check("student 1 answers Math 1 (200)", r.status === 200);
  r = await call("GET", "/panel/student/overview", undefined, s1);
  check("5. Math now 1 unanswered, Science still 1; the total does not change", subj(r.json.data.homeworkSubjects, "ریاضی")?.pending === 1 && subj(r.json.data.homeworkSubjects, "ریاضی")?.total === 3 && subj(r.json.data.homeworkSubjects, "علوم")?.pending === 1);
  r = await call("GET", "/panel/student/overview", undefined, s2);
  check("6. student 2 (same class, did not answer) still has Math 2: the counters are per student", subj(r.json.data.homeworkSubjects, "ریاضی")?.pending === 2);
  r = await call("GET", "/panel/student/overview", undefined, s3);
  check("7. student 3 (class B) has no cards and no homework at all: only his own class", r.status === 200 && r.json.data.homeworkSubjects.length === 0 && r.json.data.homeworks.length === 0);
  check("... and cannot open a homework of class A (404)", (await call("GET", `/panel/student/homeworks/${m1}`, undefined, s3)).status === 404);

  section("3. Parent: the cards of HIS child only");
  r = await call("GET", "/panel/parent/children/1/overview", undefined, parent);
  check("8. the parent sees the cards of child 1 with the same counters (Math 1 unanswered)", r.status === 200 && subj(r.json.data.homeworkSubjects, "ریاضی")?.pending === 1 && subj(r.json.data.homeworkSubjects, "علوم")?.total === 1);
  r = await call("GET", "/panel/parent/children/3/overview", undefined, parent);
  check("9. child 3 (class B) has no cards", r.status === 200 && r.json.data.homeworkSubjects.length === 0);
  check("10. another parent cannot read child 1 (403); no login 401", (await call("GET", "/panel/parent/children/1/overview", undefined, parent2)).status === 403 && (await call("GET", "/panel/parent/children/1/overview")).status === 401);

  section("4. Teacher: only his own homework, each with its subject");
  r = await call("GET", "/panel/teacher/homeworks", undefined, t1);
  const th: Row[] = r.json?.data ?? [];
  check("11. teacher 1's list has his 5 homework with subjectId and subject (the cards are made from this)", r.status === 200 && th.length === 5 && th.filter((h) => h.subjectId === 1).length === 4 && th.filter((h) => h.subjectId === 3).length === 1 && th.every((h) => !!h.subject && !!h.className && typeof h.submittedCount === "number" && typeof h.studentCount === "number"));
  check("12. the answers are counted per homework (Math 1: 1 answer)", th.find((h) => h.id === m1)?.submittedCount === 1 && th.find((h) => h.id === m2)?.submittedCount === 0);
  r = await call("GET", "/panel/teacher/homeworks", undefined, t2);
  check("13. teacher 2 (teaches other things) sees none of them", r.status === 200 && r.json.data.length === 0);
  check("no login 401; a student 403 on the teacher list", (await call("GET", "/panel/teacher/homeworks")).status === 401 && (await call("GET", "/panel/teacher/homeworks", undefined, s1)).status === 403);

  section("5. Exams: the subject cards and the state of each exam");
  const today = tehranToday;
  const putExam = (id: number, subjectId: number, kind: string, title: string, date: string, startTime = "00:00", endTime = "23:58") => put("exam", { id, classId: 1, subjectId, kind, title, teacherId: 1, examDate: new Date(`${date}T00:00:00.000Z`), startTime, endTime });
  putExam(101, 1, "MULTIPLE_CHOICE", "آزمون ریاضی تستی", today);
  putExam(102, 1, "MULTIPLE_CHOICE", "آزمون ریاضی بعدی", shiftDays(3));
  putExam(103, 3, "DESCRIPTIVE", "آزمون علوم تشریحی", today);
  put("exam", { id: 104, classId: 1, subjectId: 1, kind: null, title: null, teacherId: null, examDate: new Date(`${shiftDays(9)}T00:00:00.000Z`), startTime: "08:00", endTime: "09:00" }); // old timetable-only exam
  put("exam", { id: 105, classId: 2, subjectId: 2, kind: "MULTIPLE_CHOICE", title: "آزمون کلاس ب", teacherId: 2, examDate: new Date(`${today}T00:00:00.000Z`), startTime: "00:00", endTime: "23:58" });
  put("examQuestion", { id: 201, examId: 101, text: "۲ × ۳ چند است؟", position: 1 });
  put("examOption", { id: 301, questionId: 201, text: "۵", position: 1, isCorrect: false });
  put("examOption", { id: 302, questionId: 201, text: "۶", position: 2, isCorrect: true });
  r = await call("GET", "/panel/student/overview", undefined, s1);
  let es: Row[] = r.json?.data?.examSubjects ?? [];
  const exList: Row[] = r.json?.data?.exams ?? [];
  check("14. the student gets one exam card per subject: Math 3 exams (the old timetable one too), Science 1", r.status === 200 && es.length === 2 && subj(es, "ریاضی")?.total === 3 && subj(es, "علوم")?.total === 1, JSON.stringify(es));
  check("15. nothing taken yet: Math has 2 exams he can still take, Science 1 (the plain timetable entry is not counted)", subj(es, "ریاضی")?.notTaken === 2 && subj(es, "علوم")?.notTaken === 1 && subj(es, "ریاضی")?.pendingGrading === 0 && subj(es, "ریاضی")?.graded === 0);
  const byId = (id: number) => exList.find((e) => e.id === id);
  check("16. each exam shows its state: NOT_TAKEN for the two online Math exams and Science, NOT_ONLINE for the timetable one", byId(101)?.status === "NOT_TAKEN" && byId(102)?.status === "NOT_TAKEN" && byId(103)?.status === "NOT_TAKEN" && byId(104)?.status === "NOT_ONLINE");
  check("17. the exams of ONE subject are found by subjectId: Math 3, Science 1; each item has subject, title, class, date, time and kind", exList.filter((e) => e.subjectId === 1).length === 3 && exList.filter((e) => e.subjectId === 3).length === 1 && exList.every((e) => e.subject && e.className && e.examDate && e.startTime && e.endTime && "kind" in e && "title" in e));
  check("... the exam of class B is not in his list", !exList.some((e) => e.id === 105));

  r = await call("POST", "/panel/student/exams/101/submit", { answers: [{ questionId: 201, optionId: 302 }] }, s1);
  check("18. student 1 sends the multiple-choice exam (200): it is marked at once", r.status === 200 && r.json?.data?.status === "GRADED" && r.json.data.submission?.percent === 100, `${r.status} ${r.text.slice(0, 120)}`);
  r = await form("PUT", "/panel/student/exams/103/file", s1, { bytes: pdf("sci"), type: "application/pdf", name: "علوم.pdf" });
  check("19. student 1 uploads the descriptive answer (200): waiting for the teacher", r.status === 200 && r.json?.data?.status === "PENDING_GRADING", `${r.status} ${r.text.slice(0, 120)}`);
  r = await call("GET", "/panel/student/overview", undefined, s1);
  es = r.json.data.examSubjects;
  check("20. the cards follow: Math 1 can still be taken + 1 graded; Science 0 to take + 1 waiting for the teacher", subj(es, "ریاضی")?.notTaken === 1 && subj(es, "ریاضی")?.graded === 1 && subj(es, "علوم")?.notTaken === 0 && subj(es, "علوم")?.pendingGrading === 1, JSON.stringify(es));
  check("the list shows the new states (GRADED / PENDING_GRADING) and the other Math exam is still NOT_TAKEN", r.json.data.exams.find((e: Row) => e.id === 101)?.status === "GRADED" && r.json.data.exams.find((e: Row) => e.id === 103)?.status === "PENDING_GRADING" && r.json.data.exams.find((e: Row) => e.id === 102)?.status === "NOT_TAKEN");
  r = await call("GET", "/panel/student/overview", undefined, s2);
  check("21. student 2 (same class) is not affected by the answers of student 1 (Math 2 to take, Science 1)", subj(r.json.data.examSubjects, "ریاضی")?.notTaken === 2 && subj(r.json.data.examSubjects, "علوم")?.notTaken === 1 && subj(r.json.data.examSubjects, "ریاضی")?.graded === 0);
  r = await call("GET", "/panel/student/overview", undefined, s3);
  check("22. student 3 (class B) has only the cards of his own class (Persian 1), never Math or Science", r.json.data.examSubjects.length === 1 && r.json.data.examSubjects[0].subject === "فارسی" && !r.json.data.exams.some((e: Row) => e.classId === 1));
  check("... and cannot open an exam of class A (404)", (await call("GET", "/panel/student/exams/101", undefined, s3)).status === 404);

  section("6. Parent and teacher: exams");
  r = await call("GET", "/panel/parent/children/1/overview", undefined, parent);
  check("23. the parent sees the exam cards and states of child 1 (Math 1 graded, Science 1 waiting)", subj(r.json.data.examSubjects, "ریاضی")?.graded === 1 && subj(r.json.data.examSubjects, "علوم")?.pendingGrading === 1);
  r = await call("GET", "/panel/parent/children/3/overview", undefined, parent);
  check("24. child 3 sees only class B (Persian), not the exams of child 1", r.json.data.examSubjects.length === 1 && r.json.data.examSubjects[0].subject === "فارسی");
  check("25. another parent: 403; no login: 401", (await call("GET", "/panel/parent/children/1/overview", undefined, parent2)).status === 403 && (await call("GET", "/panel/parent/children/1/overview")).status === 401);
  r = await call("GET", "/panel/teacher/exams", undefined, t1);
  const te: Row[] = r.json?.data ?? [];
  check("26. teacher 1's exam list has subjectId + subject on every exam (the cards are made from this): Math 3, Science 1; class B's exam is not there", r.status === 200 && te.filter((e) => e.subjectId === 1).length === 3 && te.filter((e) => e.subjectId === 3).length === 1 && !te.some((e) => e.id === 105) && te.every((e) => !!e.subject), JSON.stringify(te.map((e) => [e.id, e.subjectId])));
  check("27. the counts are right (Math 101: 1 sheet, Science 103: 1 sheet)", te.find((e) => e.id === 101)?.submittedCount === 1 && te.find((e) => e.id === 103)?.submittedCount === 1 && te.find((e) => e.id === 102)?.submittedCount === 0);
  r = await call("GET", "/panel/teacher/exams", undefined, t2);
  check("28. teacher 2 sees only the exam of his class B (Persian), none of class A", r.status === 200 && r.json.data.length === 1 && r.json.data[0].id === 105);
  check("29. no login: 401 (teacher list, student exam page); a teacher on the student route: 403", (await call("GET", "/panel/teacher/exams")).status === 401 && (await call("GET", "/panel/student/exams/101")).status === 401 && (await call("GET", "/panel/student/exams/101", undefined, t1)).status === 403);

  const all = texts.join("\n");
  const forbidden = ["passwordHash", "password", "permissions", "mustChangePassword", "$2a$", "$2b$", "storedFile", "stored_file", "madar-private", "userId", "09120000002", "09120000003"];
  const leaked = forbidden.filter((w) => all.includes(w));
  check("30. no passwordHash / permissions / phone / stored file names / paths in any answer", leaked.length === 0, leaked.join(", "));

  fs.rmSync(privateDir, { recursive: true, force: true });
  console.log(`\n${failed === 0 ? "ALL GOOD" : "SOME CHECKS FAILED"}:  ${passed} passed, ${failed} failed.`);
  server.close();
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => { console.error("Test crashed:", e); process.exit(1); });
