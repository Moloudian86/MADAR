/**
 * Offline test of the CMS (step 6): news, events, teachers' public profiles, the public /news /events /staff /teachers
 * APIs, the student / parent panels' use of the SAME APIs, and the permissions that protect all of it.
 * NO database and NO running server needed: MySQL is replaced by a small in-memory fake (unique indexes give
 * P2002 errors, a failed transaction is undone). The real Express app, the real middleware and the real services run.
 *
 * Run:  npm run cms:test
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
const tables: Record<string, Row[]> = { user: [], teacher: [], parent: [], student: [], enrollment: [], contactMessage: [], schoolClass: [], news: [], event: [], parentStudent: [], newsCategory: [], eventCategory: [], galleryCategory: [], galleryImage: [], facility: [] };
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
    const v = row[key];
    if (cond !== null && typeof cond === "object" && !(cond instanceof Date)) {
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
  galleryImage: { category: (g) => tables.galleryCategory.find((c) => c.id === g.categoryId) ?? null },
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
    delete: async ({ where }: Row) => {
      await tick();
      const r = one(where);
      if (!r) throw new Prisma.PrismaClientKnownRequestError("not found", { code: "P2025", clientVersion: "test" });
      tables[table] = tables[table].filter((x) => x !== r);
      return r;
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

  put("user", { id: 1, phone: "09120000001", passwordHash: hash("Admin@12345"), role: "ADMIN", firstName: "مدیر", lastName: "سیستم" });
  put("user", { id: 2, phone: "09120000002", passwordHash: hash("Teacher@12345"), role: "TEACHER", firstName: "محمد", lastName: "احمدی", position: "معلم ششم" });
  put("teacher", { id: 1, userId: 2, firstName: "محمد", lastName: "احمدی", position: "معلم ششم", subject: "ریاضی", degree: "ارشد", experienceYears: 5, bio: "سلام", imageUrl: null });
  put("teacher", { id: 2, userId: null, firstName: "زهرا", lastName: "کریمی", position: "معلم اول", subject: "فارسی", degree: "کارشناسی", experienceYears: 3, bio: null, imageUrl: null, isActive: false });
  put("user", { id: 3, phone: "09121234567", passwordHash: hash("Parent@12345"), role: "PARENT", firstName: "حسن", lastName: "رضایی" });
  put("parent", { id: 1, userId: 3, firstName: "حسن", lastName: "رضایی", phone: "09121234567" });
  put("user", { id: 4, phone: null, passwordHash: hash("Student@12345"), role: "STUDENT", firstName: "علی", lastName: "رضایی" });
  put("student", { id: 1, userId: 4, firstName: "علی", lastName: "رضایی", studentCode: "1405-6-001", nationalCode: "0013542419", gradeLevel: 6, isActive: true, entryYear: 1405, entryGrade: 6, entrySequence: 1 });
  put("parentStudent", { parentId: 1, studentId: 1, relationship: "FATHER" });
  // staff accounts: nothing / only news / only events
  put("user", { id: 5, phone: "09125550005", passwordHash: hash("Staff-Pass-5"), role: "STAFF", firstName: "بی", lastName: "دسترسی", position: "مسئول دفتر", permissions: [] });
  put("user", { id: 6, phone: "09125550006", passwordHash: hash("Staff-Pass-6"), role: "STAFF", firstName: "خبر", lastName: "نگار", position: "رسانه", permissions: ["MANAGE_NEWS"] });
  put("user", { id: 7, phone: "09125550007", passwordHash: hash("Staff-Pass-7"), role: "STAFF", firstName: "رویداد", lastName: "ساز", position: "فعالیت‌ها", permissions: ["MANAGE_EVENTS"] });
  // fine-grained staff: one permission each
  put("user", { id: 12, phone: "09125550012", passwordHash: hash("Staff-Pass-12"), role: "STAFF", firstName: "خبر", lastName: "بین", position: "دفتر", permissions: ["NEWS_VIEW"] });
  put("user", { id: 13, phone: "09125550013", passwordHash: hash("Staff-Pass-13"), role: "STAFF", firstName: "خبر", lastName: "ویراستار", position: "دفتر", permissions: ["NEWS_EDIT"] });
  put("newsCategory", { id: 1, name: "اطلاعیه", slug: "announcements" });
  put("galleryCategory", { id: 1, name: "مراسم", slug: "ceremonies" });
  put("eventCategory", { id: 1, name: "جشن", slug: "celebrations" });

  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  const publicTexts: string[] = [];
  async function call(method: string, path: string, body?: unknown, cookie?: string) {
    const res = await fetch(base + path, { method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await res.text();
    if (method === "GET" && /^\/(news|events|teachers|staff)(\/|\?|$)/.test(path) && !path.includes("admin")) publicTexts.push(text);
    let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json, text, cookie: res.headers.getSetCookie?.()[0]?.split(";")[0] as string | undefined };
  }
  const login = async (identifier: string, password: string) => (await call("POST", "/auth/login", { identifier, password })).cookie!;
  const admin = await login("09120000001", "Admin@12345");
  const noPerm = await login("09125550005", "Staff-Pass-5");
  const newsOnly = await login("09125550006", "Staff-Pass-6");
  const eventsOnly = await login("09125550007", "Staff-Pass-7");
  const student = await login("1405-6-001", "Student@12345");
  const parent = await login("09121234567", "Parent@12345");
  const teacher = await login("09120000002", "Teacher@12345");
  const newsView = await login("09125550012", "Staff-Pass-12");
  const newsEdit = await login("09125550013", "Staff-Pass-13");

  const titles = (r: { json: any }) => (r.json?.data ?? []).map((n: Row) => n.title);
  let r: any;

  section("1. News: create (draft) -> hidden -> publish -> visible everywhere");
  const newsBody = { title: "جشن پایان ترم", summary: "خلاصهٔ خبر جشن پایان ترم مدرسه", content: "متن کامل خبر جشن پایان ترم که بیش از بیست حرف دارد.", author: "دفتر مدرسه", categoryId: 1, imageUrl: "/uploads/aaa.jpg", slug: "end-of-term-party" };
  r = await call("POST", "/news", newsBody, admin);
  check("1. admin creates a news item (201, default status DRAFT)", r.status === 201 && r.json?.data?.status === "DRAFT", `status ${r.status} ${r.text.slice(0, 120)}`);
  const newsId = r.json?.data?.id;
  r = await call("GET", "/news");
  check("2. the DRAFT is NOT in the public list (/news)", !titles(r).includes("جشن پایان ترم"));
  r = await call("GET", "/news?limit=3");
  check("... nor on the home page list (/news?limit=3)", !titles(r).includes("جشن پایان ترم"));
  check("... and its page gives 404", (await call("GET", "/news/end-of-term-party")).status === 404);
  r = await call("GET", "/panel/admin/stats", undefined, admin);
  check("dashboard counts it as a draft (from the database)", r.json?.data?.draftNews === 1 && r.json?.data?.publishedNews === 0, JSON.stringify(r.json?.data));
  r = await call("GET", "/news/admin/all?status=DRAFT", undefined, admin);
  check("admin list can filter DRAFT", r.status === 200 && r.json?.data?.length === 1);
  r = await call("GET", `/news/admin/${newsId}`, undefined, admin);
  check("admin can load one item for editing (with the full text)", r.status === 200 && r.json?.data?.content?.length > 20);

  r = await call("PATCH", `/news/${newsId}`, { status: "PUBLISHED" }, admin);
  check("3. admin publishes it (PATCH status PUBLISHED); the publish date is stamped", r.status === 200 && r.json?.data?.status === "PUBLISHED" && Boolean(r.json?.data?.publishedAt), `status ${r.status}`);
  r = await call("GET", "/news");
  check("4. it is in /news", titles(r).includes("جشن پایان ترم"));
  r = await call("GET", "/news?limit=3");
  check("5. it is on the home page (same API, ?limit=3)", titles(r).includes("جشن پایان ترم"));
  r = await call("GET", "/news/end-of-term-party");
  check("its page works and shows image + category", r.status === 200 && r.json?.data?.imageUrl === "/uploads/aaa.jpg" && r.json?.data?.category?.name === "اطلاعیه");
  r = await call("GET", "/news?limit=10", undefined, student);
  check("6. the STUDENT panel reads the same API and sees it", r.status === 200 && titles(r).includes("جشن پایان ترم"));
  r = await call("GET", "/news?limit=10", undefined, parent);
  check("7. the PARENT panel reads the same API and sees it", r.status === 200 && titles(r).includes("جشن پایان ترم"));
  r = await call("GET", "/panel/admin/stats", undefined, admin);
  check("dashboard: 1 published, 0 drafts", r.json?.data?.publishedNews === 1 && r.json?.data?.draftNews === 0);

  r = await call("PATCH", `/news/${newsId}`, { title: "جشن پایان ترم (ویرایش‌شده)" }, admin);
  check("editing a published news item (200)", r.status === 200);
  r = await call("GET", "/news/end-of-term-party");
  check("... the change is visible on the public site at once", r.json?.data?.title === "جشن پایان ترم (ویرایش‌شده)");
  r = await call("PUT", `/news/${newsId}`, { author: "مدیر" }, admin);
  check("PUT works too", r.status === 200 && r.json?.data?.author === "مدیر");
  r = await call("PATCH", `/news/${newsId}`, { status: "DRAFT" }, admin);
  r = await call("GET", "/news");
  check("back to DRAFT: it disappears from the public site", !titles(r).some((t: string) => t.startsWith("جشن")));
  await call("PATCH", `/news/${newsId}`, { status: "PUBLISHED" }, admin);
  check("... and publishing again brings it back", titles(await call("GET", "/news")).some((t: string) => t.startsWith("جشن")));

  r = await call("POST", "/news", { ...newsBody, title: "خبر دیگر" }, admin);
  check("the same slug twice -> 409", r.status === 409, `status ${r.status}`);
  r = await call("POST", "/news", { title: "x" }, admin);
  check("invalid data -> 400 with field errors", r.status === 400 && r.json?.errors?.length > 2);
  r = await call("POST", "/news", { ...newsBody, slug: "bad-image", imageUrl: "javascript:alert(1)" }, admin);
  check("an unsafe image address -> 400", r.status === 400);
  r = await call("POST", "/news", { ...newsBody, slug: "future-news", title: "خبر آینده", status: "PUBLISHED", publishedAt: "2099-01-01" }, admin);
  check("a news item with a FUTURE publish date is not public yet", r.status === 201 && !titles(await call("GET", "/news")).includes("خبر آینده"));
  check("unknown news id -> 404", (await call("PATCH", "/news/9999", { title: "abc" }, admin)).status === 404);
  const futureId = r.json?.data?.id;
  r = await call("DELETE", `/news/${futureId}`, undefined, admin);
  check("admin deletes a news item (200)", r.status === 200);
  check("... deleted again -> 404", (await call("DELETE", `/news/${futureId}`, undefined, admin)).status === 404);

  section("2. Events: create -> visible on the home page, /events and both panels");
  const evBody = { title: "اردوی علمی", description: "اردوی یک‌روزهٔ علمی به موزهٔ علوم برای دانش‌آموزان", eventDate: "2099-05-20", startTime: "09:30", location: "موزهٔ علوم", categoryId: 1, imageUrl: "/uploads/ev.jpg" };
  r = await call("POST", "/events", evBody, admin);
  check("8. admin creates an event (201)", r.status === 201 && r.json?.data?.title === "اردوی علمی", `status ${r.status} ${r.text.slice(0, 100)}`);
  const evId = r.json?.data?.id;
  r = await call("GET", "/events?upcoming=true&limit=3");
  check("9. it is on the home page (upcoming, ?limit=3)", titles(r).includes("اردوی علمی"));
  r = await call("GET", "/events");
  check("... and in /events (all)", titles(r).includes("اردوی علمی"));
  check("... student panel sees it", titles(await call("GET", "/events?upcoming=true", undefined, student)).includes("اردوی علمی"));
  check("... parent panel sees it", titles(await call("GET", "/events?upcoming=true", undefined, parent)).includes("اردوی علمی"));
  r = await call("PATCH", `/events/${evId}`, { eventDate: "2099-06-01", startTime: "10:15", location: "سالن اجتماعات", title: "اردوی علمی (جدید)" }, admin);
  check("admin changes date, time, place, title", r.status === 200 && r.json?.data?.startTime === "10:15" && r.json?.data?.location === "سالن اجتماعات");
  r = await call("GET", `/events/${evId}`);
  check("... visible on the public site", r.json?.data?.title === "اردوی علمی (جدید)" && r.json?.data?.startTime === "10:15" && String(r.json?.data?.eventDate).startsWith("2099-06-01"));
  r = await call("POST", "/events", { ...evBody, title: "رویداد گذشته", eventDate: "2001-01-01" }, admin);
  check("a past event is not 'upcoming' but is in the full list", !titles(await call("GET", "/events?upcoming=true")).includes("رویداد گذشته") && titles(await call("GET", "/events")).includes("رویداد گذشته"));
  const pastId = r.json?.data?.id;
  check("a bad time -> 400", (await call("POST", "/events", { ...evBody, startTime: "25:99" }, admin)).status === 400);
  check("a missing field -> 400", (await call("POST", "/events", { title: "فقط عنوان" }, admin)).status === 400);
  check("unknown event -> 404", (await call("PATCH", "/events/9999", { title: "abcd" }, admin)).status === 404);
  check("admin deletes an event", (await call("DELETE", `/events/${pastId}`, undefined, admin)).status === 200 && !titles(await call("GET", "/events")).includes("رویداد گذشته"));
  r = await call("GET", "/panel/admin/stats", undefined, admin);
  check("dashboard: 1 upcoming event (from the database)", r.json?.data?.upcomingEvents === 1, JSON.stringify(r.json?.data));

  section("3. Teachers on the public staff page");
  r = await call("GET", "/staff");
  check("/staff lists only VISIBLE teachers (teacher 2 is hidden)", r.status === 200 && r.json.data.length === 1 && r.json.data[0].lastName === "احمدی");
  r = await call("PATCH", "/teachers/1", { position: "معاون آموزشی", subject: "علوم", degree: "دکتری", experienceYears: 12, bio: "بیوگرافی جدید", imageUrl: "/uploads/t1.jpg" }, admin);
  check("10. admin edits the teacher (position, subject, degree, experience, bio, photo)", r.status === 200 && r.json?.data?.position === "معاون آموزشی" && r.json?.data?.hasAccount === true, `status ${r.status} ${r.text.slice(0, 100)}`);
  r = await call("GET", "/staff");
  const t1 = r.json.data.find((t: Row) => t.id === 1);
  check("11. the change is on /staff", t1?.position === "معاون آموزشی" && t1?.subject === "علوم" && t1?.degree === "دکتری" && t1?.experienceYears === 12 && t1?.bio === "بیوگرافی جدید" && t1?.imageUrl === "/uploads/t1.jpg");
  check("... and on /teachers", (await call("GET", "/teachers")).json.data.find((t: Row) => t.id === 1)?.position === "معاون آموزشی");
  check("the login of that teacher follows (name/position kept equal)", tables.user.find((u) => u.id === 2)!.position === "معاون آموزشی");
  r = await call("PATCH", "/teachers/2", { isActive: true, imageUrl: "/uploads/t2.jpg" }, admin);
  check("admin makes the hidden teacher visible", r.status === 200 && (await call("GET", "/staff")).json.data.some((t: Row) => t.id === 2));
  r = await call("PATCH", "/teachers/2", { isActive: false }, admin);
  check("... and hides him again: gone from /staff", !(await call("GET", "/staff")).json.data.some((t: Row) => t.id === 2));
  r = await call("GET", "/teachers/admin/all", undefined, admin);
  check("the admin list shows hidden ones too, and whether there is a login (no user id)", r.status === 200 && r.json.data.length === 2 && r.json.data.every((t: Row) => typeof t.hasAccount === "boolean" && !("userId" in t)));
  r = await call("POST", "/teachers", { firstName: "سارا", lastName: "محمدی", position: "معلم سوم", subject: "هنر", degree: "کارشناسی", experienceYears: 2 }, admin);
  check("admin adds a teacher profile (visible by default)", r.status === 201 && (await call("GET", "/staff")).json.data.some((t: Row) => t.lastName === "محمدی"));
  const newTeacherId = r.json?.data?.id;
  check("a teacher WITH a login cannot be deleted (409)", (await call("DELETE", "/teachers/1", undefined, admin)).status === 409);
  check("a teacher without a login can (200)", (await call("DELETE", `/teachers/${newTeacherId}`, undefined, admin)).status === 200 && !(await call("GET", "/staff")).json.data.some((t: Row) => t.id === newTeacherId));
  check("invalid teacher data -> 400", (await call("PATCH", "/teachers/1", { experienceYears: -4 }, admin)).status === 400);
  check("unknown teacher -> 404", (await call("PATCH", "/teachers/9999", { position: "abc" }, admin)).status === 404);

  // teacher created through the staff form: hidden until the profile is completed
  r = await call("POST", "/panel/admin/staff", { firstName: "نگار", lastName: "صالحی", phone: "09126660001", position: "معلم پنجم", role: "TEACHER" }, admin);
  const createdTeacherId = r.json?.data?.user?.teacherId;
  check("a teacher created in the staff form is NOT public yet", r.status === 201 && !(await call("GET", "/staff")).json.data.some((t: Row) => t.id === createdTeacherId));
  r = await call("PATCH", `/teachers/${createdTeacherId}`, { subject: "علوم", degree: "کارشناسی ارشد", experienceYears: 4, isActive: true }, admin);
  check("after the admin completes the profile and shows it, he is on /staff", r.status === 200 && (await call("GET", "/staff")).json.data.some((t: Row) => t.id === createdTeacherId && t.subject === "علوم"));

  section("4. Permissions: the server refuses, whatever the buttons say");
  const writes: [string, string, unknown][] = [
    ["POST", "/news", { ...newsBody, slug: "x-1" }], ["PATCH", `/news/${newsId}`, { title: "هک شد!" }], ["DELETE", `/news/${newsId}`, undefined],
    ["POST", "/events", evBody], ["PATCH", `/events/${evId}`, { title: "هک شد!" }], ["DELETE", `/events/${evId}`, undefined],
    ["PATCH", "/teachers/1", { position: "هک شد" }], ["POST", "/teachers", { firstName: "ااا", lastName: "ببب", position: "پپپ", subject: "تتت", degree: "ثثث" }], ["DELETE", "/teachers/2", undefined],
  ];
  for (const [who, cookie] of [["staff without permissions", noPerm], ["student", student], ["parent", parent], ["teacher", teacher]] as const) {
    const codes = [];
    for (const [m, p, b] of writes) codes.push((await call(m, p, b, cookie)).status);
    check(`12. ${who}: all ${writes.length} write requests -> 403`, codes.every((c) => c === 403), codes.join(","));
  }
  const noLogin: number[] = [];
  for (const [m, p, b] of writes) noLogin.push((await call(m, p, b)).status);
  check("12. without a login: all write requests -> 401", noLogin.every((c) => c === 401), noLogin.join(","));
  check("admin lists need the permission too (news/admin/all, teachers/admin/all)", (await call("GET", "/news/admin/all", undefined, noPerm)).status === 403 && (await call("GET", "/teachers/admin/all", undefined, noPerm)).status === 403 && (await call("GET", "/news/admin/all", undefined, eventsOnly)).status === 403);
  check("uploads need a content permission: no login 401, no permission 403", (await call("POST", "/uploads")).status === 401 && (await call("POST", "/uploads", undefined, noPerm)).status === 403 && (await call("POST", "/uploads", undefined, student)).status === 403);
  check("... and the real data was NOT changed by any of those attempts", tables.news.find((n) => n.id === newsId)!.title !== "هک شد!" && tables.event.find((e) => e.id === evId)!.title !== "هک شد!" && tables.teacher.find((t) => t.id === 1)!.position !== "هک شد");

  r = await call("POST", "/news", { ...newsBody, slug: "by-staff", title: "خبر کادر" }, newsOnly);
  check("staff with MANAGE_NEWS can create news (201)", r.status === 201);
  check("... but NOT events (403) and NOT teachers (403)", (await call("POST", "/events", evBody, newsOnly)).status === 403 && (await call("PATCH", "/teachers/1", { position: "xx" }, newsOnly)).status === 403);
  r = await call("GET", "/panel/admin/stats", undefined, newsOnly);
  check("... his dashboard shows news numbers, and null for what he may not see", typeof r.json?.data?.publishedNews === "number" && r.json?.data?.upcomingEvents === null && r.json?.data?.teachers === null && r.json?.data?.students === null);
  r = await call("POST", "/events", { ...evBody, title: "رویداد کادر" }, eventsOnly);
  check("staff with MANAGE_EVENTS can create events (201) but not news (403)", r.status === 201 && (await call("POST", "/news", { ...newsBody, slug: "x-2" }, eventsOnly)).status === 403);
  r = await call("PATCH", "/panel/admin/staff/5/permissions", { permissions: ["NEWS_CREATE", "STAFF_EDIT"] }, admin);
  check("admin gives NEWS_CREATE + STAFF_EDIT to the powerless staff member (VIEW of both comes with them)", r.status === 200 && ["NEWS_CREATE", "NEWS_VIEW", "STAFF_EDIT", "STAFF_VIEW"].every((x) => r.json?.data?.permissions?.includes(x)) && r.json.data.permissions.length === 4, JSON.stringify(r.json?.data?.permissions));
  check("... effective at once (same login): create news yes, edit teacher profile yes, events no, edit news NO (only NEWS_CREATE)", (await call("POST", "/news", { ...newsBody, slug: "by-staff-2", title: "خبر دوم کادر" }, noPerm)).status === 201 && (await call("PATCH", "/teachers/1", { experienceYears: 13 }, noPerm)).status === 200 && (await call("POST", "/events", evBody, noPerm)).status === 403 && (await call("PATCH", `/news/${newsId}`, { title: "نه" }, noPerm)).status === 403);
  check("an unknown permission name is refused (400)", (await call("PATCH", "/panel/admin/staff/5/permissions", { permissions: ["MANAGE_EVERYTHING"] }, admin)).status === 400);
  check("an OLD coarse name is no longer accepted when SAVING (400); only the new names are", (await call("PATCH", "/panel/admin/staff/5/permissions", { permissions: ["MANAGE_NEWS"] }, admin)).status === 400);
  check("a staff member cannot give himself EVENTS_CREATE (403)", (await call("PATCH", "/panel/admin/staff/5/permissions", { permissions: ["EVENTS_CREATE"] }, noPerm)).status === 403);
  r = await call("PATCH", "/panel/admin/staff/5/permissions", { permissions: [] }, admin);
  check("admin takes everything away: saved as an empty list", r.status === 200 && r.json?.data?.permissions?.length === 0 && JSON.stringify(tables.user.find((u) => u.id === 5)!.permissions) === "[]");
  check("... and the SAME login is refused at once (news 403, teacher 403)", (await call("POST", "/news", { ...newsBody, slug: "by-staff-3" }, noPerm)).status === 403 && (await call("PATCH", "/teachers/1", { experienceYears: 14 }, noPerm)).status === 403);

  section("4a. Fine-grained permissions: VIEW is not EDIT, EDIT is not DELETE");
  r = await call("GET", "/panel/admin/permissions", undefined, admin);
  const groups = r.json?.data ?? [];
  const keys: string[] = groups.flatMap((g: Row) => g.items.map((i: Row) => i.key));
  check("the admin gets the catalogue (groups with Persian labels), no duplicates", r.status === 200 && groups.length >= 10 && new Set(keys).size === keys.length && groups.every((g: Row) => g.label && g.items.every((i: Row) => i.label)));
    check("... and the old coarse names are not in it", !keys.some((k) => k.startsWith("MANAGE_")));
  check("the catalogue holds only names + labels: a staff member may read it (200); student 403; no login 401", (await call("GET", "/panel/admin/permissions", undefined, newsOnly)).status === 200 && (await call("GET", "/panel/admin/permissions", undefined, student)).status === 403 && (await call("GET", "/panel/admin/permissions")).status === 401);
  check("NEWS_VIEW only: can read the list (200) but cannot create, edit or delete (403)", (await call("GET", "/news/admin/all", undefined, newsView)).status === 200 && (await call("POST", "/news", { ...newsBody, slug: "v-1" }, newsView)).status === 403 && (await call("PATCH", `/news/${newsId}`, { title: "هک" }, newsView)).status === 403 && (await call("DELETE", `/news/${newsId}`, undefined, newsView)).status === 403);
  check("NEWS_EDIT only: can edit (200) and, because EDIT brings VIEW, read the list; cannot create or delete", (await call("PATCH", `/news/${newsId}`, { author: "ویراستار" }, newsEdit)).status === 200 && (await call("GET", "/news/admin/all", undefined, newsEdit)).status === 200 && (await call("POST", "/news", { ...newsBody, slug: "v-2" }, newsEdit)).status === 403 && (await call("DELETE", `/news/${newsId}`, undefined, newsEdit)).status === 403);
  check("... and nothing was created or deleted by those refused calls", !tables.news.some((n) => n.slug === "v-1" || n.slug === "v-2") && tables.news.some((n) => n.id === newsId));
  r = await call("POST", "/auth/login", { identifier: "09125550013", password: "Staff-Pass-13" });
  check("login shows the NEW names (EDIT + implied VIEW), in catalogue order", r.json?.data?.user?.permissions?.join() === "NEWS_VIEW,NEWS_EDIT", r.json?.data?.user?.permissions?.join());
  r = await call("POST", "/auth/login", { identifier: "09125550006", password: "Staff-Pass-6" });
  check("old stored name MANAGE_NEWS still works: it turns into the four NEWS_* permissions (nobody loses power)", r.json?.data?.user?.permissions?.join() === "NEWS_VIEW,NEWS_CREATE,NEWS_EDIT,NEWS_DELETE", r.json?.data?.user?.permissions?.join());

  section("5. Public APIs never carry account data");
  for (const path of ["/news?limit=50", "/events", "/teachers", "/staff", "/news/end-of-term-party"]) await call("GET", path);
  const all = publicTexts.join("\n");
  const forbidden = ["passwordHash", "password", "permissions", "mustChangePassword", "userId", "isActive", "$2a$", "$2b$", "09120000001", "09125550006", "phone"];
  const leaked = forbidden.filter((w) => all.includes(w));
  check("13. no passwordHash / permissions / mustChangePassword / phone / user id in any public answer", leaked.length === 0, leaked.join(", "));
  check(`(${publicTexts.length} public answers were checked)`, publicTexts.length > 20);
  const teacherKeys = new Set((await call("GET", "/staff")).json.data.flatMap((t: Row) => Object.keys(t)));
  check("/staff rows have only the website fields", [...teacherKeys].every((k) => ["id", "firstName", "lastName", "position", "subject", "degree", "experienceYears", "bio", "imageUrl"].includes(k as string)), [...teacherKeys].join(","));

  console.log(`\n${failed === 0 ? "ALL GOOD" : "SOME CHECKS FAILED"}:  ${passed} passed, ${failed} failed.`);
  server.close();
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => { console.error("Test crashed:", e); process.exit(1); });
