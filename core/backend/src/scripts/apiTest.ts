/**
 * Automatic API check for beginners.
 *
 * 0) This test needs the SAMPLE content and the DEMO accounts: on its (test) database run  npm run seed:demo  (plain seed creates no login account)
 * 1) Start the server in one PowerShell window:   npm run dev
 * 2) In a SECOND PowerShell window run:           npm run api:test
 *
 * It sends real requests to the running server and prints ✔ / ✘ for each one.
 * It deletes only its own test event (upcoming-events check) and puts back everything it changes on the homepage
 * (hero picture, one statistic value). Other test rows are left behind: two small ones (see SETUP-API.md) and, on every run,
 * one test enrollment that is approved (so a test student + account is created).
 */
import "dotenv/config";
import { DEMO, DEMO_ENTRY } from "../../prisma/demoAccounts";
import { formatStudentCode } from "../utils/identifiers";

// The first student of the demo class (created by the seed): 1405-6-001
const DEMO_STUDENT_CODE = formatStudentCode(DEMO_ENTRY.year, DEMO_ENTRY.grade, 1);

const BASE = `http://localhost:${process.env.PORT ?? 5000}/api/v1`;

let passed = 0;
let failed = 0;
let skipped = 0;

/** A check that cannot run because the step it depends on failed. It is shown, but it is neither a pass nor a new failure. */
function skip(name: string, why: string) {
  skipped++;
  console.log(`  – skipped: ${name}  (${why})`);
}

function check(name: string, ok: boolean, detail = "") {
  if (ok) {
    passed++;
    console.log(`  ✔ ${name}`);
  } else {
    failed++;
    console.log(`  ✘ ${name}${detail ? "  →  " + detail : ""}`);
  }
}

interface Reply {
  status: number;
  json: any;
  cookie?: string;
}

