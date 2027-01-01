/*
 * A brand-new installation, against a REAL, EMPTY, SEPARATE test database: the school record is created from the owner's input,
 * and NOTHING else appears (no student, teacher, parent, class, news, grade, sample text or login account).
 * Proves: setBrand without a name is refused when there is no school record; with a name it CREATES the record (texts empty);
 * a second call only updates; initializeSchool changes nothing when the record exists; the public API serves the new school.
 * Run: TEST_DATABASE_URL=mysql://root:@localhost:3306/madar_school_test npx tsx src/scripts/initSchoolIntegrationTest.ts
 * Safety: the database name must end with _test or _it and the database must have no users and no school record. NEVER point it at the real database.
 */
import { createRequire } from "module";
const B = process.env.BACKEND ?? process.cwd();
const req = createRequire(B + "/package.json");
const TEST_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? "";
const dbName = (() => { try { return new URL(TEST_URL).pathname.replace(/^\//, ""); } catch { return ""; } })();
if (!/_(test|it)$/.test(dbName)) { console.error("REFUSED: TEST_DATABASE_URL must point at a database whose name ends with _test or _it."); process.exit(2); }
process.env.DATABASE_URL = TEST_URL;
const { PrismaClient } = process.env.GEN ? require(process.env.GEN) : req("@prisma/client");
const { PrismaMariaDb } = process.env.ADAPTER ? require(process.env.ADAPTER) : ({} as any);

let passed = 0, failed = 0;
const check = (name: string, ok: boolean, detail = "") => { if (ok) { passed++; console.log(`  ✔ ${name}`); } else { failed++; console.log(`  ✘ ${name}${detail ? "  →  " + detail : ""}`); } };
const section = (t: string) => console.log(`\n${t}`);

async function main() {
  const u = new URL(TEST_URL);
  const db = process.env.ADAPTER
    ? new PrismaClient({ adapter: new PrismaMariaDb({ host: u.hostname, port: Number(u.port || 3306), user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: dbName }) })
    : new PrismaClient({ datasources: { db: { url: TEST_URL } } });
  if ((await db.user.count()) > 0) { console.error("REFUSED: the test database is not empty (it has users)."); process.exit(2); }
  if ((await db.schoolInfo.count()) > 0) { console.error("REFUSED: the test database already has a school record; this test needs a brand-new installation."); process.exit(2); }
  const prismaPath = req.resolve(B + "/src/config/prisma");
  req.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: { prisma: db } } as any;
  const app = req(B + "/src/app").default;
  const owner = req(B + "/src/modules/owner/owner.service");
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as any).port}/api/v1`;
  const get = async (p: string) => { const r = await fetch(base + p); const t = await r.text(); let json: any = null; try { json = JSON.parse(t); } catch { /* not json */ } return { status: r.status, json }; };
  const refused = async (fn: () => Promise<unknown>) => { try { await fn(); return null; } catch (e: any) { return e; } };
  const people = async () => [await db.user.count(), await db.teacher.count(), await db.student.count(), await db.parent.count(), await db.schoolClass.count(), await db.news.count(), await db.event.count(), await db.galleryImage.count(), await db.grade.count(), await db.schoolStatistic.count()];

  try {
    section("A. Before anything: a new installation has no school record");
    let r = await get("/brand");
    check("/brand works and says: not configured yet (product name only)", r.status === 200 && r.json.data.school.configured === false);
    r = await get("/school-info");
    check("/school-info has nothing to show yet (404)", r.status === 404);

    section("B. The owner creates the school record");
    let e = await refused(() => owner.setBrand({ primaryColor: "#0B6E4F" }));
    check("colours alone cannot create it: the name is required (400)", !!e && (e.statusCode === 400 || e.status === 400 || /--name/.test(String(e.message))), String(e?.message));
    check("... and nothing was written", (await db.schoolInfo.count()) === 0);
    e = await refused(() => owner.setBrand({ name: "   " }));
    check("a blank name is refused too", !!e && (await db.schoolInfo.count()) === 0);
    const made = await owner.setBrand({ name: "مدرسهٔ آزمایشی", shortName: "آزمایشی", schoolType: "دبیرستان", primaryColor: "#0b6e4f" });
    check("setBrand creates the record (created = true) and the brand is configured", made.created === true && made.school.configured === true && made.school.name === "مدرسهٔ آزمایشی");
    check("the colour was saved in capitals", made.theme.palette.primary === "#0B6E4F" && made.theme.customized === true);
    const row = await db.schoolInfo.findFirst();
    check("exactly one record; the school's own texts are EMPTY (nothing invented)", (await db.schoolInfo.count()) === 1 && ["slogan", "shortIntro", "about", "philosophy", "address", "phone", "email", "workingHours"].every((k) => row[k] === ""));
    check("no sample or personal data appeared anywhere", (await people()).every((n: number) => n === 0), JSON.stringify(await people()));
    check("the default grade levels from the migration are still there (not touched)", (await db.gradeLevel.count()) >= 1);

    section("C. The public API serves the new school");
    r = await get("/brand");
    check("/brand: the new name, short name, type and colour", r.json.data.school.name === "مدرسهٔ آزمایشی" && r.json.data.school.schoolType === "دبیرستان" && r.json.data.theme.palette.primary === "#0B6E4F" && r.json.data.school.configured === true);
    r = await get("/school-info");
    check("/school-info now answers (200) with the new name", r.status === 200 && r.json.data.name === "مدرسهٔ آزمایشی");

    section("D. Later calls only UPDATE; initializeSchool never overwrites");
    const upd = await owner.setBrand({ shortName: "تازه" });
    check("setBrand on the existing record: created = false, only the short name changed", upd.created === false && upd.school.shortName === "تازه" && upd.school.name === "مدرسهٔ آزمایشی" && (await db.schoolInfo.count()) === 1);
    const again = await owner.initializeSchool({ name: "نام دیگر", primaryColor: "#FB923C" });
    check("initializeSchool on an existing record changes NOTHING", again.created === false && (await db.schoolInfo.findFirst()).name === "مدرسهٔ آزمایشی" && (await db.schoolInfo.count()) === 1);
    check("the installation id exists and is stable", typeof again.installationId === "string" && again.installationId === (await owner.getInstallationId()));
    check("still no people or content after all calls", (await people()).every((n: number) => n === 0));
  } finally { server.close(); await db.$disconnect(); }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
