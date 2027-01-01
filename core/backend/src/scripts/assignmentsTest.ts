/**
 * Offline test of the homework system (step 10): the teacher's homework (+ private attachment), the students' answers
 * (one per student, replaced before the deadline, "late" after it), the private file downloads, and who may see what
 * (teacher / student / parent). Same fake in-memory database as the other offline tests; the files are REAL (a temporary folder).
 *
 * Run:  npm run assignments:test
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
    if (key === "parentId_studentId" || key === "homeworkId_studentId") return matches(row, cond as Row);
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
  homework: () => ({ isActive: true, requiresSubmission: true, description: null, attachmentName: null, attachmentFile: null, attachmentMime: null, createdAt: new Date() }),
  homeworkSubmission: () => ({ note: null, fileName: null, storedFile: null, fileMime: null, fileSize: null }),
};

function delegate(table: string) {
  const rows = () => tables[table];
  const checkUnique = (data: Row, selfId?: number) => {
    if (table === "homeworkSubmission" && rows().some((r) => r.id !== selfId && r.homeworkId === data.homeworkId && r.studentId === data.studentId)) throw unique(["homework_id", "student_id"]);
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

  section("1. Teacher creates homework");
  const hwBody = { classId: 1, subjectId: 1, title: "تمرین کسرها", description: "صفحهٔ ۱۲ تا ۱۵", dueDate: shiftDays(5) };
  r = await call("POST", "/panel/teacher/homeworks", hwBody, t1);
  check("1. teacher 1 creates homework for his class and subject (201)", r.status === 201 && typeof r.json?.data?.id === "number", `${r.status} ${r.text.slice(0, 150)}`);
  const hwId = r.json?.data?.id;
  const row = tables.homework.find((h) => h.id === hwId);
  check("2. saved in the database: title, due date, active", !!row && row.title === "تمرین کسرها" && row.isActive === true && row.dueDate.toISOString().slice(0, 10) === shiftDays(5));
  check("3. connected to the right class, subject and teacher (A, Math, teacher 1)", row?.classId === 1 && row?.subjectId === 1 && row?.teacherId === 1);
  check("a class he does NOT teach: 403 (teacher 1 → class B)", (await call("POST", "/panel/teacher/homeworks", { ...hwBody, classId: 2 }, t1)).status === 403);
  check("a subject he does not teach in that class: 403 (Persian in class A)", (await call("POST", "/panel/teacher/homeworks", { ...hwBody, subjectId: 2 }, t1)).status === 403);
  check("bad data: short title 400, bad date 400, unknown field is ignored but title missing 400", (await call("POST", "/panel/teacher/homeworks", { ...hwBody, title: "x" }, t1)).status === 400 && (await call("POST", "/panel/teacher/homeworks", { ...hwBody, dueDate: "فردا" }, t1)).status === 400 && (await call("POST", "/panel/teacher/homeworks", { classId: 1, subjectId: 1, dueDate: shiftDays(1) }, t1)).status === 400);
  check("... and none of these left a row behind", tables.homework.length === 1);

  section("2. Teacher's attachment (private file, same upload tools, PDF allowed)");
  r = await form("PUT", `/panel/teacher/homeworks/${hwId}/attachment`, t1, { bytes: pdf("v1"), type: "application/pdf", name: "تمرین.pdf" });
  check("teacher uploads a PDF attachment (200); the answer says it has one", r.status === 200 && r.json?.data?.hasAttachment === true && r.json.data.attachmentName === "تمرین.pdf", `${r.status} ${r.text.slice(0, 150)}`);
  const stored1 = tables.homework.find((h) => h.id === hwId)!.attachmentFile as string;
  check("the file is on the disk in the PRIVATE folder with a random name (.pdf)", filesOnDisk().includes(stored1) && /^[0-9a-f-]{36}\.pdf$/.test(stored1));
  check("... and it is NOT reachable as a public file (/uploads/<name> is 404)", (await raw("GET", `/../uploads/${stored1}`)).status === 404 && (await fetch(`${base}/uploads/${stored1}`)).status === 404);
  check("the answers never show the stored name or a path", !/attachmentFile|storedFile|private-uploads|madar-private/.test(r.text) && !r.text.includes(stored1));
  const n0 = filesOnDisk().length;
  check("11. a text file / script is refused (400), nothing saved", (await form("PUT", `/panel/teacher/homeworks/${hwId}/attachment`, t1, { bytes: Buffer.from("echo hello"), type: "text/plain", name: "a.txt" })).status === 400 && (await form("PUT", `/panel/teacher/homeworks/${hwId}/attachment`, t1, { bytes: Buffer.from("MZ..."), type: "application/x-msdownload", name: "a.exe" })).status === 400 && filesOnDisk().length === n0);
  check("11. a file that only CLAIMS to be a PDF (text inside) is refused (400) and removed from the disk", (await form("PUT", `/panel/teacher/homeworks/${hwId}/attachment`, t1, { bytes: Buffer.from("<script>alert(1)</script>"), type: "application/pdf", name: "x.pdf" })).status === 400 && filesOnDisk().length === n0);
  const big = Buffer.alloc(10 * 1024 * 1024 + 10, 0x41); big.write("%PDF-1.4", 0);
  r = await form("PUT", `/panel/teacher/homeworks/${hwId}/attachment`, t1, { bytes: big, type: "application/pdf", name: "big.pdf" });
  check("12. a file bigger than 10 MB is refused (400) with a message, nothing left on the disk", r.status === 400 && /مگابایت/.test(r.json?.message ?? "") && filesOnDisk().length === n0, `${r.status} ${r.text.slice(0, 120)}`);
  check("no file at all: 400", (await form("PUT", `/panel/teacher/homeworks/${hwId}/attachment`, t1)).status === 400);
  r = await form("PUT", `/panel/teacher/homeworks/${hwId}/attachment`, t1, { bytes: png, type: "image/png", name: "شکل.png" });
  const stored2 = tables.homework.find((h) => h.id === hwId)!.attachmentFile as string;
  check("a new attachment (PNG) REPLACES the old one and the old file is deleted from the disk", r.status === 200 && stored2 !== stored1 && !filesOnDisk().includes(stored1) && filesOnDisk().includes(stored2));
  check("another teacher cannot change his attachment (404) and his file stays", (await form("PUT", `/panel/teacher/homeworks/${hwId}/attachment`, t2, { bytes: pdf("hack"), type: "application/pdf", name: "h.pdf" })).status === 404 && tables.homework.find((h) => h.id === hwId)!.attachmentFile === stored2 && filesOnDisk().length === n0);
  check("no login: 401; a student on the teacher route: 403", (await form("PUT", `/panel/teacher/homeworks/${hwId}/attachment`, undefined, { bytes: pdf(), type: "application/pdf", name: "a.pdf" })).status === 401 && (await form("PUT", `/panel/teacher/homeworks/${hwId}/attachment`, s1, { bytes: pdf(), type: "application/pdf", name: "a.pdf" })).status === 403 && filesOnDisk().length === n0);

  section("3. Students see only the homework of their own class");
  r = await call("GET", "/panel/student/overview", undefined, s1);
  const list1 = r.json?.data?.homeworks ?? [];
  check("4. student 1 (class A) sees the homework, with subject, due date, attachment and his status NOT_SUBMITTED", r.status === 200 && list1.length === 1 && list1[0].id === hwId && list1[0].subject === "ریاضی" && list1[0].hasAttachment === true && list1[0].status === "NOT_SUBMITTED" && !!list1[0].deadline, r.text.slice(0, 100));
  r = await call("GET", "/panel/student/overview", undefined, s3);
  check("5. student 3 (class B) does NOT see it (list empty)", r.status === 200 && r.json.data.homeworks.length === 0);
  check("5. ... and cannot open it by its address: detail 404, attachment 404", (await call("GET", `/panel/student/homeworks/${hwId}`, undefined, s3)).status === 404 && (await call("GET", `/panel/student/homeworks/${hwId}/attachment`, undefined, s3)).status === 404);
  r = await call("GET", `/panel/student/homeworks/${hwId}`, undefined, s1);
  check("student 1 opens the detail (200)", r.status === 200 && r.json?.data?.title === "تمرین کسرها" && r.json.data.submission === null);
  r = await call("GET", `/panel/student/homeworks/${hwId}/attachment`, undefined, s1);
  check("student 1 downloads the attachment: right bytes, right type, not cached", r.status === 200 && r.headers.get("content-type") === "image/png" && r.buf.equals(png) && /no-store/.test(r.headers.get("cache-control") ?? "") && r.headers.get("x-content-type-options") === "nosniff");
  check("a teacher / parent / no login cannot use the student route (403 / 403 / 401)", (await call("GET", `/panel/student/homeworks/${hwId}`, undefined, t1)).status === 403 && (await call("GET", `/panel/student/homeworks/${hwId}/attachment`, undefined, parent)).status === 403 && (await call("GET", `/panel/student/homeworks/${hwId}`)).status === 401);

  section("4. Student sends the answer");
  r = await form("PUT", `/panel/student/homeworks/${hwId}/submission`, s1, { bytes: pdf("answer-1"), type: "application/pdf", name: "پاسخ علی.pdf" }, { note: "پاسخ اول" });
  check("6. student 1 sends a PDF + a note (200), status SUBMITTED (on time)", r.status === 200 && r.json?.data?.status === "SUBMITTED" && r.json.data.submission?.note === "پاسخ اول" && r.json.data.submission.fileName === "پاسخ علی.pdf", `${r.status} ${r.text.slice(0, 200)}`);
  const sub1 = tables.homeworkSubmission.find((x) => x.studentId === 1 && x.homeworkId === hwId);
  check("... exactly ONE row in the database for (homework, student 1)", tables.homeworkSubmission.filter((x) => x.homeworkId === hwId && x.studentId === 1).length === 1 && !!sub1?.storedFile);
  const answer1File = sub1!.storedFile as string;
  check("... the answers of the student never show the stored file name / path", !r.text.includes(answer1File) && !/storedFile|fileMime/.test(r.text));
  r = await form("PUT", `/panel/student/homeworks/${hwId}/submission`, s1, { bytes: pdf("answer-2"), type: "application/pdf", name: "پاسخ دوم.pdf" }, { note: "پاسخ اصلاح‌شده" });
  const subs1 = tables.homeworkSubmission.filter((x) => x.homeworkId === hwId && x.studentId === 1);
  check("17. sending again BEFORE the deadline replaces the answer: still ONE row, new note, new file name", r.status === 200 && subs1.length === 1 && subs1[0].note === "پاسخ اصلاح‌شده" && subs1[0].fileName === "پاسخ دوم.pdf");
  check("17. ... and the OLD file was deleted from the disk, the new one is there", !filesOnDisk().includes(answer1File) && filesOnDisk().includes(subs1[0].storedFile));
  r = await form("PUT", `/panel/student/homeworks/${hwId}/submission`, s1, undefined, { note: "فقط توضیح تازه" });
  check("a note-only change keeps the file (200)", r.status === 200 && tables.homeworkSubmission.find((x) => x.studentId === 1)!.note === "فقط توضیح تازه" && tables.homeworkSubmission.find((x) => x.studentId === 1)!.fileName === "پاسخ دوم.pdf");
  const dirBefore = filesOnDisk().length;
  check("11. an invalid answer file is refused (400): text file, fake PDF; 12. over 10 MB (400); nothing new on the disk", (await form("PUT", `/panel/student/homeworks/${hwId}/submission`, s1, { bytes: Buffer.from("hello"), type: "text/plain", name: "a.txt" })).status === 400 && (await form("PUT", `/panel/student/homeworks/${hwId}/submission`, s1, { bytes: Buffer.from("not a pdf"), type: "application/pdf", name: "a.pdf" })).status === 400 && (await form("PUT", `/panel/student/homeworks/${hwId}/submission`, s1, { bytes: big, type: "application/pdf", name: "b.pdf" })).status === 400 && filesOnDisk().length === dirBefore);
  check("... and the refused tries did not change his saved answer", tables.homeworkSubmission.find((x) => x.studentId === 1)!.fileName === "پاسخ دوم.pdf");
  check("empty answer (no file, no note) from student 2: 400, no row", (await form("PUT", `/panel/student/homeworks/${hwId}/submission`, s2)).status === 400 && !tables.homeworkSubmission.some((x) => x.studentId === 2));
  r = await form("PUT", `/panel/student/homeworks/${hwId}/submission`, s2, { bytes: png, type: "image/png", name: "سارا.png" }, { note: "پاسخ سارا", studentId: "1" });
  check("7. student 2 sends an answer and tries to pass «studentId=1»: it is IGNORED — his own row is created, student 1's row is untouched", r.status === 200 && tables.homeworkSubmission.filter((x) => x.homeworkId === hwId).length === 2 && tables.homeworkSubmission.find((x) => x.studentId === 2)!.note === "پاسخ سارا" && tables.homeworkSubmission.find((x) => x.studentId === 1)!.note === "فقط توضیح تازه");
  check("7. student 3 (other class) cannot send an answer to this homework (404), and nothing is stored", (await form("PUT", `/panel/student/homeworks/${hwId}/submission`, s3, { bytes: pdf(), type: "application/pdf", name: "a.pdf" })).status === 404 && tables.homeworkSubmission.length === 2);
  check("a student can open his OWN answer file, and only his: right bytes", (await call("GET", `/panel/student/homeworks/${hwId}/submission/file`, undefined, s2)).buf.equals(png) && (await call("GET", `/panel/student/homeworks/${hwId}/submission/file`, undefined, s3)).status === 404);
  check("no login: 401; a parent cannot send an answer (403); a teacher cannot (403)", (await form("PUT", `/panel/student/homeworks/${hwId}/submission`, undefined, { bytes: pdf(), type: "application/pdf", name: "a.pdf" })).status === 401 && (await form("PUT", `/panel/student/homeworks/${hwId}/submission`, parent, { bytes: pdf(), type: "application/pdf", name: "a.pdf" })).status === 403 && (await form("PUT", `/panel/student/homeworks/${hwId}/submission`, t1, { bytes: pdf(), type: "application/pdf", name: "a.pdf" })).status === 403 && tables.homeworkSubmission.length === 2);

  section("5. Deadline and «late»");
  put("homework", { id: 50, classId: 1, subjectId: 1, teacherId: 1, title: "تکلیف دیروز", dueDate: new Date(`${shiftDays(-1)}T00:00:00.000Z`) });
  put("homework", { id: 51, classId: 1, subjectId: 1, teacherId: 1, title: "تکلیف امروز", dueDate: new Date(`${tehranToday}T00:00:00.000Z`) });
  put("homework", { id: 52, classId: 1, subjectId: 1, teacherId: 1, title: "تکلیف فردا", dueDate: new Date(`${shiftDays(1)}T00:00:00.000Z`) });
  r = await call("GET", "/panel/student/homeworks/50", undefined, s1);
  check("18. before any answer an expired homework says pastDeadline = true, NOT_SUBMITTED", r.json?.data?.pastDeadline === true && r.json.data.status === "NOT_SUBMITTED");
  r = await form("PUT", "/panel/student/homeworks/50/submission", s1, undefined, { note: "دیر شد" });
  check("18. a FIRST answer after the deadline is accepted and marked LATE", r.status === 200 && r.json?.data?.status === "LATE", `${r.status} ${r.text.slice(0, 120)}`);
  r = await form("PUT", "/panel/student/homeworks/50/submission", s1, undefined, { note: "تغییر بعد از مهلت" });
  check("17. changing that answer after the deadline is refused (409), it stays as it was", r.status === 409 && tables.homeworkSubmission.find((x) => x.homeworkId === 50)!.note === "دیر شد");
  r = await form("PUT", "/panel/student/homeworks/51/submission", s1, undefined, { note: "امروز" });
  check("18. due TODAY: still on time until the end of the day (SUBMITTED, not late)", r.status === 200 && r.json?.data?.status === "SUBMITTED");
  r = await form("PUT", "/panel/student/homeworks/52/submission", s1, undefined, { note: "فردا" });
  check("18. due tomorrow: SUBMITTED, pastDeadline false", r.json?.data?.status === "SUBMITTED" && r.json.data.pastDeadline === false);
  r = await call("GET", "/panel/student/overview", undefined, s1);
  const st = Object.fromEntries((r.json.data.homeworks as Row[]).map((h) => [h.id, h.status]));
  check("18. the overview shows the right status for each: yesterday LATE, today SUBMITTED, tomorrow SUBMITTED, the first NOT… (answered) SUBMITTED", st[50] === "LATE" && st[51] === "SUBMITTED" && st[52] === "SUBMITTED" && st[hwId] === "SUBMITTED", JSON.stringify(st));

  section("6. Teacher sees the answers of HIS class");
  r = await call("GET", `/panel/teacher/homeworks/${hwId}/submissions`, undefined, t1);
  const rows = r.json?.data?.students ?? [];
  check("8. teacher 1 sees every student of class A with a status: student 1 and 2 SUBMITTED", r.status === 200 && rows.length === 2 && rows.every((x: Row) => x.status === "SUBMITTED") && rows.find((x: Row) => x.studentId === 1).note === "فقط توضیح تازه" && rows.find((x: Row) => x.studentId === 2).hasFile === true, r.text.slice(0, 200));
  check("... student 3 (class B) is not in that list", !rows.some((x: Row) => x.studentId === 3));
  r = await call("GET", "/panel/teacher/homeworks/50/submissions", undefined, t1);
  check("a homework without answers for student 2 shows him NOT_SUBMITTED, and student 1 LATE", r.json?.data?.students?.find((x: Row) => x.studentId === 2).status === "NOT_SUBMITTED" && r.json.data.students.find((x: Row) => x.studentId === 1).status === "LATE");
  r = await call("GET", `/panel/teacher/homeworks/${hwId}/submissions/2/file`, undefined, t1);
  check("teacher downloads student 2's answer file: right bytes and type", r.status === 200 && r.buf.equals(png) && r.headers.get("content-type") === "image/png");
  check("a student without a file → 404", (await call("GET", "/panel/teacher/homeworks/51/submissions/1/file", undefined, t1)).status === 404);
  check("9. teacher 2 (class B only) cannot see these answers (404) nor download a file (404)", (await call("GET", `/panel/teacher/homeworks/${hwId}/submissions`, undefined, t2)).status === 404 && (await call("GET", `/panel/teacher/homeworks/${hwId}/submissions/2/file`, undefined, t2)).status === 404 && (await call("GET", `/panel/teacher/homeworks/${hwId}/attachment`, undefined, t2)).status === 404);
  check("the answers are closed to students, parents, staff and no login (403 / 403 / 403 / 401)", (await call("GET", `/panel/teacher/homeworks/${hwId}/submissions`, undefined, s1)).status === 403 && (await call("GET", `/panel/teacher/homeworks/${hwId}/submissions`, undefined, parent)).status === 403 && (await call("GET", `/panel/teacher/homeworks/${hwId}/submissions`, undefined, noPerm)).status === 403 && (await call("GET", `/panel/teacher/homeworks/${hwId}/submissions`)).status === 401);
  r = await call("GET", "/panel/teacher/homeworks", undefined, t1);
  const mineRow = (r.json?.data ?? []).find((h: Row) => h.id === hwId);
  check("the teacher's list has only HIS homework with the counters (2 of 2 handed in)", r.status === 200 && (r.json.data as Row[]).every((h) => h.className === "ششم الف") && mineRow?.studentCount === 2 && mineRow.submittedCount === 2 && mineRow.lateCount === 0);
  check("teacher 2's list is empty (he made none)", (await call("GET", "/panel/teacher/homeworks", undefined, t2)).json?.data?.length === 0);

  section("7. Edit, deactivate, delete");
  r = await call("PATCH", `/panel/teacher/homeworks/${hwId}`, { title: "تمرین کسرها (ویرایش)", dueDate: shiftDays(7) }, t1);
  check("15. teacher edits title and due date (200), DB changed", r.status === 200 && tables.homework.find((h) => h.id === hwId)!.title === "تمرین کسرها (ویرایش)" && tables.homework.find((h) => h.id === hwId)!.dueDate.toISOString().slice(0, 10) === shiftDays(7), `${r.status} ${r.text.slice(0, 150)}`);
  check("15. bad edits: empty 400, short title 400, unknown field 400, unknown id 404, other teacher 404 (and nothing changed)", (await call("PATCH", `/panel/teacher/homeworks/${hwId}`, {}, t1)).status === 400 && (await call("PATCH", `/panel/teacher/homeworks/${hwId}`, { title: "x" }, t1)).status === 400 && (await call("PATCH", `/panel/teacher/homeworks/${hwId}`, { classId: 2 }, t1)).status === 400 && (await call("PATCH", "/panel/teacher/homeworks/999", { title: "عنوان" }, t1)).status === 404 && (await call("PATCH", `/panel/teacher/homeworks/${hwId}`, { title: "هک شد" }, t2)).status === 404 && tables.homework.find((h) => h.id === hwId)!.title === "تمرین کسرها (ویرایش)");
  r = await call("PATCH", `/panel/teacher/homeworks/${hwId}`, { isActive: false }, t1);
  check("16. teacher deactivates the homework (200)", r.status === 200 && r.json?.data?.isActive === false && tables.homework.find((h) => h.id === hwId)!.isActive === false);
  r = await call("GET", "/panel/student/overview", undefined, s1);
  check("16. ... students no longer see it in the list, cannot open it (404) and cannot send answers (404)", !(r.json.data.homeworks as Row[]).some((h) => h.id === hwId) && (await call("GET", `/panel/student/homeworks/${hwId}`, undefined, s1)).status === 404 && (await form("PUT", `/panel/student/homeworks/${hwId}/submission`, s1, undefined, { note: "x" })).status === 404);
  check("16. ... but the teacher still has it, with its answers", (await call("GET", `/panel/teacher/homeworks/${hwId}/submissions`, undefined, t1)).status === 200);
  check("... he activates it again (200) and students see it", (await call("PATCH", `/panel/teacher/homeworks/${hwId}`, { isActive: true }, t1)).status === 200 && (await call("GET", `/panel/student/homeworks/${hwId}`, undefined, s1)).status === 200);

  section("8. Parents see only their own children's homework (read only)");
  r = await call("GET", "/panel/parent/children/1/overview", undefined, parent);
  check("10. parent: child 1's overview shows class A homework with his status", r.status === 200 && (r.json.data.homeworks as Row[]).some((h) => h.id === hwId && h.status === "SUBMITTED") && (r.json.data.homeworks as Row[]).every((h) => h.className === "ششم الف"));
  r = await call("GET", "/panel/parent/children/3/overview", undefined, parent);
  check("10. ... child 3 (class B) is separate: none of class A's homework", r.status === 200 && r.json.data.homeworks.length === 0);
  check("10. another family's parent cannot read child 1's homework (403)", (await call("GET", "/panel/parent/children/1/overview", undefined, parent2)).status === 403);
  r = await call("GET", `/panel/parent/children/1/homeworks/${hwId}/attachment`, undefined, parent);
  check("the parent downloads the attachment of child 1's homework (200, right bytes)", r.status === 200 && r.buf.equals(png));
  check("... but not through child 3 (class B → 404) and not through a stranger's parent account (403)", (await call("GET", `/panel/parent/children/3/homeworks/${hwId}/attachment`, undefined, parent)).status === 404 && (await call("GET", `/panel/parent/children/1/homeworks/${hwId}/attachment`, undefined, parent2)).status === 403);
  const subsBeforeParent = tables.homeworkSubmission.length;
  const filesBeforeParent = filesOnDisk().length;
  const pr = await form("PUT", `/panel/parent/children/1/homeworks/${hwId}/submission`, parent, { bytes: pdf(), type: "application/pdf", name: "p.pdf" }, { note: "من والدم" });
  check("a parent cannot send an answer (the route does not exist: 404), nothing stored", pr.status === 404 && tables.homeworkSubmission.length === subsBeforeParent && filesOnDisk().length === filesBeforeParent);

  section("9. Delete");
  const filesBefore = filesOnDisk().length;
  const answerFiles = tables.homeworkSubmission.filter((x) => x.homeworkId === hwId && x.storedFile).map((x) => x.storedFile as string);
  check("another teacher cannot delete it (404)", (await call("DELETE", `/panel/teacher/homeworks/${hwId}`, undefined, t2)).status === 404 && tables.homework.some((h) => h.id === hwId));
  check("a student / no login cannot delete it (403 / 401)", (await call("DELETE", `/panel/teacher/homeworks/${hwId}`, undefined, s1)).status === 403 && (await call("DELETE", `/panel/teacher/homeworks/${hwId}`)).status === 401);
  check("16. the teacher deletes it (200): gone from the DB", (await call("DELETE", `/panel/teacher/homeworks/${hwId}`, undefined, t1)).status === 200 && !tables.homework.some((h) => h.id === hwId));
  check("16. ... its attachment and the students' answer files are deleted from the disk too", !filesOnDisk().includes(tables.homework.find((h) => h.id === hwId)?.attachmentFile) && answerFiles.every((f) => !filesOnDisk().includes(f)) && filesOnDisk().length === filesBefore - 1 - answerFiles.length, `${filesOnDisk().length} vs ${filesBefore}`);
  check("deleting again: 404", (await call("DELETE", `/panel/teacher/homeworks/${hwId}`, undefined, t1)).status === 404);

  section("10. Permissions and secrets");
  const att: [string, string][] = [["GET", "/panel/teacher/homeworks"], ["POST", "/panel/teacher/homeworks"], ["PATCH", "/panel/teacher/homeworks/51"], ["DELETE", "/panel/teacher/homeworks/51"], ["GET", "/panel/teacher/homeworks/51/submissions"]];
  for (const [who, cookie] of [["staff without permission", noPerm], ["admin (not a teacher)", admin], ["student", s1], ["parent", parent]] as [string, string][]) {
    const codes: number[] = [];
    for (const [m, p] of att) codes.push((await call(m, p, m === "POST" ? hwBody : m === "PATCH" ? { title: "هک شد" } : undefined, cookie)).status);
    check(`14. ${who}: every teacher homework API is refused (403)`, codes.every((c) => c === 403), codes.join(","));
  }
  const codes401: number[] = [];
  for (const [m, p] of att) codes401.push((await call(m, p, m === "POST" ? hwBody : m === "PATCH" ? { title: "x yz" } : undefined)).status);
  check("13. no login: 401 everywhere", codes401.every((c) => c === 401), codes401.join(","));
  check("... nothing was changed by those attempts", tables.homework.find((h) => h.id === 51)!.title === "تکلیف امروز");
  for (const p of ["/panel/teacher/homeworks"]) await call("GET", p, undefined, t1);
  await call("GET", "/panel/student/overview", undefined, s1);
  await call("GET", "/panel/parent/children/1/overview", undefined, parent);
  const all = texts.join("\n");
  const forbidden = ["passwordHash", "password", "permissions", "mustChangePassword", "$2a$", "$2b$", "storedFile", "attachmentFile", "stored_file", "madar-private", "userId", "09120000002"];
  const leaked = forbidden.filter((w) => all.includes(w));
  check("no passwordHash / permissions / phone / stored file names / paths in any homework answer", leaked.length === 0, leaked.join(", "));

  fs.rmSync(privateDir, { recursive: true, force: true });
  console.log(`\n${failed === 0 ? "ALL GOOD" : "SOME CHECKS FAILED"}:  ${passed} passed, ${failed} failed.`);
  server.close();
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => { console.error("Test crashed:", e); process.exit(1); });