async function call(method: string, path: string, opts: { body?: unknown; cookie?: string } = {}): Promise<Reply> {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(opts.cookie ? { Cookie: opts.cookie } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  const setCookie = res.headers.getSetCookie?.()[0];
  return { status: res.status, json, cookie: setCookie ? setCookie.split(";")[0] : undefined };
}

const section = (title: string) => console.log(`\n${title}`);

/**
 * Homepage management on the real database (Task 19A): the public answer, and the HOMEPAGE_* permissions.
 * It only CHANGES two things (the hero picture and the value of the first statistic) and puts both back in `finally`.
 * It never creates or deletes a statistic. The test staff account's permissions are set one by one by the admin.
 */
async function homepageChecks(admin: string | undefined, staff: string, staffUserId: number) {
  section("Homepage management and its permissions (real database; changes are put back)");
  const H = "/panel/admin/homepage";
  const grant = async (permissions: string[]) => {
    const g = await call("PATCH", `/panel/admin/staff/${staffUserId}/permissions`, { cookie: admin, body: { permissions } });
    check(`admin gives the test account: ${permissions.join(", ") || "nothing"}`, g.status === 200, `status ${g.status} ${g.json?.message ?? ""}`);
    return g.status === 200;
  };

  let r = await call("GET", H, { cookie: admin });
  const adminOk = r.status === 200 && Array.isArray(r.json?.data?.stats) && r.json.data.stats.length > 0 && r.json.data.can?.editImage === true && r.json.data.can?.editStats === true;
  check("admin reads the homepage settings (picture, statistics, can.editImage/editStats)", adminOk, `status ${r.status} ${r.json?.message ?? ""}`);
  if (!adminOk) { skip("every homepage permission check", "the admin homepage settings could not be read (run `npx prisma generate`, restart the server)"); return; }

  const originalImage: string | null = r.json.data.heroImageUrl ?? null;
  const statId: number = r.json.data.stats[0].id;
  const originalValue: number = r.json.data.stats[0].value;
  const TEST_IMAGE = "/uploads/api-test-hero.png"; // only a text address is stored; no file is created
  const publicHome = async () => (await call("GET", "/homepage")).json?.data;

  try {
    r = await call("GET", H, { cookie: staff });
    check("staff with only MESSAGES_VIEW cannot even view the homepage settings (403)", r.status === 403, `status ${r.status}`);

    // --- view only
    if (await grant(["HOMEPAGE_VIEW"])) {
      r = await call("GET", H, { cookie: staff });
      check("HOMEPAGE_VIEW: may view; cannot edit (can.editImage=false, can.editStats=false)", r.status === 200 && r.json?.data?.can?.editImage === false && r.json?.data?.can?.editStats === false, `status ${r.status}`);
      r = await call("PUT", `${H}/image`, { cookie: staff, body: { imageUrl: TEST_IMAGE } });
      check("HOMEPAGE_VIEW: changing the picture is refused (403)", r.status === 403, `status ${r.status}`);
      r = await call("DELETE", `${H}/image`, { cookie: staff });
      check("HOMEPAGE_VIEW: removing the picture is refused (403)", r.status === 403, `status ${r.status}`);
      r = await call("PATCH", `${H}/stats/${statId}`, { cookie: staff, body: { value: originalValue + 1 } });
      check("HOMEPAGE_VIEW: changing a statistic is refused (403)", r.status === 403, `status ${r.status}`);
      r = await call("POST", `${H}/stats`, { cookie: staff, body: { label: "x", value: 1 } });
      check("HOMEPAGE_VIEW: adding a statistic is refused (403)", r.status === 403, `status ${r.status}`);
      const now = await publicHome();
      check("the refused calls changed nothing (picture and value are as before)", (now?.heroImageUrl ?? null) === originalImage && now?.stats?.find((x: any) => x.id === statId)?.value === originalValue);
    } else skip("HOMEPAGE_VIEW checks", "giving the permission failed");

    // --- picture only
    if (await grant(["HOMEPAGE_IMAGE_EDIT"])) {
      r = await call("PUT", `${H}/image`, { cookie: staff, body: { imageUrl: TEST_IMAGE } });
      check("HOMEPAGE_IMAGE_EDIT: changes the picture (200)", r.status === 200 && r.json?.data?.heroImageUrl === TEST_IMAGE, `status ${r.status}`);
      check("the PUBLIC homepage shows the new picture", (await publicHome())?.heroImageUrl === TEST_IMAGE);
      r = await call("PATCH", `${H}/stats/${statId}`, { cookie: staff, body: { value: originalValue + 1 } });
      check("HOMEPAGE_IMAGE_EDIT: statistics stay closed (403)", r.status === 403, `status ${r.status}`);
      r = await call("DELETE", `${H}/image`, { cookie: staff });
      check("HOMEPAGE_IMAGE_EDIT: removing the picture gives the default (null)", r.status === 200 && r.json?.data?.heroImageUrl === null, `status ${r.status}`);
      check("the PUBLIC homepage is back to the default picture", (await publicHome())?.heroImageUrl === null);
      r = await call("PUT", `${H}/image`, { cookie: admin, body: { imageUrl: "javascript:alert(1)" } });
      check("a dangerous picture address is refused (400)", r.status === 400, `status ${r.status}`);
    } else skip("HOMEPAGE_IMAGE_EDIT checks", "giving the permission failed");

    // --- statistics only
    if (await grant(["HOMEPAGE_STATS_EDIT"])) {
      r = await call("PATCH", `${H}/stats/${statId}`, { cookie: staff, body: { value: originalValue + 1 } });
      check("HOMEPAGE_STATS_EDIT: changes a statistic (200)", r.status === 200 && r.json?.data?.value === originalValue + 1, `status ${r.status}`);
      check("the PUBLIC homepage shows the new value", (await publicHome())?.stats?.find((x: any) => x.id === statId)?.value === originalValue + 1);
      r = await call("PUT", `${H}/image`, { cookie: staff, body: { imageUrl: TEST_IMAGE } });
      check("HOMEPAGE_STATS_EDIT: the picture stays closed (403)", r.status === 403, `status ${r.status}`);
      r = await call("PATCH", `${H}/stats/${statId}`, { cookie: staff, body: { value: -5 } });
      check("a negative value is refused (400)", r.status === 400, `status ${r.status}`);
    } else skip("HOMEPAGE_STATS_EDIT checks", "giving the permission failed");

    // --- full access
    if (await grant(["HOMEPAGE_EDIT"])) {
      r = await call("PUT", `${H}/image`, { cookie: staff, body: { imageUrl: TEST_IMAGE } });
      const img = r.status === 200;
      r = await call("PATCH", `${H}/stats/${statId}`, { cookie: staff, body: { value: originalValue } });
      check("HOMEPAGE_EDIT: both the picture and the statistics may be changed (200, 200)", img && r.status === 200, `image ${img ? 200 : "refused"}, stat ${r.status}`);
    } else skip("HOMEPAGE_EDIT checks", "giving the permission failed");
  } finally {
    // PUT THEM BACK exactly as they were
    const a = await call("PATCH", `${H}/stats/${statId}`, { cookie: admin, body: { value: originalValue } });
    const b = originalImage ? await call("PUT", `${H}/image`, { cookie: admin, body: { imageUrl: originalImage } }) : await call("DELETE", `${H}/image`, { cookie: admin });
    await call("PATCH", `/panel/admin/staff/${staffUserId}/permissions`, { cookie: admin, body: { permissions: ["MESSAGES_VIEW"] } });
    const now = await publicHome();
    check("cleanup: the homepage picture and the statistic value are exactly as before", a.status === 200 && b.status === 200 && (now?.heroImageUrl ?? null) === originalImage && now?.stats?.find((x: any) => x.id === statId)?.value === originalValue, `stat ${a.status}, image ${b.status}`);
  }
}

async function main() {
  console.log(`Testing ${BASE}`);

  // Is the server even running?
  try {
    await fetch(BASE + "/health");
  } catch {
    console.log("\n✘ Cannot reach the server. Start it first in another window with:  npm run dev");
    process.exit(1);
  }

  section("Health");
  let r = await call("GET", "/health");
  check("server is alive", r.status === 200 && r.json?.success === true);
  r = await call("GET", "/health/db");
  check("database connection works", r.status === 200);

  section("Public data (seed data must exist)");
  r = await call("GET", "/school-info");
  check("school info", r.status === 200 && Boolean(r.json?.data?.name), `status ${r.status}`);
  r = await call("GET", "/statistics");
  const statsOk = r.status === 200 && Array.isArray(r.json?.data) && r.json.data.length >= 5;
  // On failure show the REAL status and message (a 500 with "خطای داخلی سرور" usually means an old Prisma client: run `npx prisma generate` and restart the server).
  check("statistics (at least 5 active rows)", statsOk, `status ${r.status}, message ${r.json?.message ?? "-"}, rows ${Array.isArray(r.json?.data) ? r.json.data.length : "none"}`);
  if (statsOk) {
    check("each statistic has a title, a whole-number value and an order", r.json.data.every((x: any) => typeof x.label === "string" && x.label && Number.isInteger(x.value) && typeof x.sortOrder === "number"));
    check("the statistics come in display order", r.json.data.every((x: any, i: number, a: any[]) => i === 0 || a[i - 1].sortOrder <= x.sortOrder));
  } else skip("statistics structure checks", "the statistics request failed");
  r = await call("GET", "/homepage");
  const homeOk = r.status === 200 && Array.isArray(r.json?.data?.stats);
  check("public homepage (picture + active statistics, no login)", homeOk, `status ${r.status}, message ${r.json?.message ?? "-"}`);
  if (homeOk) {
    check("the homepage picture is null (default) or a text address", r.json.data.heroImageUrl === null || typeof r.json.data.heroImageUrl === "string");
    check("the homepage has at least 5 statistics, each with a title and a number", r.json.data.stats.length >= 5 && r.json.data.stats.every((x: any) => x.label && Number.isInteger(x.value)));
    check("public statistics hold no internal field (isActive)", r.json.data.stats.every((x: any) => !("isActive" in x)) && Object.keys(r.json.data).sort().join() === "heroImageUrl,stats");
  } else skip("homepage structure checks", "the homepage request failed");
  r = await call("GET", "/facilities");
  check("facilities (8 rows)", r.status === 200 && r.json?.data?.length >= 8, `got ${r.json?.data?.length}`);
  r = await call("GET", "/teachers");
  check("teachers (8 rows)", r.status === 200 && r.json?.data?.length >= 8, `got ${r.json?.data?.length}`);
  check("teachers do not leak userId", r.json?.data?.[0] && !("userId" in r.json.data[0]));

  section("News");
  r = await call("GET", "/news?limit=50");
  const slugs: string[] = (r.json?.data ?? []).map((n: any) => n.slug);
  // The database is live: more valid published news may exist (added in the panel). So: the SEED news must still be public, the draft must not.
  check("published news list works (at least the 6 seed news)", r.status === 200 && r.json?.meta?.total >= 6, `status ${r.status}, total ${r.json?.meta?.total}`);
  for (const seedSlug of ["enrollment-new-academic-year", "parents-study-skills-workshop", "weekly-reading-hour", "futsal-team-district-champion", "chess-competition-results", "nature-camp-grades-3-4"]) {
    const d = await call("GET", `/news/${seedSlug}`);
    check(`seed news is public: ${seedSlug}`, d.status === 200, `status ${d.status}`);
  }
  check("draft news is hidden from the public", !slugs.includes("draft-end-of-term-party"));
  r = await call("GET", "/news/draft-end-of-term-party");
  check("draft news detail gives 404", r.status === 404, `status ${r.status}`);
  r = await call("GET", "/news/weekly-reading-hour");
  check("published news detail works", r.status === 200 && Boolean(r.json?.data?.content));
  r = await call("GET", "/news/categories");
  check("news categories", r.status === 200 && r.json?.data?.length >= 6);
  r = await call("GET", "/news?category=sports");
  check("filter by category", r.status === 200 && r.json?.data?.every((n: any) => n.category.slug === "sports"));
  r = await call("GET", "/news?page=abc");
  check("bad page number gives 400", r.status === 400, `status ${r.status}`);

  section("Events and gallery");
  // Not tied to the seed dates: the seed events use relative dates, so the number of upcoming ones changes over time.
  // The real "upcoming" check (with its own test event) is in the admin section below.
  r = await call("GET", "/events?upcoming=true");
  check("upcoming events list works", r.status === 200 && Array.isArray(r.json?.data), `status ${r.status}`);
  r = await call("GET", "/events?limit=1");
  const eventId = r.json?.data?.[0]?.id;
  r = await call("GET", `/events/${eventId}`);
  check("event detail", r.status === 200 && r.json?.data?.id === eventId);
  r = await call("GET", "/gallery?limit=50");
  check("gallery (15 images)", r.status === 200 && r.json?.meta?.total >= 15, `total ${r.json?.meta?.total}`);
  r = await call("GET", "/gallery/categories");
  const firstCat = r.json?.data?.[0]?.slug;
  r = await call("GET", `/gallery?category=${firstCat}`);
  check("gallery filter by category", r.status === 200 && r.json?.data?.length > 0);

  section("Forms: validation");
  r = await call("POST", "/enrollments", { body: { firstName: "" } });
  check("empty enrollment form gives 400 + Persian errors", r.status === 400 && r.json?.errors?.length > 3);
  r = await call("POST", "/enrollments", {
    body: {
      firstName: "تست", lastName: "خودکار", nationalCode: "1234567890", birthDate: "2018-05-10", gradeLevel: 1,
      fatherName: "پدر تست", parentPhone: "09120000000", address: "تهران، آدرس آزمایشی برای تست خودکار",
    },
  });
  check("wrong national code is rejected", r.status === 400 && r.json?.errors?.some((e: any) => e.field === "nationalCode"));
  r = await call("POST", "/contact", { body: { name: "ا", email: "not-an-email", subject: "x", message: "کوتاه" } });
  check("bad contact form gives 400", r.status === 400);

  section("Forms: real submissions");
  // Persian digits in the national code are accepted too (0013542419 is a valid test code).
  r = await call("POST", "/enrollments", {
    body: {
      firstName: "تست", lastName: "خودکار", nationalCode: "۰۰۱۳۵۴۲۴۱۹", birthDate: "2018-05-10", gradeLevel: 1,
      fatherName: "پدر تست", parentPhone: "۰۹۱۲۰۰۰۰۰۰۰", address: "تهران، آدرس آزمایشی برای تست خودکار",
      notes: "AUTOMATIC API TEST - you can reject this row",
    },
  });
  check("valid enrollment saved (or already saved by an earlier run)", r.status === 201 || r.status === 409, `status ${r.status}`);
  r = await call("POST", "/contact", {
    body: { name: "تست خودکار", email: "test@example.com", subject: "تست خودکار API", message: "این پیام توسط تست خودکار ارسال شده است." },
  });
  check("valid contact message saved", r.status === 201, `status ${r.status}`);

  section("Login and roles");
  r = await call("GET", "/auth/me");
  check("/auth/me without login gives 401", r.status === 401);
  r = await call("GET", "/enrollments");
  check("admin list without login gives 401", r.status === 401);
  r = await call("POST", "/auth/login", { body: { identifier: DEMO.admin.phone, password: "wrong-password" } });
  check("wrong password gives 401", r.status === 401);
  r = await call("POST", "/auth/login", { body: { identifier: "admin@school.example", password: DEMO.admin.password } });
  check("e-mail login is gone (400)", r.status === 400, `status ${r.status}`);
  r = await call("POST", "/auth/login", { body: { identifier: "09000000000", password: "x" } });
  check("unknown phone gives 401", r.status === 401, `status ${r.status}`);

  r = await call("POST", "/auth/login", { body: { identifier: DEMO.teacher.phone, password: DEMO.teacher.password } });
  check("teacher can log in with phone", r.status === 200 && Boolean(r.cookie) && r.json?.data?.user?.role === "TEACHER", `status ${r.status}`);
  const teacherCookie = r.cookie;
  r = await call("GET", "/enrollments", { cookie: teacherCookie });
  check("teacher is blocked from admin data (403)", r.status === 403, `status ${r.status}`);

  r = await call("POST", "/auth/login", { body: { identifier: DEMO.admin.phone, password: DEMO.admin.password } });
  check("admin can log in with phone", r.status === 200 && r.json?.data?.user?.role === "ADMIN", `status ${r.status}`);
  check("password hash is never returned", !JSON.stringify(r.json).includes("passwordHash"));
  const admin = r.cookie;
  r = await call("GET", "/auth/me", { cookie: admin });
  check("/auth/me with admin cookie", r.status === 200 && r.json?.data?.user?.phone === DEMO.admin.phone && r.json?.data?.user?.email === undefined);

  // Phone written differently (Persian digits, +98) still finds the same account.
  r = await call("POST", "/auth/login", { body: { identifier: "+98 912 123 4567", password: DEMO.parent.password } });
  check("parent can log in with phone (+98 form)", r.status === 200 && r.json?.data?.user?.role === "PARENT", `status ${r.status}`);
  const parentCookie = r.cookie;
  r = await call("GET", "/panel/parent/children", { cookie: parentCookie });
  check("parent sees his children", r.status === 200 && Array.isArray(r.json?.data) && r.json.data.length >= 1, `status ${r.status}`);
  r = await call("GET", "/panel/admin/stats", { cookie: parentCookie });
  check("parent is blocked from the admin panel (403)", r.status === 403, `status ${r.status}`);

  // Student: student code + password
  r = await call("POST", "/auth/login", { body: { identifier: DEMO_STUDENT_CODE, password: "wrong-password" } });
  check("student: wrong password gives 401", r.status === 401, `status ${r.status}`);
  r = await call("POST", "/auth/login", { body: { identifier: DEMO_STUDENT_CODE, password: DEMO.student.password } });
  check(
    "student can log in with student code",
    r.status === 200 && r.json?.data?.user?.role === "STUDENT" && r.json?.data?.user?.studentCode === DEMO_STUDENT_CODE && r.json?.data?.user?.phone === null,
    `status ${r.status}`
  );
  const studentCookie = r.cookie;
  r = await call("GET", "/panel/student/overview", { cookie: studentCookie });
  check("student sees his own overview", r.status === 200 && Boolean(r.json?.data?.student?.firstName), `status ${r.status}`);
  r = await call("GET", "/panel/teacher/classes", { cookie: studentCookie });
  check("student is blocked from the teacher panel (403)", r.status === 403, `status ${r.status}`);
  r = await call("GET", "/enrollments", { cookie: studentCookie });
  check("student is blocked from admin data (403)", r.status === 403, `status ${r.status}`);
  r = await call("POST", "/auth/login", { body: { identifier: "1405-9-001", password: DEMO.student.password } });
  check("invalid student code format gives 400", r.status === 400, `status ${r.status}`);
  r = await call("POST", "/auth/login", { body: { identifier: "1405-6-999", password: DEMO.student.password } });
  check("unknown student code gives 401", r.status === 401, `status ${r.status}`);

  r = await call("GET", "/enrollments", { cookie: admin });
  check("admin sees enrollments", r.status === 200 && r.json?.meta?.total >= 1);
  r = await call("GET", "/contact", { cookie: admin });
  check("admin sees contact messages", r.status === 200 && typeof r.json?.data?.unread === "number");
  r = await call("GET", "/news/admin/all?status=DRAFT", { cookie: admin });
  check("admin sees the draft news", r.status === 200 && r.json?.data?.some((n: any) => n.slug === "draft-end-of-term-party"));

  section("Admin: create and edit news (stays a hidden DRAFT)");
  const category = (await call("GET", "/news/categories")).json?.data?.[0]?.id;
  r = await call("POST", "/news", {
    cookie: admin,
    body: {
      title: "خبر آزمایشی تست خودکار", slug: "automated-api-test-draft", summary: "این خبر فقط برای آزمایش API ساخته شده است.",
      content: "متن آزمایشی خبر که بیش از بیست کاراکتر دارد.", author: "تست خودکار", categoryId: category, status: "DRAFT",
    },
  });
  check("admin can create a news item", r.status === 201 || r.status === 409, `status ${r.status}`);
  r = await call("GET", "/news/admin/all?status=DRAFT", { cookie: admin });
  const testNews = r.json?.data?.find((n: any) => n.slug === "automated-api-test-draft");
  check("test news exists", Boolean(testNews));
  if (testNews) {
    r = await call("PUT", `/news/${testNews.id}`, { cookie: admin, body: { author: "تست خودکار (ویرایش‌شده)" } });
    check("admin can edit it", r.status === 200 && r.json?.data?.author.includes("ویرایش"), `status ${r.status}`);
    r = await call("GET", "/news/automated-api-test-draft");
    check("it is still invisible to the public (draft)", r.status === 404);
  }
  r = await call("POST", "/news", { body: { title: "x" } });
  check("creating news without login gives 401", r.status === 401);

  section("Admin: upcoming events (own test event, independent of the seed)");
  {
    const catId = (await call("GET", "/events/categories")).json?.data?.[0]?.id;
    const future = new Date();
    future.setFullYear(future.getFullYear() + 1);
    const futureDate = future.toISOString().slice(0, 10);
    const marker = `رویداد آزمایشی تست خودکار ${Date.now()}`;
    let testEventId: number | undefined;
    try {
      r = await call("POST", "/events", {
        cookie: admin,
        body: { title: marker, description: "این رویداد فقط برای آزمایش خودکار ساخته شده و پاک می‌شود.", eventDate: futureDate, startTime: "10:00", location: "سالن آزمایش", categoryId: catId },
      });
      testEventId = r.json?.data?.id;
      check("admin can create a future test event", r.status === 201 && Boolean(testEventId), `status ${r.status}`);
      // The API allows at most 50 per page. The list is sorted by date, so walk the pages until the test event shows up.
      const yesterday = new Date(Date.now() - 24 * 3600 * 1000).toISOString().slice(0, 10);
      let found = false, allFuture = true, pagesOk = true, page = 1, totalPages = 1, total: number | undefined;
      while (page <= totalPages && page <= 20 && !found) {
        r = await call("GET", `/events?upcoming=true&limit=50&page=${page}`);
        if (r.status !== 200) { pagesOk = false; break; }
        totalPages = r.json?.meta?.totalPages ?? 1;
        total = r.json?.meta?.total;
        for (const e of r.json?.data ?? []) {
          if (e.id === testEventId) found = true;
          if (String(e.eventDate).slice(0, 10) < yesterday) allFuture = false;
        }
        page++;
      }
      check("future test event is in upcoming=true", pagesOk && found, `status ${r.status}, total ${total}, pages read ${page - 1}`);
      check("upcoming=true returns only today or later", pagesOk && allFuture);
    } finally {
      if (testEventId) {
        r = await call("DELETE", `/events/${testEventId}`, { cookie: admin });
        check("test event is deleted (cleanup)", r.status === 200, `status ${r.status}`);
        r = await call("GET", `/events/${testEventId}`);
        check("deleted test event gives 404", r.status === 404, `status ${r.status}`);
      }
    }
  }

  section("Enrollment approval creates the student (real database)");
  // A fresh valid national code for every run (nine digits from the clock + check digit).
  const base9 = String(Date.now() % 1_000_000_000).padStart(9, "0");
  const sum9 = base9.split("").reduce((acc, d, i) => acc + Number(d) * (10 - i), 0);
  const check10 = sum9 % 11 < 2 ? sum9 % 11 : 11 - (sum9 % 11);
  const testNationalCode = base9 + check10;
  r = await call("POST", "/enrollments", {
    body: {
      firstName: "تست", lastName: "تأیید", nationalCode: testNationalCode, birthDate: "2018-05-10", gradeLevel: 1,
      fatherName: "پدر تست", parentPhone: "09120000000", address: "تهران، آدرس آزمایشی برای تست تأیید خودکار",
      notes: "AUTOMATIC API TEST - approved by npm run api:test (a test student was created)",
    },
  });
  check("a new enrollment request is saved", r.status === 201 && r.json?.data?.id > 0, `status ${r.status}`);
  const enrollmentId = r.json?.data?.id;
  const studentsBefore = (await call("GET", "/panel/admin/stats", { cookie: admin })).json?.data?.students;
  r = await call("PATCH", `/enrollments/${enrollmentId}/status`, { cookie: admin, body: { status: "APPROVED" } });
  const approval = r.json?.data?.approval;
  check("admin approves: 200 and the success message", r.status === 200 && r.json?.data?.status === "APPROVED" && /حساب دانش‌آموز ایجاد شد/.test(r.json?.message ?? ""), `status ${r.status} ${r.json?.message ?? ""}`);
  check("a student code like 1405-1-001 is returned", /^\d{4}-1-\d{3}$/.test(approval?.student?.studentCode ?? ""), approval?.student?.studentCode);
  check("a one-time temporary password is returned", typeof approval?.credentials?.temporaryPassword === "string");
  r = await call("GET", "/panel/admin/stats", { cookie: admin });
  check("the number of students went up by exactly one", r.json?.data?.students === studentsBefore + 1, `${studentsBefore} -> ${r.json?.data?.students}`);
  r = await call("POST", "/auth/login", { body: { identifier: approval?.student?.studentCode ?? "1405-1-000", password: approval?.credentials?.temporaryPassword ?? "x" } });
  check("the NEW student can log in with his student code + temporary password", r.status === 200 && r.json?.data?.user?.role === "STUDENT" && r.json?.data?.user?.studentCode === approval?.student?.studentCode, `status ${r.status}`);
  check("... and the answer says he must change the temporary password", r.json?.data?.user?.mustChangePassword === true);
  const newStudentCookie = r.cookie;
  r = await call("GET", "/auth/me", { cookie: newStudentCookie });
  check("/auth/me works (so F5 keeps the session)", r.status === 200 && r.json?.data?.user?.mustChangePassword === true);
  r = await call("GET", "/panel/student/overview", { cookie: newStudentCookie });
  check("his panel is blocked until he changes the password (403 PASSWORD_CHANGE_REQUIRED)", r.status === 403 && r.json?.code === "PASSWORD_CHANGE_REQUIRED", `status ${r.status}`);
  const tempPw = approval?.credentials?.temporaryPassword ?? "x";
  const ownPw = "MyOwn-Pass9";
  r = await call("POST", "/auth/change-password", { body: { currentPassword: tempPw, newPassword: ownPw, confirmPassword: ownPw } });
  check("change-password without login gives 401", r.status === 401);
  r = await call("POST", "/auth/change-password", { cookie: newStudentCookie, body: { currentPassword: "wrong-Pass1", newPassword: ownPw, confirmPassword: ownPw } });
  check("wrong current password gives 400", r.status === 400, `status ${r.status}`);
  r = await call("POST", "/auth/change-password", { cookie: newStudentCookie, body: { currentPassword: tempPw, newPassword: "short1", confirmPassword: "short1" } });
  check("weak new password gives 400", r.status === 400, `status ${r.status}`);
  r = await call("POST", "/auth/change-password", { cookie: newStudentCookie, body: { currentPassword: tempPw, newPassword: ownPw, confirmPassword: ownPw } });
  check("correct change gives 200, a new cookie and mustChangePassword = false", r.status === 200 && Boolean(r.cookie) && r.json?.data?.user?.mustChangePassword === false, `status ${r.status}`);
  const ownCookie = r.cookie;
  r = await call("GET", "/auth/me", { cookie: newStudentCookie });
  check("the old login token no longer works (401)", r.status === 401, `status ${r.status}`);
  r = await call("POST", "/auth/login", { body: { identifier: approval?.student?.studentCode ?? "1405-1-000", password: tempPw } });
  check("the temporary password is rejected now (401)", r.status === 401, `status ${r.status}`);
  r = await call("POST", "/auth/login", { body: { identifier: approval?.student?.studentCode ?? "1405-1-000", password: ownPw } });
  check("the new password works", r.status === 200 && r.json?.data?.user?.mustChangePassword === false, `status ${r.status}`);
  const newStudentOwn = r.cookie ?? ownCookie;
  r = await call("GET", "/panel/student/overview", { cookie: newStudentOwn });
  check("... and now he sees his own (still empty) panel", r.status === 200 && r.json?.data?.student?.firstName === "تست", `status ${r.status}`);
  r = await call("GET", "/enrollments", { cookie: newStudentOwn });
  check("... but still not the admin data (403)", r.status === 403, `status ${r.status}`);
  const parentCred = approval?.parentCredentials;
  check("the approval also found/created the parent and linked him", Boolean(approval?.parent?.phone), JSON.stringify(approval?.parent));
  if (parentCred) {
    r = await call("POST", "/auth/login", { body: { identifier: parentCred.phone, password: parentCred.temporaryPassword } });
    check("NEW parent logs in with phone + temporary password and must change it", r.status === 200 && r.json?.data?.user?.role === "PARENT" && r.json?.data?.user?.mustChangePassword === true, `status ${r.status}`);
    const pc = r.cookie;
    r = await call("GET", "/panel/parent/children", { cookie: pc });
    check("parent panel is blocked until the change (403)", r.status === 403 && r.json?.code === "PASSWORD_CHANGE_REQUIRED", `status ${r.status}`);
    r = await call("POST", "/auth/change-password", { cookie: pc, body: { currentPassword: parentCred.temporaryPassword, newPassword: "Parent-New7", confirmPassword: "Parent-New7" } });
    check("parent changes the password", r.status === 200, `status ${r.status}`);
    r = await call("GET", "/panel/parent/children", { cookie: r.cookie });
    check("then sees his children list (200)", r.status === 200 && r.json?.data?.length >= 1, `status ${r.status}`);
  } else {
    console.log("  (this parent phone already had an account from an earlier run: no new password is created, which is correct)");
  }
  r = await call("PATCH", `/enrollments/${enrollmentId}/status`, { cookie: admin, body: { status: "APPROVED" } });
  check("approving the same request again: 200 + alreadyApproved, no new password", r.status === 200 && r.json?.data?.approval?.alreadyApproved === true && r.json?.data?.approval?.credentials === null, `status ${r.status}`);
  r = await call("GET", "/panel/admin/stats", { cookie: admin });
  check("... and still exactly one new student", r.json?.data?.students === studentsBefore + 1);
  r = await call("PATCH", `/enrollments/${enrollmentId}/status`, { cookie: admin, body: { status: "REJECTED" } });
  check("an approved request cannot be turned back to REJECTED (409)", r.status === 409, `status ${r.status}`);
  r = await call("GET", "/enrollments?limit=50", { cookie: admin });
  check("the admin list shows the student code of the approved request", r.json?.data?.some((e: any) => e.id === enrollmentId && e.student?.studentCode === approval?.student?.studentCode));

  section("Staff accounts and permissions (real database)");
  // A fresh mobile number for every run. The account stays behind (inactive at the end), like the other test rows.
  // If a step fails, the steps that depend on it are SKIPPED (shown as "skipped"), so one problem never creates more test accounts or more failed logins.
  const staffPhone = `0919${String(Date.now() % 10_000_000).padStart(7, "0")}`;
  r = await call("POST", "/panel/admin/staff", {
    cookie: admin,
    body: { firstName: "تست", lastName: "کادر", phone: staffPhone, position: "مسئول دفتر (تست خودکار)", role: "STAFF", permissions: ["MESSAGES_VIEW"] },
  });
  const staffCreated = r.status === 201 && r.json?.data?.credentials?.phone === staffPhone && typeof r.json?.data?.credentials?.temporaryPassword === "string";
  check("admin creates a staff account (201)", staffCreated, `status ${r.status} ${r.json?.message ?? ""} ${JSON.stringify(r.json?.errors ?? "")}`);
  const staffPw: string = r.json?.data?.credentials?.temporaryPassword ?? "";
  const staffUserId: number | undefined = r.json?.data?.user?.userId;

  if (!staffCreated || !staffUserId) {
    skip("all the staff checks (password, login, permissions, homepage rights)", "the account was not created; nothing more is created or tried");
  } else {
    check("the temporary password is shown once; no hash in the answer", staffPw.length === 10 && !/passwordHash|\$2[aby]\$/.test(JSON.stringify(r.json)));
    r = await call("POST", "/panel/admin/staff", { cookie: admin, body: { firstName: "تست", lastName: "کادر", phone: staffPhone, position: "تکراری", role: "STAFF" } });
    check("the same mobile number again is refused (409)", r.status === 409, `status ${r.status}`);

    r = await call("POST", "/auth/login", { body: { identifier: staffPhone, password: staffPw } });
    const loggedIn = r.status === 200 && r.json?.data?.user?.role === "STAFF" && r.json?.data?.user?.mustChangePassword === true && Boolean(r.cookie);
    check("staff logs in with phone + temporary password and must change it", loggedIn, `status ${r.status}`);
    if (r.status === 429) console.log("  ! the login rate limit is reached (10 failed logins per 15 minutes). It is NOT bypassed: wait 15 minutes or restart the server, then run again.");
    let staff = r.cookie as string;

    if (!loggedIn) {
      skip("password change, permission and homepage checks", "staff login failed, so there is no session to test");
    } else {
      r = await call("GET", "/contact", { cookie: staff });
      check("before the change he can use nothing (403 PASSWORD_CHANGE_REQUIRED)", r.status === 403 && r.json?.code === "PASSWORD_CHANGE_REQUIRED", `status ${r.status}`);
      r = await call("POST", "/auth/change-password", { cookie: staff, body: { currentPassword: staffPw, newPassword: "Staff-New77", confirmPassword: "Staff-New77" } });
      const changed = r.status === 200;
      check("he changes the password", changed, `status ${r.status}`);

      if (!changed) {
        skip("new-password login and permission checks", "the password change failed");
      } else {
        r = await call("POST", "/auth/login", { body: { identifier: staffPhone, password: staffPw } });
        check("the temporary password no longer works (401)", r.status === 401, `status ${r.status}`);
        r = await call("POST", "/auth/login", { body: { identifier: staffPhone, password: "Staff-New77" } });
        const sessionOk = r.status === 200 && r.json?.data?.user?.mustChangePassword === false && Boolean(r.cookie);
        check("the new password works", sessionOk, `status ${r.status}`);
        if (r.status === 429) console.log("  ! the login rate limit is reached. It is NOT bypassed: wait 15 minutes or restart the server, then run again.");

        if (!sessionOk) {
          skip("permission and homepage checks", "login with the new password failed");
        } else {
          staff = r.cookie as string;
          r = await call("GET", "/contact", { cookie: staff });
          check("staff with only MESSAGES_VIEW can read the messages (200)", r.status === 200, `status ${r.status}`);
          r = await call("GET", "/enrollments", { cookie: staff });
          check("... cannot see enrollments (403)", r.status === 403, `status ${r.status}`);
          r = await call("GET", "/panel/admin/staff", { cookie: staff });
          check("... cannot open staff management (403)", r.status === 403, `status ${r.status}`);
          r = await call("POST", "/panel/admin/staff", { cookie: staff, body: { firstName: "الف", lastName: "ب", phone: "09191111111", position: "هک", role: "STAFF" } });
          check("... cannot create a staff account by calling the API directly (403)", r.status === 403, `status ${r.status}`);
          r = await call("PATCH", `/panel/admin/staff/${staffUserId}/permissions`, { cookie: staff, body: { permissions: ["STAFF_EDIT"] } });
          check("... cannot give himself permissions (403)", r.status === 403, `status ${r.status}`);
          r = await call("PATCH", "/auth/profile", { cookie: staff, body: { role: "ADMIN", permissions: ["STAFF_EDIT"], isActive: true } });
          check("... cannot change role / permissions / active through his profile (400)", r.status === 400, `status ${r.status}`);

          await homepageChecks(admin, staff, staffUserId);
        }
      }
    }

    r = await call("PATCH", `/panel/admin/staff/${staffUserId}/status`, { cookie: admin, body: { isActive: false } });
    check("admin deactivates the account", r.status === 200 && r.json?.data?.isActive === false, `status ${r.status}`);
    if (loggedIn) {
      r = await call("GET", "/contact", { cookie: staff });
      check("his open session stops working at once (401)", r.status === 401, `status ${r.status}`);
      r = await call("POST", "/auth/login", { body: { identifier: staffPhone, password: "Staff-New77" } });
      check("a deactivated user cannot log in (401)", r.status === 401, `status ${r.status}`);
    }
  }

  r = await call("POST", "/auth/logout", { cookie: admin });
  check("logout works", r.status === 200);

  console.log(`\n${failed === 0 ? "ALL GOOD" : "SOME CHECKS FAILED"}:  ${passed} passed, ${failed} failed${skipped ? `, ${skipped} skipped (a step they depend on failed)` : ""}.`);
  if (failed > 0) console.log("Copy the lines marked ✘ and send them to me.");
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error("Test crashed:", e);
  process.exit(1);
});
