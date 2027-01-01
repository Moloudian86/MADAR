/** Subscriptions and contract features of schools (real database, real HTTP). */
import { boot, check, finish, loginOwner, schoolBody, section } from "./testkit";

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

(async () => {
  const ctx = await boot();
  const { db, call } = ctx;
  const cookie = await loginOwner(ctx);
  const c = { cookie };
  let r: any;
  const mk = async (name: string) => (await call("POST", "/schools", schoolBody({ name }), c)).json.data;
  const s1 = await mk("مدرسهٔ یکم"), s2 = await mk("مدرسهٔ دوم");
  const events = () => db.activityLog.count();

  section("A. Subscription: create, read, change");
  r = await call("GET", `/schools/${s1.id}/subscription`, undefined, c); check("a school starts with no subscription (null)", r.status === 200 && r.json.data === null);
  r = await call("PUT", `/schools/${s1.id}/subscription`, { status: "TRIAL", planName: "آزمایشی", startsAt: day(-5), endsAt: day(20), notes: "ماه اول" }, c);
  check("PUT creates it (200)", r.status === 200 && r.json.data.status === "TRIAL" && r.json.data.planName === "آزمایشی" && r.json.data.daysLeft === 20 && r.json.data.endingSoon === true, r.text.slice(0, 200));
  check("dates travel as plain days (YYYY-MM-DD)", r.json.data.startsAt === day(-5) && r.json.data.endsAt === day(20));
  check("one SUBSCRIPTION_CHANGED event with before = null", (await events()) === 3 && (await db.activityLog.findFirst({ orderBy: { id: "desc" } })).details.before === null);
  r = await call("GET", `/schools/${s1.id}`, undefined, c); check("the school answer carries the subscription", r.json.data.subscription.status === "TRIAL");
  r = await call("PUT", `/schools/${s1.id}/subscription`, { status: "TRIAL", planName: "آزمایشی", startsAt: day(-5), endsAt: day(20), notes: "ماه اول" }, c);
  check("the same values again: nothing changes, nothing is logged", r.status === 200 && (await events()) === 3);
  r = await call("PUT", `/schools/${s1.id}/subscription`, { status: "ACTIVE", planName: "سالانه", startsAt: day(-5), endsAt: day(360) }, c);
  check("changing it works, notes cleared", r.status === 200 && r.json.data.status === "ACTIVE" && r.json.data.notes === null && r.json.data.endingSoon === false);
  const last = await db.activityLog.findFirst({ orderBy: { id: "desc" } });
  check("the event has before and after", last.action === "SUBSCRIPTION_CHANGED" && last.details.before.status === "TRIAL" && last.details.after.status === "ACTIVE");
  check("still only ONE subscription row for the school", (await db.schoolSubscription.count({ where: { schoolId: s1.id } })) === 1);

  section("B. Validation");
  const base = { status: "ACTIVE", startsAt: day(0), endsAt: day(10) };
  const bad: [string, any][] = [
    ["end before start", { ...base, endsAt: day(-1) }], ["bad format", { ...base, startsAt: "1405/01/01" }], ["impossible date", { ...base, endsAt: "2026-02-30" }], ["date with time", { ...base, endsAt: day(3) + "T10:00:00Z" }],
    ["unknown status", { ...base, status: "FREE" }], ["status missing", { startsAt: day(0), endsAt: day(1) }], ["dates missing", { status: "ACTIVE" }], ["unknown field", { ...base, price: 5 }], ["plan too long", { ...base, planName: "x".repeat(101) }], ["notes too long", { ...base, notes: "x".repeat(501) }],
  ];
  for (const [label, body] of bad) { r = await call("PUT", `/schools/${s2.id}/subscription`, body, c); check(`invalid: ${label} -> 400`, r.status === 400); }
  check("nothing invalid was stored", (await db.schoolSubscription.count({ where: { schoolId: s2.id } })) === 0);
  r = await call("PUT", `/schools/${s2.id}/subscription`, { ...base, endsAt: day(0) }, c); check("a one-day subscription (start = end) is valid", r.status === 200);
  r = await call("PUT", "/schools/99999/subscription", base, c); check("a missing school -> 404", r.status === 404);

  section("C. What the contract really is today (effective status)");
  r = await call("PUT", `/schools/${s2.id}/subscription`, { status: "ACTIVE", startsAt: day(-400), endsAt: day(-2) }, c);
  check("an ACTIVE subscription whose last day has passed is EXPIRED today", r.json.data.status === "ACTIVE" && r.json.data.effectiveStatus === "EXPIRED" && r.json.data.daysLeft === -2 && r.json.data.endingSoon === false);
  r = await call("PUT", `/schools/${s2.id}/subscription`, { status: "CANCELLED", startsAt: day(-10), endsAt: day(10) }, c);
  check("CANCELLED stays cancelled and never counts as ending soon", r.json.data.effectiveStatus === "CANCELLED" && r.json.data.endingSoon === false);
  r = await call("PUT", `/schools/${s2.id}/subscription`, { status: "ACTIVE", startsAt: day(-10), endsAt: day(31) }, c); check("31 days left is not 'ending soon'", r.json.data.endingSoon === false);
  r = await call("PUT", `/schools/${s2.id}/subscription`, { status: "ACTIVE", startsAt: day(-10), endsAt: day(30) }, c); check("30 days left is 'ending soon'", r.json.data.endingSoon === true);
  r = await call("GET", "/schools?subscription=ENDING_SOON", undefined, c); check("list filter ENDING_SOON finds both ending-soon schools", r.json.meta.total === 1 && r.json.data[0].id === s2.id);
  r = await call("GET", "/schools?subscription=ACTIVE", undefined, c); check("list filter ACTIVE (still running)", r.json.meta.total === 2);
  r = await call("GET", "/schools?subscription=TRIAL", undefined, c); check("list filter TRIAL", r.json.meta.total === 0);
  r = await call("PUT", `/schools/${s2.id}/subscription`, { status: "ACTIVE", startsAt: day(-400), endsAt: day(-2) }, c);
  r = await call("GET", "/schools?subscription=EXPIRED", undefined, c); check("list filter EXPIRED includes a lapsed ACTIVE one", r.json.meta.total === 1 && r.json.data[0].id === s2.id);
  r = await call("GET", "/schools?subscription=ACTIVE", undefined, c); check("... and ACTIVE no longer includes it", r.json.meta.total === 1 && r.json.data[0].id === s1.id);
  r = await call("GET", "/schools?subscription=NONE", undefined, c); check("list filter NONE", r.json.meta.total === 0);

  section("D. Features: the real modules of MADAR School");
  r = await call("GET", "/catalog/modules", undefined, c);
  const cat = r.json.data;
  check("the catalogue has the 20 real module keys", r.status === 200 && cat.length === 20 && ["people", "classes", "grades", "onlineSessions", "videoLibrary", "homework", "attendance", "reportCard"].every((k) => cat.some((m: any) => m.key === k)));
  r = await call("GET", `/schools/${s1.id}/features`, undefined, c);
  const total = cat.reduce((n: number, m: any) => n + m.roles.length, 0);
  check("a new school has everything enabled", r.status === 200 && r.json.data.summary.enabledPairs === total && r.json.data.summary.totalPairs === total && r.json.data.summary.disabledPairs === 0 && r.json.data.modules.length === 20);
  check("each module lists exactly its roles (grades: TEACHER, STUDENT, PARENT)", r.json.data.modules.find((m: any) => m.key === "grades").roles.map((x: any) => x.role).join() === "TEACHER,STUDENT,PARENT");
  const ev0 = await events();
  r = await call("PUT", `/schools/${s1.id}/features`, { changes: [{ moduleKey: "onlineSessions", role: "STUDENT", enabled: false }, { moduleKey: "onlineSessions", role: "PARENT", enabled: false }, { moduleKey: "grades", role: "TEACHER", enabled: false }] }, c);
  check("disable three (module, role) pairs -> 200, changed = 3", r.status === 200 && r.json.data.changed === 3 && r.json.data.summary.disabledPairs === 3 && r.json.data.summary.enabledPairs === total - 3);
  check("only those pairs are off, the same module for other roles stays on", r.json.data.modules.find((m: any) => m.key === "onlineSessions").roles.filter((x: any) => !x.enabled).map((x: any) => x.role).join() === "STUDENT,PARENT" && r.json.data.modules.find((m: any) => m.key === "onlineSessions").roles.find((x: any) => x.role === "TEACHER").enabled === true);
  check("exactly one FEATURES_CHANGED event with the 3 changes", (await events()) === ev0 + 1 && (await db.activityLog.findFirst({ orderBy: { id: "desc" } })).details.changes.length === 3);
  check("stored as 3 'disabled' rows (no row = included)", (await db.schoolDisabledFeature.count({ where: { schoolId: s1.id } })) === 3);
  r = await call("PUT", `/schools/${s1.id}/features`, { changes: [{ moduleKey: "onlineSessions", role: "STUDENT", enabled: false }] }, c);
  check("disabling what is already disabled changes nothing and logs nothing", r.json.data.changed === 0 && (await events()) === ev0 + 1);
  r = await call("PUT", `/schools/${s1.id}/features`, { changes: [{ moduleKey: "onlineSessions", role: "STUDENT", enabled: true }, { moduleKey: "videoLibrary", role: "ADMIN", enabled: true }] }, c);
  check("re-enabling removes the row; enabling something already on is ignored", r.json.data.changed === 1 && r.json.data.summary.disabledPairs === 2);
  r = await call("GET", `/schools/${s2.id}/features`, undefined, c); check("another school is not affected", r.json.data.summary.disabledPairs === 0);
  r = await call("PUT", `/schools/${s1.id}/features`, { changes: ["grades", "attendance"].flatMap((k) => ["TEACHER", "STUDENT", "PARENT"].map((role) => ({ moduleKey: k, role, enabled: false }))) }, c);
  check("a whole module off: it is listed as fully disabled", r.json.data.summary.fullyDisabledModules.includes("grades") && r.json.data.summary.fullyDisabledModules.includes("attendance"));

  section("E. Features: only real keys and real roles");
  const before = await db.schoolDisabledFeature.count();
  const badF: [string, any][] = [
    ["invented module", { changes: [{ moduleKey: "billing", role: "ADMIN", enabled: false }] }], ["role the module does not have (grades / ADMIN)", { changes: [{ moduleKey: "grades", role: "ADMIN", enabled: false }] }],
    ["unknown role", { changes: [{ moduleKey: "grades", role: "OWNER", enabled: false }] }], ["duplicate pair", { changes: [{ moduleKey: "news", role: "ADMIN", enabled: false }, { moduleKey: "news", role: "ADMIN", enabled: true }] }],
    ["empty list", { changes: [] }], ["no changes key", {}], ["enabled not boolean", { changes: [{ moduleKey: "news", role: "ADMIN", enabled: "no" }] }], ["extra field", { changes: [{ moduleKey: "news", role: "ADMIN", enabled: false, price: 1 }] }],
    ["one good + one bad (all or nothing)", { changes: [{ moduleKey: "news", role: "ADMIN", enabled: false }, { moduleKey: "nope", role: "ADMIN", enabled: false }] }],
  ];
  for (const [label, body] of badF) { r = await call("PUT", `/schools/${s2.id}/features`, body, c); check(`invalid: ${label} -> 400`, r.status === 400); }
  check("nothing from the invalid requests was stored", (await db.schoolDisabledFeature.count()) === before);
  r = await call("PUT", `/schools/${s2.id}/features`, { changes: [{ moduleKey: "billing", role: "ADMIN", enabled: false }] }, c); check("the error says which key is unknown (UNKNOWN_MODULE)", r.json.code === "UNKNOWN_MODULE");
  r = await call("PUT", "/schools/99999/features", { changes: [{ moduleKey: "news", role: "ADMIN", enabled: false }] }, c); check("missing school -> 404", r.status === 404);

  section("F. Deleting a school is impossible, so its contract cannot vanish");
  r = await call("DELETE", `/schools/${s1.id}/features`, undefined, c); check("no delete route for features (404)", r.status === 404);
  await finish(ctx);
})().catch((e) => { console.error(e); process.exit(1); });
