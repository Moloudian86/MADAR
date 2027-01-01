/** The activity log and the dashboard (real database, real HTTP). */
import { boot, check, finish, loginOwner, schoolBody, section } from "./testkit";

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

(async () => {
  const ctx = await boot();
  const { db, call, mods } = ctx;
  const cookie = await loginOwner(ctx);
  const c = { cookie };
  let r: any;

  section("A. An empty database: real zeros and empty lists (no invented numbers)");
  r = await call("GET", "/dashboard", undefined, c);
  check("dashboard of an empty database", r.status === 200 && JSON.stringify(r.json.data.schools) === JSON.stringify({ total: 0, active: 0, pending: 0, suspended: 0, inactive: 0 }) && r.json.data.subscriptions.endingSoonCount === 0 && r.json.data.subscriptions.expiredCount === 0 && r.json.data.subscriptions.endingSoon.length === 0 && r.json.data.recentActivity.length === 0, r.text.slice(0, 300));
  r = await call("GET", "/activity", undefined, c); check("the log is empty", r.status === 200 && r.json.data.length === 0 && r.json.meta.total === 0);

  section("B. Every kind of management action is recorded");
  const a = (await call("POST", "/schools", schoolBody({ name: "مدرسهٔ الف" }), c)).json.data;
  const b = (await call("POST", "/schools", schoolBody({ name: "مدرسهٔ ب" }), c)).json.data;
  const d = (await call("POST", "/schools", schoolBody({ name: "مدرسهٔ د" }), c)).json.data;
  await call("PUT", `/schools/${a.id}`, { city: "مشهد" }, c);
  await call("PATCH", `/schools/${a.id}/status`, { status: "ACTIVE" }, c);
  const code = (await call("POST", `/schools/${a.id}/activation-codes`, {}, c)).json.data;
  await call("POST", `/activation-codes/${code.id}/revoke`, {}, c);
  await call("PUT", `/schools/${a.id}/features`, { changes: [{ moduleKey: "grades", role: "STUDENT", enabled: false }] }, c);
  await call("PUT", `/schools/${a.id}/subscription`, { status: "ACTIVE", startsAt: day(-1), endsAt: day(10) }, c);
  r = await call("GET", "/activity?limit=100", undefined, c);
  const actions = r.json.data.map((x: any) => x.action);
  for (const k of ["SCHOOL_CREATED", "SCHOOL_UPDATED", "SCHOOL_STATUS_CHANGED", "ACTIVATION_CODE_CREATED", "ACTIVATION_CODE_REVOKED", "FEATURES_CHANGED", "SUBSCRIPTION_CHANGED"]) check(`${k} was recorded`, actions.includes(k));
  check("9 events for these 9 actions (3 registrations + 6 changes)", r.json.meta.total === 9);
  check("every event has the owner's name, a Persian sentence and a time", r.json.data.every((x: any) => x.actorName === "مالک مادر" && /\p{Script=Arabic}/u.test(x.summary) && !!x.createdAt));
  check("newest first", r.json.data[0].action === "SUBSCRIPTION_CHANGED" && r.json.data[8].action === "SCHOOL_CREATED");
  check("an event of a school names the school", r.json.data.filter((x: any) => x.school?.id === a.id).length === 7);

  section("C. Filtering and paging");
  r = await call("GET", `/activity?schoolId=${b.id}`, undefined, c); check("by school", r.json.meta.total === 1 && r.json.data[0].action === "SCHOOL_CREATED");
  r = await call("GET", "/activity?action=FEATURES_CHANGED", undefined, c); check("by action", r.json.meta.total === 1);
  r = await call("GET", "/activity?limit=3&page=2", undefined, c); check("paging", r.json.data.length === 3 && r.json.meta.totalPages === 3);
  for (const q of ["action=HACKED", "schoolId=abc", "limit=500", "page=0"]) { r = await call("GET", `/activity?${q}`, undefined, c); check(`bad filter "${q}" -> 400`, r.status === 400); }

  section("D. A failed action leaves no event");
  const n = await db.activityLog.count();
  await call("PATCH", `/schools/${a.id}/status`, { status: "ACTIVE" }, c); // 409
  await call("POST", `/schools/${a.id}/activation-codes`, { expiresInDays: 0 }, c); // 400
  await call("PUT", `/schools/${a.id}/features`, { changes: [{ moduleKey: "nope", role: "ADMIN", enabled: false }] }, c); // 400
  await call("PUT", "/schools/99999", { city: "x" }, c); // 404
  check("409 / 400 / 400 / 404 wrote nothing", (await db.activityLog.count()) === n);
  check("a change and its event are saved together: a log failure rolls the change back", await (async () => {
    // the activity table is made unusable for a moment: the status change must fail AND not be saved
    await db.$executeRawUnsafe("ALTER TABLE activity_logs RENAME TO activity_logs_hidden");
    let status = 0; try { status = (await call("PATCH", `/schools/${d.id}/status`, { status: "ACTIVE" }, c)).status; } finally { await db.$executeRawUnsafe("ALTER TABLE activity_logs_hidden RENAME TO activity_logs"); }
    return status === 500 && (await db.school.findUnique({ where: { id: d.id } })).status === "PENDING";
  })());

  section("E. No secret is ever written");
  const everything = JSON.stringify(await db.activityLog.findMany());
  check("no password, hash, token or raw code in any event", !/password|passwd|hash|token|\$2[aby]\$|pepper|secret/i.test(everything) && !everything.includes(code.hint + "-") && !everything.includes(mods.codes.hashActivationCode("x")));
  check("the safe-copy helper drops secret-looking keys", (() => { const { safeDetails } = require("../modules/activity/activity.service"); const o = safeDetails({ ok: 1, password: "x", nested: { token: "t", fine: 2, codeHash: "h" }, code: "RAW", authorization: "Bearer x" }); return JSON.stringify(o) === JSON.stringify({ ok: 1, nested: { fine: 2 } }); })());

  section("F. The dashboard counts real data");
  await call("PATCH", `/schools/${b.id}/status`, { status: "SUSPENDED" }, c);
  const e1 = (await call("POST", "/schools", schoolBody({ name: "مدرسهٔ ه" }), c)).json.data; await call("PATCH", `/schools/${e1.id}/status`, { status: "INACTIVE" }, c);
  await call("PUT", `/schools/${b.id}/subscription`, { status: "TRIAL", startsAt: day(-30), endsAt: day(3) }, c);
  await call("PUT", `/schools/${e1.id}/subscription`, { status: "ACTIVE", startsAt: day(-400), endsAt: day(-5) }, c);
  await call("PUT", `/schools/${d.id}/subscription`, { status: "ACTIVE", startsAt: day(-1), endsAt: day(200) }, c);
  r = await call("GET", "/dashboard", undefined, c); const dash = r.json.data;
  check("school counts by status: total 4 = active 1 + pending 1 (d) + suspended 1 + inactive 1", JSON.stringify(dash.schools) === JSON.stringify({ total: 4, active: 1, pending: 1, suspended: 1, inactive: 1 }), JSON.stringify(dash.schools));
  check("ending soon: the 10-day one and the 3-day one, soonest first, with days left", dash.subscriptions.endingSoonCount === 2 && dash.subscriptions.endingSoon.map((x: any) => x.schoolId + ":" + x.daysLeft).join() === `${b.id}:3,${a.id}:10`, JSON.stringify(dash.subscriptions.endingSoon));
  check("the 200-day one is not listed; the long-lapsed one counts as expired", !dash.subscriptions.endingSoon.some((x: any) => x.schoolId === d.id) && dash.subscriptions.expiredCount === 1);
  check("recent activity: the last 10 events, newest first", dash.recentActivity.length === 10 && dash.recentActivity[0].id > dash.recentActivity[9].id);
  check("recent activity carries no raw details (no 'details' field)", !dash.recentActivity.some((x: any) => "details" in x));
  await finish(ctx);
})().catch((e) => { console.error(e); process.exit(1); });
