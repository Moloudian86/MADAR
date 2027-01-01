/*
 * Owner vs school (MADAR School) against a REAL, EMPTY, SEPARATE test database, through the real HTTP API.
 * Proves: the school admin (and everybody else) cannot change the school's identity or the features, not even with a hand-made request;
 * the school's day-to-day information is still editable; the brand is still public; the owner service changes identity/features without touching any record;
 * the installation id exists, is stable and is never exposed.
 * Run: TEST_DATABASE_URL=mysql://root:@localhost:3306/madar_school_test npx tsx src/scripts/ownerControlIntegrationTest.ts
 * Safety: the database name must end with _test or _it and the database must have no users. NEVER point it at the real database.
 */
import { createRequire } from "module";
import fs from "fs";
import path from "path";
import { resolveStorageDirs } from "../config/storagePaths";
const B = process.env.BACKEND ?? process.cwd();
const req = createRequire(B + "/package.json");
const TEST_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? "";
const dbName = (() => { try { return new URL(TEST_URL).pathname.replace(/^\//, ""); } catch { return ""; } })();
if (!/_(test|it)$/.test(dbName)) { console.error("REFUSED: TEST_DATABASE_URL must point at a database whose name ends with _test or _it."); process.exit(2); }
process.env.DATABASE_URL = TEST_URL;
const { PrismaClient } = process.env.GEN ? require(process.env.GEN) : req("@prisma/client");
const { PrismaMariaDb } = process.env.ADAPTER ? require(process.env.ADAPTER) : ({} as any);
const CK = process.env.AUTH_COOKIE_NAME ?? "madar_school_token"; // name of the login cookie (same rule as src/config/env.ts)

let passed = 0, failed = 0;
const check = (name: string, ok: boolean, detail = "") => { if (ok) { passed++; console.log(`  ✔ ${name}`); } else { failed++; console.log(`  ✘ ${name}${detail ? "  →  " + detail : ""}`); } };
const section = (t: string) => console.log(`\n${t}`);

async function main() {
  const u = new URL(TEST_URL);
  const db = process.env.ADAPTER
    ? new PrismaClient({ adapter: new PrismaMariaDb({ host: u.hostname, port: Number(u.port || 3306), user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: dbName, connectionLimit: 30 }) })
    : new PrismaClient({ datasources: { db: { url: TEST_URL } } });
  if ((await db.user.count()) > 0) { console.error("REFUSED: the test database is not empty."); process.exit(2); }
  const prismaPath = req.resolve(B + "/src/config/prisma");
  req.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: { prisma: db } } as any;
  const app = req(B + "/src/app").default;
  const { signAuthToken } = req(B + "/src/middlewares/auth");
  const owner = req(B + "/src/modules/owner/owner.service");
  const { PRODUCT_VERSION } = req(B + "/src/config/version");

  const tok = (id: number, role: string) => `${CK}=${signAuthToken({ id, role, passwordChangedAt: null })}`;
  const A = tok(1, "ADMIN"), ST = tok(5, "STAFF"), T = tok(10, "TEACHER"), S = tok(20, "STUDENT"), P = tok(30, "PARENT");
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as any).port}/api/v1`;
  const call = async (method: string, p: string, body?: unknown, cookie?: string) => {
    const res = await fetch(base + p, { method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await res.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json, text };
  };
  const owned = (r: any) => r.status === 403 && r.json?.code === "OWNER_CONTROLLED";
  let r: any;

  const U = (id: number, role: string, extra: any = {}) => ({ id, role, firstName: "ن" + id, lastName: "خ" + id, passwordHash: "x", phone: role === "STUDENT" ? null : `0912000${String(id).padStart(4, "0")}`, ...extra });
  await db.user.createMany({ data: [U(1, "ADMIN"), U(5, "STAFF", { permissions: ["CLASSES_VIEW", "ONLINE_SESSIONS_VIEW"] }), U(10, "TEACHER"), U(20, "STUDENT"), U(30, "PARENT")] });
  await db.student.create({ data: { id: 1, userId: 20, firstName: "ا", lastName: "ب", nationalCode: "0013542419", birthDate: new Date("2018-01-01"), gradeLevel: 1, fatherName: "پ", studentCode: "1405-1-001", entryYear: 1405, entryGrade: 1, entrySequence: 1 } });
  await db.schoolInfo.create({ data: { name: "مدرسه الف", shortName: "الف", schoolType: "دبستان", slogan: "شعار اولیه", shortIntro: "معرفی کوتاه مدرسه", about: "دربارهٔ مدرسه اولیه", philosophy: "فلسفهٔ آموزشی مدرسه", address: "آدرس اولیه مدرسه", phone: "02100000000", email: "a@b.ir", workingHours: "۷ تا ۱۴" } });
  const info = () => db.schoolInfo.findFirst({ orderBy: { id: "asc" } });
  const people = async () => JSON.stringify([await db.user.count(), await db.student.findMany({ orderBy: { id: "asc" } })]);
  const peopleBefore = await people();

  section("A. Installation identity");
  const rows = await db.installation.findMany();
  check("the migration created exactly one installation row with a UUID", rows.length === 1 && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rows[0].installationId), JSON.stringify(rows));
  const id1 = await owner.getInstallationId(), id2 = await owner.getInstallationId();
  check("getInstallationId returns the same id every time (stable)", id1 === id2 && id1 === rows[0].installationId);
  check("still exactly one row afterwards", (await db.installation.count()) === 1);
  const pub = await call("GET", "/brand"), full = await call("GET", "/school-info"), stats = await call("GET", "/panel/admin/stats", undefined, A);
  check("the installation id is not in /brand, /school-info or the admin dashboard", ![pub.text, full.text, stats.text].some((t) => t.includes(id1)));
  r = await call("PUT", "/school-info", { installationId: "hacked", address: "آدرس جدید مدرسه" }, A);
  check("a school admin cannot change it (unknown field is dropped, id unchanged)", (await owner.getInstallationId()) === id1);

  section("B. The brand is still public and read-only");
  check("GET /brand works without login and shows the school", pub.status === 200 && pub.json.data.school.shortName === "الف" && pub.json.data.product.name === "MADAR", pub.text.slice(0, 200));
  for (const m of ["PUT", "POST", "PATCH", "DELETE"]) { r = await call(m, "/brand", { name: "x" }, A); check(`${m} /brand is refused even for the admin (${r.status})`, r.status === 404 || r.status === 405 || r.status === 403); }
  check("GET /school-info still works (the website reads it)", full.status === 200 && full.json.data.name === "مدرسه الف");

  section("C. School admin: identity fields are refused (403 OWNER_CONTROLLED), nothing is saved");
  const keep = JSON.stringify(await info());
  const attempts: [string, any][] = [
    ["name", { name: "نام هکرها" }], ["shortName", { shortName: "هک" }], ["schoolType", { schoolType: "نوع جدید" }],
    ["logoUrl internal", { logoUrl: "/uploads/x.png" }], ["logoUrl external", { logoUrl: "https://evil.example/x.png" }], ["logoUrl null (remove)", { logoUrl: null }],
    ["same value as now", { name: "مدرسه الف" }], ["name empty", { name: "" }], ["name null", { name: null }],
    ["all four at once", { name: "x1", shortName: "x2", schoolType: "x3", logoUrl: null }],
  ];
  for (const [label, body] of attempts) { r = await call("PUT", "/school-info", body, A); check(`ADMIN PUT ${label} -> 403 OWNER_CONTROLLED`, owned(r), `${r.status} ${r.text.slice(0, 120)}`); }
  r = await call("PUT", "/school-info", { address: "آدرسی که نباید ذخیره شود", name: "نام تازه" }, A);
  check("a mixed body (allowed field + identity field) is refused as a whole", owned(r) && (await info()).address === JSON.parse(keep).address);
  check("the school row is byte-identical after all the attempts", JSON.stringify(await info()) === keep);
  r = await call("PUT", "/school-info", { data: { name: "تو در تو" }, Name: "حروف بزرگ" }, A);
  check("nested / differently-cased keys do not smuggle a name in", (await info()).name === "مدرسه الف" && (await info()).shortName === "الف");
  r = await call("PUT", "/school-info?name=query&shortName=query", {}, A);
  check("query-string values are ignored", (await info()).name === "مدرسه الف");
  for (const m of ["PATCH", "POST", "DELETE"]) { r = await call(m, "/school-info", { name: "x" }, A); check(`${m} /school-info does not exist (${r.status})`, r.status === 404 || r.status === 405); }
  check("name / short name / type / logo are exactly as before", (await info()).name === "مدرسه الف" && (await info()).shortName === "الف" && (await info()).schoolType === "دبستان" && (await info()).logoUrl === null);

  section("D. Nobody else can change it either");
  for (const [n, c, code] of [["STAFF", ST, 403], ["TEACHER", T, 403], ["STUDENT", S, 403], ["PARENT", P, 403], ["no login", "", 401]] as const) { r = await call("PUT", "/school-info", { name: "x" }, c || undefined); check(`${n} PUT name -> ${code}`, r.status === code); }
  check("and the row is still unchanged", JSON.stringify(await info()) === keep);

  section("E. The school's day-to-day information is still editable by the admin");
  r = await call("PUT", "/school-info", { address: "آدرس تازهٔ مدرسه", phone: "02111112222", slogan: "شعار تازه مدرسه", workingHours: "۸ تا ۱۳" }, A);
  check("ADMIN PUT address / phone / slogan / hours -> 200", r.status === 200, r.text.slice(0, 150));
  const after = await info();
  check("they were saved", after.address === "آدرس تازهٔ مدرسه" && after.phone === "02111112222" && after.slogan === "شعار تازه مدرسه" && after.workingHours === "۸ تا ۱۳");
  check("while the identity stayed", after.name === "مدرسه الف" && after.shortName === "الف" && after.schoolType === "دبستان");
  r = await call("PUT", "/school-info", { email: "not-an-email" }, A); check("validation of operational fields still works (400)", r.status === 400);
  r = await call("GET", "/panel/admin/stats", undefined, A); check("admin dashboard works", r.status === 200);
  r = await call("GET", "/panel/admin/permissions", undefined, A); check("admin permission screen works", r.status === 200);
  r = await call("GET", "/panel/admin/classes", undefined, A); check("admin classes work", r.status === 200);
  r = await call("GET", "/panel/admin/classes", undefined, ST); check("staff with the permission: classes work", r.status === 200);

  section("F. Features: the admin API is closed, reading and enforcement stay");
  for (const [n, c] of [["ADMIN", A], ["STAFF", ST], ["TEACHER", T]] as const) for (const m of ["GET", "PUT", "POST", "PATCH", "DELETE"]) { r = await call(m, "/panel/admin/feature-settings", m === "GET" ? undefined : { moduleKey: "grades", role: "STUDENT", hiddenFromMenu: true, disabled: true }, c); check(`${n} ${m} /panel/admin/feature-settings -> 403`, r.status === 403); }
  r = await call("PUT", "/panel/admin/feature-settings/", { moduleKey: "grades", role: "STUDENT", hiddenFromMenu: true, disabled: true }, A); check("trailing slash -> 403 OWNER_CONTROLLED", owned(r));
  r = await call("PUT", "/panel/admin/feature-settings/grades/STUDENT", { disabled: true }, A); check("sub-path -> 403 OWNER_CONTROLLED", owned(r));
  check("nothing was saved by any of this", (await db.featureSetting.count()) === 0);
  for (const [n, c] of [["ADMIN", A], ["STAFF", ST], ["TEACHER", T], ["STUDENT", S], ["PARENT", P]] as const) { r = await call("GET", "/panel/features", undefined, c); check(`${n} can still read its own menu flags (200)`, r.status === 200 && Array.isArray(r.json.data.hidden)); }
  await owner.setFeature({ moduleKey: "grades", role: "STUDENT", hiddenFromMenu: false, disabled: true });
  await owner.setFeature({ moduleKey: "homework", role: "STUDENT", hiddenFromMenu: false, disabled: true });
  r = await call("GET", "/panel/student/overview", undefined, S); check("an owner choice is still ENFORCED by the backend (student overview has no grades)", r.status === 200 && r.json.data.grades.length === 0);
  r = await call("GET", "/panel/student/homeworks", undefined, S); check("and the direct student homework API is refused (403 FEATURE_DISABLED)", r.status === 403 && r.json?.code === "FEATURE_DISABLED", `${r.status} ${r.text.slice(0, 100)}`);
  r = await call("PUT", "/panel/admin/feature-settings", { moduleKey: "grades", role: "STUDENT", hiddenFromMenu: false, disabled: false }, A);
  check("the admin cannot switch it back on", owned(r) && (await call("GET", "/panel/features", undefined, S)).json.data.disabled.includes("grades"));
  await owner.setFeature({ moduleKey: "grades", role: "STUDENT", hiddenFromMenu: false, disabled: false });
  await owner.setFeature({ moduleKey: "homework", role: "STUDENT", hiddenFromMenu: false, disabled: false });
  check("the owner service can (back to default, rows removed)", (await db.featureSetting.count()) === 0);

  section("G. Owner service: identity changes touch nothing else");
  const logoName = `it-logo-${process.pid}.png`; const uploads = resolveStorageDirs(process.env, process.cwd()).uploadsDir; fs.mkdirSync(uploads, { recursive: true }); const logoFile = path.join(uploads, logoName); fs.writeFileSync(logoFile, "png");
  try {
    let e: any = null; try { await owner.setBrand({ logoUrl: "https://evil.example/a.png" }); } catch (x) { e = x; }
    check("setBrand refuses an outside logo address", !!e);
    e = null; try { await owner.setBrand({ logoUrl: "/uploads/not-there-123.png" }); } catch (x) { e = x; }
    check("setBrand refuses a logo file that does not exist (400)", e?.statusCode === 400);
    e = null; try { await owner.setBrand({}); } catch (x) { e = x; }
    check("setBrand with nothing to change is refused (400)", e?.statusCode === 400);
    e = null; try { await owner.setBrand({ address: "x" }); } catch (x) { e = x; }
    check("setBrand refuses fields that are not identity (strict)", !!e);
    const b = await owner.setBrand({ name: "دبستان نمونهٔ مادر", shortName: "نمونه", schoolType: "دبستان دخترانه", logoUrl: `/uploads/${logoName}` });
    check("setBrand saves name / short name / type / logo", b.school.name === "دبستان نمونهٔ مادر" && b.school.shortName === "نمونه" && b.school.schoolType === "دبستان دخترانه" && b.school.logoUrl === `/uploads/${logoName}`);
    r = await call("GET", "/brand"); check("/brand shows the new identity at once", r.json.data.school.displayName === "دبستان دخترانه نمونه" && r.json.data.school.logoUrl === `/uploads/${logoName}`);
    check("operational fields were not touched", (await info()).address === "آدرس تازهٔ مدرسه" && (await info()).slogan === "شعار تازه مدرسه");
    check("users, student and every student field are byte-identical", (await people()) === peopleBefore);
    await owner.setBrand({ shortName: "", schoolType: "", logoUrl: null });
    r = await call("GET", "/brand"); check("empty short name / type and null logo go back to the safe defaults", r.json.data.school.shortName === "دبستان نمونهٔ مادر" && r.json.data.school.schoolType === null && r.json.data.school.logoUrl === null);
    r = await call("PUT", "/school-info", { name: "بازگشت" }, A); check("after the owner's change the admin STILL cannot change it", owned(r));
    // theme colours (stage 2): owner-only, readable, default when empty
    r = await call("GET", "/brand"); check("/brand starts with the product default colours", r.json.data.theme.palette.primary === "#1E3A8A" && r.json.data.theme.palette.accent === "#F59E0B" && r.json.data.theme.customized === false);
    for (const body of [{ primaryColor: "#000000" }, { accentColor: "#FB923C" }, { primaryColor: null }]) { r = await call("PUT", "/school-info", body, A); check(`the admin cannot change a theme colour (${JSON.stringify(body)})`, owned(r)); }
    e = null; try { await owner.setBrand({ primaryColor: "red" }); } catch (x) { e = x; }
    check("setBrand refuses a colour that is not #RRGGBB", !!e);
    e = null; try { await owner.setBrand({ primaryColor: "#FFFF00" }); } catch (x) { e = x; }
    check("setBrand refuses a primary colour that white text cannot be read on", !!e);
    const t = await owner.setBrand({ primaryColor: "#0b6e4f", accentColor: "#fb923c" });
    check("setBrand saves both colours (capitals) and reports them in the theme", t.theme.palette.primary === "#0B6E4F" && t.theme.palette.accent === "#FB923C" && t.theme.customized === true);
    r = await call("GET", "/brand"); check("/brand shows the new colours at once", r.json.data.theme.palette.primary === "#0B6E4F" && r.json.data.theme.palette.accent === "#FB923C");
    check("the identity and the people were not touched by a colour change", (await people()) === peopleBefore && (await info()).address === "آدرس تازهٔ مدرسه");
    await owner.setBrand({ primaryColor: null, accentColor: "" });
    r = await call("GET", "/brand"); check("empty colours go back to the product defaults", r.json.data.theme.palette.primary === "#1E3A8A" && r.json.data.theme.palette.accent === "#F59E0B" && r.json.data.theme.customized === false);
  } finally { fs.rmSync(logoFile, { force: true }); }

  section("H. Version and database version");
  const d = await owner.describeInstallation();
  check("describeInstallation: id, version, database version", d.installationId === id1 && d.product.name === "MADAR" && d.product.version === PRODUCT_VERSION);
  check("database version = the newest migration name when this database was built by migrations (else null)", d.schemaVersion === null || /^\d{14}_/.test(d.schemaVersion), String(d.schemaVersion));
  check("central report holds only the allow-listed keys", JSON.stringify(Object.keys(d.centralReport)) === JSON.stringify(["installationId", "product", "schemaVersion", "featureOverrides"]));

  server.close(); await db.$disconnect();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
