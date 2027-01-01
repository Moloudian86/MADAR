/**
 * Offline test of Task 19A: the homepage hero picture + the five homepage statistics (public and admin APIs)
 * and the HOMEPAGE_* permissions that protect them (plus: the older permissions still work).
 * NO database and NO running server needed: MySQL is replaced by a small in-memory fake (unique indexes give
 * P2002 errors, a failed transaction is undone). The real Express app, the real middleware and the real services run.
 *
 * Run:  npm run homepage:test
 *
 * What it can NOT prove: real MySQL behaviour. For that run `npm run api:test` against the real server.
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import fs from "fs";
import path from "path";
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
const tables: Record<string, Row[]> = { user: [], teacher: [], parent: [], student: [], enrollment: [], contactMessage: [], schoolClass: [], news: [], event: [], parentStudent: [], newsCategory: [], eventCategory: [], galleryCategory: [], galleryImage: [], facility: [], schoolInfo: [], schoolStatistic: [] };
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
  // the same defaults MySQL applies (schema.prisma): active, no prefix / suffix / icon
  schoolStatistic: () => ({ isActive: true, prefix: null, suffix: null, icon: null, sortOrder: 0 }),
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
  const { env } = require("../config/env");

  const hash = (p: string) => bcrypt.hashSync(p, 4);
  const put = (table: string, row: Row) => { nextId[table] = Math.max(nextId[table] ?? 0, row.id); tables[table].push({ ...(DEFAULTS[table]?.() ?? {}), ...row }); };

  put("user", { id: 1, phone: "09120000001", passwordHash: hash("Admin@12345"), role: "ADMIN", firstName: "مدیر", lastName: "سیستم" });
  put("user", { id: 2, phone: "09120000002", passwordHash: hash("Teacher@12345"), role: "TEACHER", firstName: "محمد", lastName: "احمدی" });
  put("user", { id: 3, phone: "09121234567", passwordHash: hash("Parent@12345"), role: "PARENT", firstName: "حسن", lastName: "رضایی" });
  put("parent", { id: 1, userId: 3, firstName: "حسن", lastName: "رضایی", phone: "09121234567" });
  put("user", { id: 4, phone: null, passwordHash: hash("Student@12345"), role: "STUDENT", firstName: "علی", lastName: "رضایی" });
  put("student", { id: 1, userId: 4, firstName: "علی", lastName: "رضایی", studentCode: "1405-6-001", nationalCode: "0013542419", gradeLevel: 6, isActive: true, entryYear: 1405, entryGrade: 6, entrySequence: 1 });
  const staff = (id: number, permissions: unknown) => put("user", { id, phone: `0912555${String(id).padStart(4, "0")}`, passwordHash: hash(`Staff-Pass-${id}`), role: "STAFF", firstName: "کادر", lastName: String(id), position: "دفتر", permissions });
  staff(10, []);                                  // nothing
  staff(11, ["HOMEPAGE_VIEW"]);                   // view only
  staff(12, ["HOMEPAGE_IMAGE_EDIT"]);             // picture only (VIEW comes with it)
  staff(13, ["HOMEPAGE_STATS_EDIT"]);             // statistics only
  staff(14, ["HOMEPAGE_EDIT"]);                   // everything
  staff(15, ["MANAGE_NEWS"]);                     // OLD coarse name stored before Task 18 -> must keep working, no homepage power
  staff(16, ["NEWS_CREATE", "NEWS_EDIT"]);        // a Task 18 staff member
  put("newsCategory", { id: 1, name: "اطلاعیه", slug: "announcements" });
  put("schoolInfo", { id: 1, name: "مدرسه الف", slogan: "x", heroImageUrl: null, aboutImageUrl: null, updatedAt: new Date() });
  // the five original statistics, exactly as the seed has them (rows made BEFORE the migration: prefix empty, active)
  [["دانش‌آموز", 420, "+"], ["معلم و مربی", 28, ""], ["سال تجربه", 18, "+"], ["افتخار و رتبهٔ برتر", 64, ""], ["برنامهٔ آموزشی و فوق‌برنامه", 12, ""]].forEach(([label, value, suffix], i) =>
    put("schoolStatistic", { id: i + 1, label, value, suffix, prefix: null, icon: null, sortOrder: i + 1, isActive: true }));

  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  async function call(method: string, path: string, body?: unknown, cookie?: string) {
    const res = await fetch(base + path, { method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json, text, cookie: res.headers.getSetCookie?.()[0]?.split(";")[0] as string | undefined };
  }
  const login = async (identifier: string, password: string) => (await call("POST", "/auth/login", { identifier, password })).cookie!;
  const staffLogin = (id: number) => login(`0912555${String(id).padStart(4, "0")}`, `Staff-Pass-${id}`);
  const admin = await login("09120000001", "Admin@12345");
  const student = await login("1405-6-001", "Student@12345");
  const parent = await login("09121234567", "Parent@12345");
  const teacher = await login("09120000002", "Teacher@12345");
  const none = await staffLogin(10), viewOnly = await staffLogin(11), imageOnly = await staffLogin(12), statsOnly = await staffLogin(13), full = await staffLogin(14), legacy = await staffLogin(15), news = await staffLogin(16);
  const H = "/panel/admin/homepage";
  const statuses = async (cookie: string | undefined) => ({
    view: (await call("GET", H, undefined, cookie)).status,
    putImage: (await call("PUT", H + "/image", { imageUrl: "https://example.com/a.jpg" }, cookie)).status,
    delImage: (await call("DELETE", H + "/image", undefined, cookie)).status,
    postStat: (await call("POST", H + "/stats", { label: "x", value: 1 }, cookie)).status,
    patchStat: (await call("PATCH", H + "/stats/1", { value: 421 }, cookie)).status,
    order: (await call("PUT", H + "/stats/order", { ids: tables.schoolStatistic.map((r) => r.id) }, cookie)).status, // ALL current ids = a valid reorder
    delStat: (await call("DELETE", H + "/stats/999", undefined, cookie)).status,
  });
  const only = (s: Record<string, number>, ok: string[], okCode: number[]) => Object.entries(s).every(([k, v]) => (ok.includes(k) ? okCode.includes(v) : v === 403));

  section("1. Public: the homepage reads the numbers from the database");
  let r = await call("GET", "/homepage");
  check("GET /homepage works without a login (200)", r.status === 200);
  check("default picture: heroImageUrl is null", r.json.data.heroImageUrl === null);
  check("five statistics, in order", r.json.data.stats.map((s: Row) => s.value).join() === "420,28,18,64,12");
  check("values + suffixes kept (420+, 18+)", r.json.data.stats[0].suffix === "+" && r.json.data.stats[2].suffix === "+" && r.json.data.stats[1].suffix === "");
  check("public rows hold only display fields (no isActive / internal data)", r.json.data.stats.every((s: Row) => Object.keys(s).sort().join() === "icon,id,label,prefix,sortOrder,suffix,value"));
  check("only {heroImageUrl, stats} are public", Object.keys(r.json.data).sort().join() === "heroImageUrl,stats");
  r = await call("GET", "/statistics");
  check("the older GET /statistics still works (5 rows)", r.status === 200 && r.json.data.length === 5);

  section("2. Nobody without a permission can touch the admin APIs");
  check("no login -> 401 on every route", Object.values(await statuses(undefined)).every((s) => s === 401));
  for (const [name, cookie] of [["student", student], ["parent", parent], ["teacher", teacher]] as const) check(`${name} -> 403 on every route`, Object.values(await statuses(cookie)).every((s) => s === 403));
  check("STAFF with an empty permission list -> 403 on every route (also can't even view)", Object.values(await statuses(none)).every((s) => s === 403));
  check("STAFF with only NEWS_* permissions (Task 18) -> 403 on every route", Object.values(await statuses(news)).every((s) => s === 403));
  check("STAFF with the OLD name MANAGE_NEWS -> no homepage power", Object.values(await statuses(legacy)).every((s) => s === 403));
  check("nothing changed in the database by all those refused calls", tables.schoolStatistic.length === 5 && tables.schoolStatistic[0].value === 420 && tables.schoolInfo[0].heroImageUrl === null);

  section("3. HOMEPAGE_VIEW: may look, may not change anything");
  const sv = await statuses(viewOnly);
  check("view 200, every change 403", only(sv, ["view"], [200]), JSON.stringify(sv));
  r = await call("GET", H, undefined, viewOnly);
  check("admin answer: picture, ALL statistics, can.editImage=false, can.editStats=false", r.json.data.stats.length === 5 && r.json.data.can.editImage === false && r.json.data.can.editStats === false && r.json.data.usesDefaultImage === true);

  section("4. HOMEPAGE_IMAGE_EDIT: picture only (statistics stay closed)");
  const si = await statuses(imageOnly);
  check("view + put + delete image allowed; statistics routes 403", si.view === 200 && si.putImage === 200 && si.delImage === 200 && only(si, ["view", "putImage", "delImage"], [200]), JSON.stringify(si));
  r = await call("PUT", H + "/image", { imageUrl: "/uploads/hero-new.jpg" }, imageOnly);
  check("PUT /image saves the address", r.status === 200 && r.json.data.heroImageUrl === "/uploads/hero-new.jpg");
  check("the PUBLIC homepage shows the new picture", (await call("GET", "/homepage")).json.data.heroImageUrl === "/uploads/hero-new.jpg");
  check("GET /school-info shows it too (same field)", (await call("GET", "/school-info")).json.data.heroImageUrl === "/uploads/hero-new.jpg");
  r = await call("GET", H, undefined, imageOnly);
  check("can.editImage=true, can.editStats=false", r.json.data.can.editImage === true && r.json.data.can.editStats === false && r.json.data.usesDefaultImage === false);
  r = await call("DELETE", H + "/image", undefined, imageOnly);
  check("DELETE /image returns to the default picture (null)", r.status === 200 && r.json.data.heroImageUrl === null && tables.schoolInfo[0].heroImageUrl === null);
  check("the public homepage is back to the default", (await call("GET", "/homepage")).json.data.heroImageUrl === null);

  section("5. Image validation");
  for (const bad of ["javascript:alert(1)", "ftp://x.com/a.jpg", "data:image/png;base64,AAAA", "/etc/passwd", "../uploads/a.jpg", "", "a".repeat(600)])
    check(`refused: ${bad.slice(0, 30) || "(empty)"}`, (await call("PUT", H + "/image", { imageUrl: bad }, full)).status === 400);
  check("missing field refused", (await call("PUT", H + "/image", {}, full)).status === 400);
  check("extra field refused", (await call("PUT", H + "/image", { imageUrl: "https://example.com/a.jpg", heroImageUrl: "x" }, full)).status === 400);
  check("https link and /uploads file accepted", (await call("PUT", H + "/image", { imageUrl: "https://images.example.com/hero.webp" }, full)).status === 200 && (await call("PUT", H + "/image", { imageUrl: "/uploads/abc-123.png" }, full)).status === 200);
  await call("DELETE", H + "/image", undefined, full);

  section("6. Upload (the existing /uploads) follows the same permissions");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  const up = async (cookie: string | undefined, type = "image/png", size = 0) => {
    const form = new FormData();
    form.append("image", new Blob([size ? Buffer.alloc(size) : png], { type }), "hero.png");
    const res = await fetch(base + "/uploads", { method: "POST", headers: cookie ? { Cookie: cookie } : {}, body: form });
    let json: any = null; try { json = await res.json(); } catch { /* */ }
    return { status: res.status, json };
  };
  const made: string[] = [];
  for (const [name, cookie] of [["IMAGE_EDIT", imageOnly], ["HOMEPAGE_EDIT", full], ["ADMIN", admin]] as const) {
    const u = await up(cookie);
    if (u.json?.data?.url) made.push(u.json.data.url);
    check(`${name} may upload a picture (201)`, u.status === 201 && /^\/uploads\/[\w-]+\.png$/.test(u.json?.data?.url ?? ""));
  }
  check("no login -> 401", (await up(undefined)).status === 401);
  check("STATS_EDIT only -> 403 (cannot upload files)", (await up(statsOnly)).status === 403);
  check("HOMEPAGE_VIEW only -> 403", (await up(viewOnly)).status === 403);
  check("no permission -> 403", (await up(none)).status === 403);
  check("wrong file type refused (400)", (await up(full, "application/pdf")).status === 400);
  check("a file over 5 MB refused", [400, 413].includes((await up(full, "image/png", 5 * 1024 * 1024 + 10)).status));
  for (const url of made) fs.rmSync(path.join(env.uploadsDir, path.basename(url)), { force: true }); // remove the test files only

  section("7. HOMEPAGE_STATS_EDIT: statistics only (picture stays closed)");
  const ss = await statuses(statsOnly);
  check("view + statistics routes allowed (delete of a missing id is 404); picture routes 403", ss.view === 200 && ss.postStat === 201 && ss.patchStat === 200 && ss.order === 200 && ss.delStat === 404 && ss.putImage === 403 && ss.delImage === 403, JSON.stringify(ss));
  r = await call("GET", H, undefined, statsOnly);
  check("can.editImage=false, can.editStats=true", r.json.data.can.editImage === false && r.json.data.can.editStats === true);
  check("the PATCH in step 7 really changed the value (421)", tables.schoolStatistic.find((s) => s.id === 1)!.value === 421);
  const created = tables.schoolStatistic.find((s) => s.label === "x");
  check("the new statistic got the next order number", created?.sortOrder === 6 && created?.isActive === true);
  await call("DELETE", `${H}/stats/${created!.id}`, undefined, statsOnly);
  await call("PATCH", H + "/stats/1", { value: 420 }, statsOnly);

  section("8. Managing statistics (admin)");
  r = await call("PATCH", H + "/stats/1", { label: "دانش‌آموزان", value: 450, prefix: "~", suffix: "+", sortOrder: 1 }, admin);
  check("edit title, value, prefix, suffix", r.status === 200 && r.json.data.label === "دانش‌آموزان" && r.json.data.value === 450 && r.json.data.prefix === "~" && r.json.data.suffix === "+");
  check("the public homepage shows the edit", (await call("GET", "/homepage")).json.data.stats[0].value === 450 && (await call("GET", "/homepage")).json.data.stats[0].prefix === "~");
  r = await call("PATCH", H + "/stats/1", { prefix: "", suffix: "" }, admin);
  check("empty prefix / suffix become null", r.json.data.prefix === null && r.json.data.suffix === null);
  r = await call("PATCH", H + "/stats/2", { isActive: false }, admin);
  check("switch a statistic off", r.status === 200 && r.json.data.isActive === false);
  let pub = (await call("GET", "/homepage")).json.data.stats;
  check("an inactive statistic disappears from the public homepage, and from /statistics", pub.length === 4 && !pub.some((s: Row) => s.id === 2) && (await call("GET", "/statistics")).json.data.length === 4);
  r = await call("GET", H, undefined, admin);
  check("the admin list still shows it (5 rows, isActive false)", r.json.data.stats.length === 5 && r.json.data.stats.find((s: Row) => s.id === 2).isActive === false);
  await call("PATCH", H + "/stats/2", { isActive: true }, admin);
  r = await call("POST", H + "/stats", { label: "کلاس", value: 14, suffix: "+", icon: "book-open" }, admin);
  check("add a statistic (201)", r.status === 201 && r.json.data.sortOrder === 6 && r.json.data.isActive === true && r.json.data.suffix === "+");
  const newId = r.json.data.id;
  r = await call("PUT", H + "/stats/order", { ids: [newId, 1, 2, 3, 4, 5] }, admin);
  check("reorder", r.status === 200 && r.json.data.map((s: Row) => s.id).join() === `${newId},1,2,3,4,5`);
  check("the public homepage follows the new order", (await call("GET", "/homepage")).json.data.stats[0].id === newId);
  check("reorder with a missing / duplicate / unknown id refused", (await call("PUT", H + "/stats/order", { ids: [1, 2, 3] }, admin)).status === 400 && (await call("PUT", H + "/stats/order", { ids: [1, 1, 2, 3, 4, newId] }, admin)).status === 400 && (await call("PUT", H + "/stats/order", { ids: [1, 2, 3, 4, 5, 999] }, admin)).status === 400);
  check("a refused reorder changed nothing", tables.schoolStatistic.find((s) => s.id === newId)!.sortOrder === 1);
  r = await call("DELETE", `${H}/stats/${newId}`, undefined, admin);
  check("delete a statistic", r.status === 200 && tables.schoolStatistic.length === 5);
  check("delete an unknown id -> 404, patch unknown -> 404", (await call("DELETE", H + "/stats/999", undefined, admin)).status === 404 && (await call("PATCH", H + "/stats/999", { value: 1 }, admin)).status === 404);
  for (const [name, body] of [["empty title", { label: "  ", value: 1 }], ["negative value", { label: "a", value: -1 }], ["decimal value", { label: "a", value: 1.5 }], ["text value", { label: "a", value: "abc" }], ["long prefix", { label: "a", value: 1, prefix: "12345678901" }], ["bad icon", { label: "a", value: 1, icon: "<script>" }], ["unknown field", { label: "a", value: 1, isAdmin: true }], ["missing value", { label: "a" }]] as const)
    check(`create refused: ${name}`, (await call("POST", H + "/stats", body, admin)).status === 400);
  check("update with nothing / unknown field refused", (await call("PATCH", H + "/stats/1", {}, admin)).status === 400 && (await call("PATCH", H + "/stats/1", { id: 9 }, admin)).status === 400);
  check("bad id in the URL refused", (await call("PATCH", H + "/stats/abc", { value: 1 }, admin)).status === 400);
  for (let i = tables.schoolStatistic.length; i < 12; i++) await call("POST", H + "/stats", { label: `s${i}`, value: i }, admin);
  check("at most 12 statistics", tables.schoolStatistic.length === 12 && (await call("POST", H + "/stats", { label: "extra", value: 1 }, admin)).status === 400);
  for (const row of tables.schoolStatistic.filter((s) => s.id > 5)) await call("DELETE", `${H}/stats/${row.id}`, undefined, admin);

  section("9. HOMEPAGE_EDIT: both sections; ADMIN: everything");
  const sf = await statuses(full);
  check("HOMEPAGE_EDIT passes every route (the delete of a missing id is 404)", sf.view === 200 && sf.putImage === 200 && sf.delImage === 200 && sf.postStat === 201 && sf.patchStat === 200 && sf.order === 200 && sf.delStat === 404, JSON.stringify(sf));
  r = await call("GET", H, undefined, full);
  check("can.editImage and can.editStats both true", r.json.data.can.editImage && r.json.data.can.editStats);
  const sa = await statuses(admin);
  check("ADMIN passes every route", sa.view === 200 && sa.putImage === 200 && sa.delImage === 200 && sa.postStat === 201 && sa.patchStat === 200 && sa.order === 200 && sa.delStat === 404, JSON.stringify(sa));
  for (const row of tables.schoolStatistic.filter((s) => s.id > 5)) await call("DELETE", `${H}/stats/${row.id}`, undefined, admin);

  section("10. Giving and taking permissions (Task 18 system) + older permissions still work");
  r = await call("GET", "/panel/admin/permissions", undefined, admin);
  const grp = r.json.data.find((g: Row) => g.key === "homepage");
  check("the catalogue has the group 'مدیریت صفحه اصلی سایت' with 4 permissions", grp?.label === "مدیریت صفحه اصلی سایت" && grp.items.map((i: Row) => i.key).join() === "HOMEPAGE_VIEW,HOMEPAGE_IMAGE_EDIT,HOMEPAGE_STATS_EDIT,HOMEPAGE_EDIT");
  check("the Task 18 groups are all still there", ["enrollments", "classes", "schedule", "subjects", "exams", "staff", "news", "events", "gallery", "facilities", "messages"].every((k) => r.json.data.some((g: Row) => g.key === k)));
  check("a user without any permission cannot save permissions (403)", (await call("PATCH", "/panel/admin/staff/10/permissions", { permissions: ["HOMEPAGE_EDIT"] }, none)).status === 403);
  check("even HOMEPAGE_EDIT cannot give permissions (403)", (await call("PATCH", "/panel/admin/staff/10/permissions", { permissions: ["HOMEPAGE_EDIT"] }, full)).status === 403);
  r = await call("PATCH", "/panel/admin/staff/10/permissions", { permissions: ["HOMEPAGE_STATS_EDIT"] }, admin);
  check("ADMIN grants HOMEPAGE_STATS_EDIT; HOMEPAGE_VIEW comes with it", r.status === 200 && JSON.stringify(r.json.data.permissions) === JSON.stringify(["HOMEPAGE_VIEW", "HOMEPAGE_STATS_EDIT"]), JSON.stringify(r.json?.data?.permissions));
  check("it works at once with the OLD login (statistics yes, picture no)", (await call("PATCH", H + "/stats/1", { value: 420 }, none)).status === 200 && (await call("PUT", H + "/image", { imageUrl: "https://example.com/a.jpg" }, none)).status === 403);
  r = await call("PATCH", "/panel/admin/staff/10/permissions", { permissions: [] }, admin);
  check("ADMIN revokes everything", r.status === 200 && r.json.data.permissions.length === 0);
  check("revoked at once: statistics 403 again", (await call("PATCH", H + "/stats/1", { value: 420 }, none)).status === 403 && (await call("GET", H, undefined, none)).status === 403);
  r = await call("PATCH", "/panel/admin/staff/13/permissions", { permissions: ["HOMEPAGE_IMAGE_EDIT", "NEWS_CREATE"] }, admin);
  check("changing several at once is kept (picture + news create, with the two VIEWs)", r.status === 200 && JSON.stringify(r.json.data.permissions) === JSON.stringify(["NEWS_VIEW", "NEWS_CREATE", "HOMEPAGE_VIEW", "HOMEPAGE_IMAGE_EDIT"]), JSON.stringify(r.json?.data?.permissions));
  check("an unknown homepage name is refused when saving", (await call("PATCH", "/panel/admin/staff/13/permissions", { permissions: ["HOMEPAGE_DELETE"] }, admin)).status === 400);
  check("Task 18: a staff member with NEWS_CREATE still reaches the news admin API", (await call("GET", "/panel/admin/stats", undefined, news)).status === 200 && (await call("POST", "/news", { title: "t", content: "x".repeat(30), categoryId: 1 }, news)).status !== 403);
  check("Task 18: the OLD stored MANAGE_NEWS still opens the news API (and still not the homepage)", (await call("POST", "/news", { title: "t2", content: "x".repeat(30), categoryId: 1 }, legacy)).status !== 403 && (await call("GET", H, undefined, legacy)).status === 403);
  check("the main admin keeps access to the Task 18 areas", (await call("GET", "/panel/admin/staff", undefined, admin)).status === 200 && (await call("GET", "/panel/admin/classes", undefined, admin)).status === 200);
  check("a staff member without STAFF_VIEW still can't list staff", (await call("GET", "/panel/admin/staff", undefined, none)).status === 403);

  section("11. Safety of the answers");
  const all = [(await call("GET", H, undefined, admin)).text, (await call("GET", "/homepage")).text].join("\n");
  check("no passwordHash / permissions / phone in homepage answers", !/passwordHash|"permissions"|09120000001/.test(all));

  console.log(`\n${failed === 0 ? "ALL GOOD" : "SOME CHECKS FAILED"}:  ${passed} passed, ${failed} failed.`);
  server.close();
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => { console.error("Test crashed:", e); process.exit(1); });
