/** Registering, listing, editing and changing the status of schools (real database, real HTTP). */
import { boot, check, finish, loginOwner, schoolBody, section } from "./testkit";

(async () => {
  const ctx = await boot();
  const { db, call } = ctx;
  const cookie = await loginOwner(ctx);
  const c = { cookie };
  let r: any;

  section("A. Register a school");
  r = await call("POST", "/schools", schoolBody({ shortName: "نمونه", schoolType: "دبستان پسرانه", email: "Info@School.IR", address: "تهران", city: "تهران", contactPhone: "۰۹۱۲۱۲۳۴۵۶۷", notes: "یادداشت" }), c);
  const s1 = r.json?.data;
  check("POST /schools -> 201", r.status === 201 && s1.id > 0, r.text.slice(0, 200));
  check("a new school is PENDING with no installation id, no versions, no subscription", s1.status === "PENDING" && s1.installationId === null && s1.productVersion === null && s1.schemaVersion === null && s1.subscription === null);
  check("email is lower-cased and Persian digits of the phone are converted", s1.email === "info@school.ir" && s1.contactPhone === "09121234567");
  r = await call("POST", "/schools", schoolBody({ name: "مدرسه دوم", shortName: "", schoolType: "  ", email: "", city: "" }), c);
  check("empty optional fields are stored as null", r.status === 201 && r.json.data.shortName === null && r.json.data.schoolType === null && r.json.data.email === null && r.json.data.city === null);
  const s2 = r.json.data;
  check("registering a school made no other rows (no subscription, no features, no codes)", (await db.schoolSubscription.count()) === 0 && (await db.schoolDisabledFeature.count()) === 0 && (await db.activationCode.count()) === 0);

  section("B. Validation");
  const bad: [string, any][] = [
    ["name missing", { phone: "02112345678", contactName: "مسئول" }], ["name too short", schoolBody({ name: "x" })], ["name too long", schoolBody({ name: "x".repeat(151) })],
    ["phone missing", { name: "مدرسه", contactName: "مسئول" }], ["phone with letters", schoolBody({ phone: "abc" })], ["contact name missing", { name: "مدرسه", phone: "02112345678" }],
    ["bad email", schoolBody({ email: "not-an-email" })], ["bad contact email", schoolBody({ contactEmail: "x@" })], ["notes too long", schoolBody({ notes: "x".repeat(2001) })],
    ["status in the body", schoolBody({ status: "ACTIVE" })], ["installationId in the body", schoolBody({ installationId: "abc" })], ["productVersion in the body", schoolBody({ productVersion: "9.9.9" })], ["unknown field", schoolBody({ foo: 1 })], ["name is a number", schoolBody({ name: 5 })],
  ];
  for (const [label, body] of bad) { r = await call("POST", "/schools", body, c); check(`POST invalid: ${label} -> 400`, r.status === 400); }
  check("nothing invalid was stored (2 schools)", (await db.school.count()) === 2);
  r = await call("POST", "/schools", schoolBody({ phone: "" }), c); check("errors list the field names in Persian", r.status === 400 && r.json.errors?.some((e: any) => e.field === "phone" && /\p{Script=Arabic}/u.test(e.message)));

  section("C. Read");
  r = await call("GET", `/schools/${s1.id}`, undefined, c);
  check("GET /schools/:id -> 200 with the data", r.status === 200 && r.json.data.name === "دبستان نمونه" && r.json.data.disabledFeatureCount === 0 && r.json.data.activationCodeCount === 0);
  for (const id of ["99999", "abc", "-1", "0", "1.5"]) { r = await call("GET", `/schools/${id}`, undefined, c); check(`GET /schools/${id} -> ${id === "99999" ? 404 : 400}`, r.status === (id === "99999" ? 404 : 400)); }
  r = await call("GET", "/schools/99999/features", undefined, c); check("sub-resources of a missing school -> 404", r.status === 404);

  section("D. Edit (only what the owner may edit)");
  const logsBefore = await db.activityLog.count();
  r = await call("PUT", `/schools/${s1.id}`, { name: "دبستان نمونهٔ ویرایش‌شده", phone: "02188887777" }, c);
  check("PUT /schools/:id -> 200 and saved", r.status === 200 && r.json.data.name === "دبستان نمونهٔ ویرایش‌شده" && r.json.data.phone === "02188887777" && r.json.data.city === "تهران");
  check("exactly one SCHOOL_UPDATED event, with before/after of the changed fields only", (await db.activityLog.count()) === logsBefore + 1 && (await db.activityLog.findFirst({ orderBy: { id: "desc" } })).action === "SCHOOL_UPDATED");
  const last = await db.activityLog.findFirst({ orderBy: { id: "desc" } });
  check("... and it names only the changed fields", Object.keys(last.details.changed).sort().join() === "name,phone" && last.details.changed.phone.from === "02112345678" && last.details.changed.phone.to === "02188887777");
  r = await call("PUT", `/schools/${s1.id}`, { name: "دبستان نمونهٔ ویرایش‌شده" }, c);
  check("saving the same values again changes nothing and logs nothing", r.status === 200 && (await db.activityLog.count()) === logsBefore + 1);
  r = await call("PUT", `/schools/${s1.id}`, { city: "" }, c); check("a field can be cleared with empty text", r.status === 200 && r.json.data.city === null);
  for (const [label, body] of [["status", { status: "ACTIVE" }], ["installationId", { installationId: "x" }], ["schemaVersion", { schemaVersion: "x" }], ["id", { id: 5 }], ["createdAt", { createdAt: "2020-01-01" }]] as const) { r = await call("PUT", `/schools/${s1.id}`, body, c); check(`PUT cannot set ${label} (400)`, r.status === 400); }
  r = await call("PUT", `/schools/${s1.id}`, { name: "x" }, c); check("PUT validates too (400)", r.status === 400);
  r = await call("PUT", "/schools/99999", { name: "مدرسه" }, c); check("PUT on a missing school -> 404", r.status === 404);
  const afterEdit = (await db.school.findUnique({ where: { id: s1.id } }));
  check("status / installation id were not touched by editing", afterEdit.status === "PENDING" && afterEdit.installationId === null);

  section("E. Status: activate, suspend, deactivate");
  r = await call("PATCH", `/schools/${s1.id}/status`, { status: "ACTIVE" }, c); check("PENDING -> ACTIVE", r.status === 200 && r.json.data.status === "ACTIVE");
  r = await call("PATCH", `/schools/${s1.id}/status`, { status: "ACTIVE" }, c); check("the same status again -> 409", r.status === 409);
  r = await call("PATCH", `/schools/${s1.id}/status`, { status: "SUSPENDED", reason: "پرداخت نشده" }, c); check("ACTIVE -> SUSPENDED with a reason", r.status === 200 && r.json.data.status === "SUSPENDED");
  const st = await db.activityLog.findFirst({ where: { action: "SCHOOL_STATUS_CHANGED" }, orderBy: { id: "desc" } });
  check("the event records from / to / reason", st.details.from === "ACTIVE" && st.details.to === "SUSPENDED" && st.details.reason === "پرداخت نشده");
  r = await call("PATCH", `/schools/${s1.id}/status`, { status: "INACTIVE" }, c); check("SUSPENDED -> INACTIVE", r.status === 200 && r.json.data.status === "INACTIVE");
  r = await call("PATCH", `/schools/${s1.id}/status`, { status: "ACTIVE" }, c); check("INACTIVE -> ACTIVE (reactivate) is allowed", r.status === 200);
  for (const body of [{ status: "DELETED" }, {}, { status: "ACTIVE", extra: 1 }, { status: "active" }]) { r = await call("PATCH", `/schools/${s1.id}/status`, body, c); check(`status ${JSON.stringify(body)} -> 400`, r.status === 400); }
  r = await call("PATCH", "/schools/99999/status", { status: "ACTIVE" }, c); check("status of a missing school -> 404", r.status === 404);
  r = await call("DELETE", `/schools/${s1.id}`, undefined, c); check("there is no way to delete a school (404)", r.status === 404 && (await db.school.count()) === 2);

  section("F. List, search, filter, pages");
  for (let i = 1; i <= 25; i++) await db.school.create({ data: { name: `مدرسهٔ شمارهٔ ${i}`, phone: "021000000" + i, contactName: "مسئول " + i, city: i % 2 ? "اصفهان" : "شیراز", status: i % 5 === 0 ? "ACTIVE" : "PENDING" } });
  r = await call("GET", "/schools", undefined, c); check("default page: 20 items of 27, newest first", r.status === 200 && r.json.data.length === 20 && r.json.meta.total === 27 && r.json.meta.totalPages === 2);
  check("newest first", r.json.data[0].createdAt >= r.json.data[1].createdAt);
  r = await call("GET", "/schools?page=2", undefined, c); check("page 2 has the other 7", r.json.data.length === 7);
  r = await call("GET", "/schools?limit=5&page=2", undefined, c); check("limit works", r.json.data.length === 5 && r.json.meta.limit === 5);
  for (const q of ["limit=101", "limit=0", "page=0", "page=abc"]) { r = await call("GET", `/schools?${q}`, undefined, c); check(`bad paging "${q}" -> 400`, r.status === 400); }
  r = await call("GET", "/schools?search=" + encodeURIComponent("اصفهان"), undefined, c); check("search by city", r.json.meta.total === 13);
  r = await call("GET", "/schools?search=" + encodeURIComponent("نمونهٔ ویرایش"), undefined, c); check("search by name", r.json.meta.total === 1 && r.json.data[0].id === s1.id);
  r = await call("GET", "/schools?search=" + encodeURIComponent("مسئول 7"), undefined, c); check("search by contact name", r.json.meta.total >= 1);
  r = await call("GET", "/schools?search=" + encodeURIComponent("%"), undefined, c); check("a % in the search is just text (no match, no error)", r.status === 200 && r.json.meta.total === 0);
  r = await call("GET", "/schools?status=ACTIVE", undefined, c); check("filter by status", r.json.meta.total === 6 && r.json.data.every((x: any) => x.status === "ACTIVE"));
  r = await call("GET", "/schools?status=PENDING&search=" + encodeURIComponent("شیراز"), undefined, c); check("status + search together", r.json.meta.total === 10 && r.json.data.every((x: any) => x.status === "PENDING"));
  r = await call("GET", "/schools?status=WRONG", undefined, c); check("unknown status filter -> 400", r.status === 400);
  r = await call("GET", "/schools?subscription=NONE", undefined, c); check("filter: no subscription", r.json.meta.total === 27);
  r = await call("GET", "/schools?search=" + encodeURIComponent("' OR 1=1 --"), undefined, c); check("SQL text in the search is harmless", r.status === 200 && r.json.meta.total === 0);

  section("G. Only the owner's own data is exposed");
  r = await call("GET", `/schools/${s2.id}`, undefined, c);
  check("the school answer has no fields of a school's own data (students, parents, grades...)", !/student|parent|grade|password|teacher/i.test(Object.keys(r.json.data).join(",")));
  await finish(ctx);
})().catch((e) => { console.error(e); process.exit(1); });
