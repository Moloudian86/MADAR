// @vitest-environment jsdom
/**
 * Behaviour test of «مدیریت کلاس‌های آنلاین» (tab rooms / tab sessions) against a small in-memory imitation of the backend of task 3-2.
 * Run (dev tools are not part of package.json):  npm i -D vitest jsdom @testing-library/react @testing-library/user-event @testing-library/dom
 *                                                npx vitest run tests/adminOnlineClasses.test.tsx
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let PERMS: string[] = [];
vi.mock("../src/auth/AuthContext", () => ({
  useCan: () => (p: string | string[]) => (typeof p === "string" ? [p] : p).some((x) => PERMS.includes(x)),
}));

import { ToastProvider } from "../src/components/ui/Toast";
import { navFor } from "../src/components/panel/nav";
import { navFor as liveNavFor } from "../src/components/panel/PanelLayout";
import AdminOnlineClasses from "../src/pages/panel/admin/AdminOnlineClasses";

const SECRET_URL = "https://www.skyroom.online/ch/demo/SecretRoom-9";
const SECRET_NOTE = "رمز-خیلی-محرمانه-77";
const UPCOMING_MSG = "این اتاق هنوز 2 جلسهٔ برنامه‌ریزی‌شده یا در حال برگزاری دارد؛ اگر مطمئن هستید با confirmUpcoming دوباره درخواست دهید";

interface Room { skyroomConnected: boolean; id: number; classId: number; className: string; platform: string; platformLabel: string | null; title: string; isActive: boolean; joinUrl: string; accessNote: string | null; createdAt: string; updatedAt: string }
let rooms: Room[];
let calls: { method: string; url: string; body: unknown }[];
let hasUpcoming: Set<number>;
let skyFail = false;

const mk = (id: number, classId: number, platform: string, title: string, isActive = true, label: string | null = null): Room => ({
  id, classId, className: classId === 1 ? "اول الف" : "اول ب", platform, platformLabel: label, title, isActive, skyroomConnected: id === 1, joinUrl: SECRET_URL + id, accessNote: SECRET_NOTE + id,
  createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z",
});
const session = (id: number, classId: number, status: string, phase: string) => ({
  id, title: "ریاضی " + id, description: null, classId, className: classId === 1 ? "اول الف" : "اول ب", roomId: 1, roomTitle: "x", roomActive: true, subject: { id: 1, title: "ریاضی" }, teacher: { id: 1, name: "علی رضایی" },
  startsAt: "", endsAt: "", tehran: { date: "2026-11-12", startTime: "08:00", endTime: "09:30" }, platform: "SKYROOM", platformLabel: null, status, phase, cancelReason: null,
});
const freshSessions = () => [session(1, 1, "SCHEDULED", "UPCOMING"), session(2, 2, "CANCELLED", "CANCELLED"), session(3, 1, "COMPLETED", "COMPLETED"), session(4, 1, "SCHEDULED", "ENDED")];
let SESSIONS = freshSessions();
let sessionReply: { status: number; message?: string; warnings?: unknown[] } | null = null;

const hasEdit = () => PERMS.includes("ONLINE_SESSIONS_EDIT");
const pub = (r: Room) => { const { joinUrl, accessNote, ...rest } = r; void joinUrl; void accessNote; return { ...rest, privateIncluded: false }; };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const ok = (data: unknown, meta: unknown = null) => reply(200, { success: true, data, meta });
const fail = (status: number, message: string) => reply(status, { success: false, message });

function fakeServer(input: RequestInfo | URL, init?: RequestInit) {
  const url = new URL(String(input), "http://x");
  const path = url.pathname.replace("/api/v1", "");
  if (path.endsWith("/subject-categories")) return ok({ subjects: [{ id: 1, title: "ریاضی", total: 1, upcoming: 1, done: 0 }, { id: 2, title: "فارسی", total: 1, upcoming: 0, done: 0 }], unassigned: 0, total: 2 });
  const method = init?.method ?? "GET";
  const body = init?.body ? JSON.parse(String(init.body)) : undefined;
  calls.push({ method, url: path + url.search, body });
  const q = url.searchParams;
  if (method === "GET" && path === "/panel/admin/online-session-options")
    return ok({ teachers: q.get("classId") ? [{ id: 1, name: "علی رضایی" }, { id: 2, name: "رضا احمدی" }] : null, subjects: q.get("classId") ? [{ id: 1, title: "ریاضی" }, { id: 2, title: "علوم" }] : null, classes: [1, 2, 3].map((id) => ({ id, name: id === 1 ? "اول الف" : id === 2 ? "اول ب" : "اول ج", gradeLevel: 1, academicYear: "1405", rooms: rooms.filter((r) => r.classId === id && r.isActive).map((r) => ({ id: r.id, platform: r.platform, platformLabel: r.platformLabel, title: r.title })) })) });
  if (method === "GET" && path === "/panel/admin/skyroom/rooms") {
    if (skyFail) return fail(502, "کلید API اسکای‌روم پذیرفته نشد (invalid api key)");
    return ok([{ id: 501, name: "room-a", title: null, linkedRoomId: null }, { id: 502, name: "room-b", title: null, linkedRoomId: 2 }]);
  }
  if (method === "GET" && path === "/panel/admin/online-rooms") {
    let list = rooms.filter((r) => (!q.get("classId") || r.classId === Number(q.get("classId"))) && (!q.get("platform") || r.platform === q.get("platform")) && (!q.get("isActive") || String(r.isActive) === q.get("isActive")));
    const total = list.length; const limit = Number(q.get("limit") ?? 10); const page = Number(q.get("page") ?? 1);
    list = list.slice((page - 1) * limit, page * limit);
    return ok(list.map(pub), { page, limit, total, totalPages: Math.ceil(total / limit) });
  }
  const one = path.match(/^\/panel\/admin\/online-rooms\/(\d+)$/);
  if (method === "GET" && one) { const r = rooms.find((x) => x.id === Number(one[1]))!; return ok(hasEdit() ? { ...r, privateIncluded: true } : pub(r)); }
  if (method === "POST" && path === "/panel/admin/online-rooms") {
    const b = body as Room;
    if (rooms.some((r) => r.classId === b.classId && r.platform === b.platform && r.isActive)) return fail(409, "برای این کلاس در این بستر قبلاً یک اتاق فعال ثبت شده است؛ اتاق قبلی را ویرایش یا غیرفعال کنید");
    const r = { ...mk(rooms.length + 10, b.classId, b.platform, b.title, true, b.platformLabel), joinUrl: b.joinUrl, accessNote: b.accessNote ?? null }; rooms.push(r);
    return reply(201, { success: true, data: hasEdit() ? { ...r, privateIncluded: true } : pub(r), meta: null });
  }
  if (method === "PATCH" && one) { const r = rooms.find((x) => x.id === Number(one[1]))!; Object.assign(r, body); return ok({ ...r, privateIncluded: true }); }
  const sw = path.match(/^\/panel\/admin\/online-rooms\/(\d+)\/(deactivate|activate)$/);
  if (method === "POST" && sw) {
    const r = rooms.find((x) => x.id === Number(sw[1]))!;
    if (sw[2] === "deactivate") { if (hasUpcoming.has(r.id) && !(body as { confirmUpcoming?: boolean })?.confirmUpcoming) return fail(409, UPCOMING_MSG); r.isActive = false; } else r.isActive = true;
    return ok({ ...r, privateIncluded: true });
  }
  if (method === "GET" && path === "/panel/admin/online-sessions") {
    const list = SESSIONS.filter((s) => (!q.get("classId") || s.classId === Number(q.get("classId"))) && (!q.get("status") || s.status === q.get("status")));
    return ok(list, { page: 1, limit: 12, total: list.length, totalPages: 1 });
  }
  const sm = path.match(/^\/panel\/admin\/online-sessions(?:\/(\d+)(?:\/(cancel|complete))?)?$/);
  if (sm && method !== "GET") {
    if (sessionReply && sessionReply.status >= 400) return fail(sessionReply.status, sessionReply.message ?? "خطا");
    const warnings = sessionReply?.warnings ?? [];
    if (method === "POST" && !sm[1]) { const b = body as { title: string; classId: number }; const sess = session(50, b.classId, "SCHEDULED", "UPCOMING"); sess.title = b.title; SESSIONS.push(sess); return reply(201, { success: true, data: { session: { id: 50, title: b.title }, warnings }, meta: null }); }
    const cur = SESSIONS.find((x) => x.id === Number(sm[1]))!;
    if (method === "PATCH") { Object.assign(cur, body); return ok({ session: { id: cur.id, title: cur.title }, warnings }); }
    if (sm[2] === "cancel") { cur.status = "CANCELLED"; cur.phase = "CANCELLED"; cur.cancelReason = (body as { reason: string }).reason; return ok(cur); }
    if (sm[2] === "complete") { cur.status = "COMPLETED"; cur.phase = "COMPLETED"; return ok(cur); }
  }
  return fail(404, "not found");
}

function mount(perms: string[], url = "/panel/admin/online-classes?subject=1") {
  PERMS = perms;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[url]}><ToastProvider><AdminOnlineClasses /></ToastProvider></MemoryRouter></QueryClientProvider>);
}
const lastCall = (method: string, part: string) => [...calls].reverse().find((c) => c.method === method && c.url.includes(part));

beforeEach(() => {
  rooms = [mk(1, 1, "SKYROOM", "اتاق ثابت الف"), mk(2, 1, "FANOTECH", "اتاق فن‌آوا الف"), mk(3, 2, "OTHER", "اتاق دیگر ب", true, "گوگل میت"), mk(4, 2, "SKYROOM", "اتاق قدیمی ب", false)];
  calls = []; hasUpcoming = new Set([1]); SESSIONS = freshSessions(); sessionReply = null;
  vi.stubGlobal("fetch", vi.fn(async (i: RequestInfo | URL, init?: RequestInit) => fakeServer(i, init)));
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("tab rooms: reading and privacy", () => {
  it("lists rooms in a paged request and never shows the link or the password", async () => {
    mount(["ONLINE_SESSIONS_VIEW", "ONLINE_SESSIONS_EDIT"]);
    expect(await screen.findByText("اتاق ثابت الف")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "اتاق‌ها" }).getAttribute("aria-selected")).toBe("true");
    expect(lastCall("GET", "/online-rooms?")!.url).toContain("limit=12");
    expect(document.body.textContent).not.toContain("SecretRoom");
    expect(document.body.textContent).not.toContain("محرمانه");
    expect(screen.getByText("گوگل میت")).toBeTruthy();
  });
  it("filters by class, platform and status through the API", async () => {
    mount(["ONLINE_SESSIONS_VIEW"]); const u = userEvent.setup();
    await screen.findByText("اتاق ثابت الف");
    await u.selectOptions(screen.getByLabelText("کلاس"), "2");
    await waitFor(() => expect(lastCall("GET", "/online-rooms?")!.url).toContain("classId=2"));
    await u.selectOptions(screen.getByLabelText("بستر"), "SKYROOM");
    await waitFor(() => expect(lastCall("GET", "/online-rooms?")!.url).toMatch(/classId=2.*platform=SKYROOM|platform=SKYROOM.*classId=2/));
    await u.selectOptions(screen.getByLabelText("وضعیت"), "false");
    await waitFor(() => expect(lastCall("GET", "/online-rooms?")!.url).toContain("isActive=false"));
    expect(await screen.findByText("اتاق قدیمی ب")).toBeTruthy();
    expect(screen.queryByText("اتاق ثابت الف")).toBeNull();
  });
});

describe("permissions", () => {
  it("VIEW only: no create, edit or switch buttons, and no room details are requested", async () => {
    mount(["ONLINE_SESSIONS_VIEW"]);
    await screen.findByText("اتاق ثابت الف");
    expect(screen.queryByText("+ اتاق جدید")).toBeNull();
    expect(screen.queryByText("ویرایش")).toBeNull();
    expect(screen.queryByText("غیرفعال‌سازی")).toBeNull();
    expect(calls.some((c) => /online-rooms\/\d+/.test(c.url))).toBe(false);
  });
  it("CREATE only: can create, cannot edit or switch", async () => {
    mount(["ONLINE_SESSIONS_VIEW", "ONLINE_SESSIONS_CREATE"]);
    await screen.findByText("اتاق ثابت الف");
    expect(screen.getByText("+ اتاق جدید")).toBeTruthy();
    expect(screen.queryByText("ویرایش")).toBeNull();
  });
  it("EDIT: edit and switch buttons on every room", async () => {
    mount(["ONLINE_SESSIONS_VIEW", "ONLINE_SESSIONS_EDIT"]);
    await screen.findByText("اتاق ثابت الف");
    expect(screen.getAllByText("ویرایش")).toHaveLength(4);
    expect(screen.getAllByText("غیرفعال‌سازی")).toHaveLength(3);
    expect(screen.getAllByText("فعال‌سازی")).toHaveLength(1);
  });
  it("menu: the link sits under the teaching group, right after the exams, only with ONLINE_SESSIONS_VIEW", () => {
    const user = (permissions: string[]) => ({ id: 1, phone: null, studentCode: null, role: "STAFF" as const, firstName: "a", lastName: "b", mustChangePassword: false, position: null, permissions });
    const withView = navFor(user(["EXAMS_VIEW", "ONLINE_SESSIONS_VIEW"])).map((i) => i.to);
    expect(withView.indexOf("/panel/admin/online-classes")).toBe(withView.indexOf("/panel/admin/exams") + 1);
    expect(navFor(user(["EXAMS_VIEW"])).some((i) => i.to.includes("online-classes"))).toBe(false);
    // the sidebar that App.tsx really renders (PanelLayout) has the same link, in the same place
    const live = liveNavFor(user(["EXAMS_VIEW", "ONLINE_SESSIONS_VIEW"])).map((i) => i.to);
    expect(live.indexOf("/panel/admin/online-classes")).toBe(live.indexOf("/panel/admin/exams") + 1);
    expect(liveNavFor(user(["EXAMS_VIEW"])).some((i) => i.to.includes("online-classes"))).toBe(false);
    expect(navFor(user(["EXAMS_VIEW", "ONLINE_SESSIONS_VIEW"])).find((i) => i.to.includes("online-classes"))!.group).toBe("مدیریت آموزشی و کلاس‌ها");
  });
});

describe("create, edit, switch off / on", () => {
  it("creates a room; a non-https link is stopped before any request", async () => {
    mount(["ONLINE_SESSIONS_VIEW", "ONLINE_SESSIONS_CREATE", "ONLINE_SESSIONS_EDIT"]); const u = userEvent.setup();
    await screen.findByText("اتاق ثابت الف");
    await u.click(screen.getByText("+ اتاق جدید"));
    const dlg = await screen.findByRole("dialog").catch(() => document.body);
    await u.selectOptions(document.getElementById("rm-class") as HTMLSelectElement, "2");
    await u.selectOptions(document.getElementById("rm-platform") as HTMLSelectElement, "FANOTECH");
    await u.type(within(dlg).getByLabelText(/عنوان اتاق/), "اتاق فن‌آوا ب");
    await u.type(within(dlg).getByLabelText(/لینک ورود/), "http://insecure.example.ir/x");
    await u.click(within(dlg).getByRole("button", { name: "ذخیره" }));
    expect((await screen.findAllByText(/https:\/\//)).length).toBeGreaterThan(0);
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    await u.clear(within(dlg).getByLabelText(/لینک ورود/));
    await u.type(within(dlg).getByLabelText(/لینک ورود/), "https://class.fanotech.ir/r/b");
    await u.type(within(dlg).getByLabelText(/رمز یا توضیحات/), "پسورد-۱");
    await u.click(within(dlg).getByRole("button", { name: "ذخیره" }));
    await waitFor(() => expect(lastCall("POST", "/online-rooms")).toBeTruthy());
    expect(lastCall("POST", "/online-rooms")!.body).toEqual({ classId: 2, platform: "FANOTECH", platformLabel: null, title: "اتاق فن‌آوا ب", joinUrl: "https://class.fanotech.ir/r/b", accessNote: "پسورد-۱" });
    expect(await screen.findByText("اتاق ثبت شد")).toBeTruthy();
  });
  it("a second ACTIVE room for the same class + platform shows the server's clear message in the form", async () => {
    mount(["ONLINE_SESSIONS_VIEW", "ONLINE_SESSIONS_CREATE"]); const u = userEvent.setup();
    await screen.findByText("اتاق ثابت الف");
    await u.click(screen.getByText("+ اتاق جدید"));
    const dlg = document.body;
    await u.selectOptions(document.getElementById("rm-class") as HTMLSelectElement, "1");
    expect(await within(dlg).findByText(/از قبل یک اتاق فعال وجود دارد/)).toBeTruthy();
    await u.type(within(dlg).getByLabelText(/عنوان اتاق/), "تکراری");
    await u.type(within(dlg).getByLabelText(/لینک ورود/), "https://www.skyroom.online/ch/dup");
    await u.click(within(dlg).getByRole("button", { name: "ذخیره" }));
    expect(await within(dlg).findByText(/قبلاً یک اتاق فعال ثبت شده است/)).toBeTruthy();
    expect(rooms.filter((r) => r.classId === 1 && r.platform === "SKYROOM" && r.isActive)).toHaveLength(1);
  });
  it("the editor loads the private link (EDIT only), saves changes and the list stays free of it", async () => {
    mount(["ONLINE_SESSIONS_VIEW", "ONLINE_SESSIONS_EDIT"]); const u = userEvent.setup();
    await screen.findByText("اتاق ثابت الف");
    await u.click(screen.getAllByText("ویرایش")[0]);
    const url = (await screen.findByLabelText(/لینک ورود/)) as HTMLInputElement;
    expect(url.value).toBe(SECRET_URL + 1);
    expect((screen.getByLabelText(/رمز یا توضیحات/) as HTMLTextAreaElement).value).toBe(SECRET_NOTE + 1);
    expect((document.getElementById("rm-class") as HTMLSelectElement).disabled).toBe(true);
    await u.clear(screen.getByLabelText(/عنوان اتاق/)); await u.type(screen.getByLabelText(/عنوان اتاق/), "عنوان نو");
    await u.clear(url); await u.type(url, "https://www.skyroom.online/ch/new");
    await u.click(screen.getByRole("button", { name: "ذخیره" }));
    await waitFor(() => expect(lastCall("PATCH", "/online-rooms/1")).toBeTruthy());
    expect(lastCall("PATCH", "/online-rooms/1")!.body).toEqual({ title: "عنوان نو", joinUrl: "https://www.skyroom.online/ch/new", accessNote: SECRET_NOTE + 1 });
    await waitFor(() => expect(screen.queryByRole("button", { name: "ذخیره" })).toBeNull());
    expect(document.body.textContent).not.toContain("skyroom.online/ch/new");
  });
  it("Skyroom link: EDIT can load the account's rooms, pick one (a room used elsewhere is disabled) and the id is sent only when changed", async () => {
    skyFail = false; mount(["ONLINE_SESSIONS_VIEW", "ONLINE_SESSIONS_EDIT"]); const u = userEvent.setup();
    await screen.findByText("اتاق ثابت الف");
    await u.click(screen.getAllByText("ویرایش")[0]);
    await screen.findByLabelText(/لینک ورود/);
    await u.click(screen.getByRole("button", { name: /دریافت از اسکای‌روم/ }));
    const sel = (await screen.findByLabelText("اتاق‌های اسکای‌روم")) as HTMLSelectElement;
    expect((within(sel).getByText(/room-b/) as HTMLOptionElement).disabled).toBe(true);
    await u.selectOptions(sel, "501");
    await u.click(screen.getByRole("button", { name: "ذخیره" }));
    await waitFor(() => expect(lastCall("PATCH", "/online-rooms/1")).toBeTruthy());
    expect(lastCall("PATCH", "/online-rooms/1")!.body).toMatchObject({ skyroomRoomId: 501 });
  });
  it("Skyroom link: a refusal from Skyroom is shown as received; a bad number is stopped before any request; empty disconnects", async () => {
    skyFail = true; mount(["ONLINE_SESSIONS_VIEW", "ONLINE_SESSIONS_EDIT"]); const u = userEvent.setup();
    await screen.findByText("اتاق ثابت الف");
    await u.click(screen.getAllByText("ویرایش")[0]);
    await screen.findByLabelText(/لینک ورود/);
    await u.click(screen.getByRole("button", { name: /دریافت از اسکای‌روم/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("invalid api key");
    skyFail = false;
    const id = screen.getByLabelText(/شناسهٔ اتاق در اسکای‌روم/);
    await u.type(id, "12ab"); await u.click(screen.getByRole("button", { name: "ذخیره" }));
    expect((await screen.findByRole("alert")).textContent).toContain("عدد مثبت");
    expect(lastCall("PATCH", "/online-rooms/1")).toBeFalsy();
    await u.clear(id); await u.type(id, "7"); await u.click(screen.getByRole("button", { name: "ذخیره" }));
    await waitFor(() => expect(lastCall("PATCH", "/online-rooms/1")!.body).toMatchObject({ skyroomRoomId: 7 }));
  });
  it("Skyroom badge: a Skyroom room shows whether personal login is on; other platforms show nothing", async () => {
    mount(["ONLINE_SESSIONS_VIEW"]); await screen.findByText("اتاق ثابت الف");
    const row = (t: string) => screen.getByText(t).closest("tr, li, article, div")!.parentElement!.textContent!;
    expect(row("اتاق ثابت الف")).toContain("ورود اختصاصی");
    expect(row("اتاق قدیمی ب")).toContain("لینک عمومی (به اسکای‌روم وصل نشده)");
    expect(row("اتاق فن‌آوا الف")).not.toMatch(/ورود اختصاصی|لینک عمومی/);
  });
  it("Skyroom link: the field does not exist for STAFF without EDIT", async () => {
    mount(["ONLINE_SESSIONS_VIEW", "ONLINE_SESSIONS_CREATE"]); const u = userEvent.setup();
    await screen.findByText("اتاق ثابت الف");
    await u.click(screen.getByText("+ اتاق جدید"));
    await screen.findByLabelText(/لینک ورود/);
    expect(screen.queryByLabelText(/شناسهٔ اتاق در اسکای‌روم/)).toBeNull();
    expect(calls.some((c) => c.url.includes("/skyroom/"))).toBe(false);
  });
  it("switching off a room with sessions to come: plain explanation, no technical flag, the room stays active, confirmUpcoming is never sent", async () => {
    mount(["ONLINE_SESSIONS_VIEW", "ONLINE_SESSIONS_EDIT"]); const u = userEvent.setup();
    await screen.findByText("اتاق ثابت الف");
    await u.click(screen.getAllByText("غیرفعال‌سازی")[0]);
    expect(await screen.findByText(/هنوز ۲ جلسهٔ آینده/)).toBeTruthy();
    expect(document.body.textContent).not.toContain("confirmUpcoming");
    expect(lastCall("POST", "/deactivate")!.body).toEqual({});
    expect(rooms[0].isActive).toBe(true);
  });
  it("switches a free room off and an inactive room on", async () => {
    mount(["ONLINE_SESSIONS_VIEW", "ONLINE_SESSIONS_EDIT"]); const u = userEvent.setup();
    await screen.findByText("اتاق ثابت الف");
    await u.click(screen.getAllByText("غیرفعال‌سازی")[1]);
    expect(await screen.findByText("اتاق غیرفعال شد")).toBeTruthy();
    expect(rooms[1].isActive).toBe(false);
    await u.click(screen.getAllByText("فعال‌سازی")[0]);
    await waitFor(() => expect(lastCall("POST", "/activate")).toBeTruthy());
  });
  it("no console output ever contains the link or the password", async () => {
    const spies = (["log", "error", "warn", "info"] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => {}));
    mount(["ONLINE_SESSIONS_VIEW", "ONLINE_SESSIONS_EDIT"]); const u = userEvent.setup();
    await screen.findByText("اتاق ثابت الف");
    await u.click(screen.getAllByText("ویرایش")[0]); await screen.findByLabelText(/لینک ورود/);
    expect(JSON.stringify(spies.map((s) => s.mock.calls))).not.toMatch(/SecretRoom|محرمانه/);
  });
});

describe("tab sessions", () => {
  it("lists real API sessions and filters by class and status; no link anywhere", async () => {
    mount(["ONLINE_SESSIONS_VIEW"], "/panel/admin/online-classes?tab=sessions&subject=1"); const u = userEvent.setup();
    expect(await screen.findByText("ریاضی 1")).toBeTruthy();
    expect(screen.getByText("ریاضی 2")).toBeTruthy();
    await u.selectOptions(screen.getByLabelText("کلاس"), "1");
    await waitFor(() => expect(lastCall("GET", "/online-sessions?")!.url).toContain("classId=1"));
    await u.selectOptions(screen.getByLabelText("وضعیت"), "COMPLETED");
    await waitFor(() => expect(lastCall("GET", "/online-sessions?")!.url).toContain("status=COMPLETED"));
    await waitFor(() => expect(screen.queryByText("ریاضی 1")).toBeNull());
    expect(screen.getByText("ریاضی 3")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/SecretRoom|https:\/\//);
    expect(screen.queryByText("لغو")).toBeNull();
  });
  it("switching tabs works", async () => {
    mount(["ONLINE_SESSIONS_VIEW"]); const u = userEvent.setup();
    await screen.findByText("اتاق ثابت الف");
    await u.click(screen.getByRole("tab", { name: "جلسات" }));
    await u.click(await screen.findByRole("button", { name: /ریاضی/ })); // the subject cards come first, a click opens that subject
    expect(await screen.findByText("ریاضی 1")).toBeTruthy();
  });
});

describe("tab sessions: management", () => {
  const sess = () => mount(["ONLINE_SESSIONS_VIEW", "ONLINE_SESSIONS_CREATE", "ONLINE_SESSIONS_EDIT"], "/panel/admin/online-classes?tab=sessions&subject=1");
  const byId = (id: string) => document.getElementById(id) as HTMLSelectElement & HTMLInputElement;
  const fillCreate = async (u: ReturnType<typeof userEvent.setup>, classId = "2") => {
    await screen.findByText("ریاضی 1");
    await u.click(screen.getByText("+ جلسهٔ جدید"));
    await u.selectOptions(byId("ss-class"), classId);
  };

  it("permissions: VIEW has no actions, CREATE only the new-session button, EDIT acts only on SCHEDULED rows", async () => {
    const a = mount(["ONLINE_SESSIONS_VIEW"], "/panel/admin/online-classes?tab=sessions&subject=1");
    await screen.findByText("ریاضی 1");
    expect(screen.queryByText("+ جلسهٔ جدید")).toBeNull(); expect(screen.queryByText("ویرایش")).toBeNull(); expect(screen.queryByText("لغو")).toBeNull();
    a.unmount();
    const b = mount(["ONLINE_SESSIONS_VIEW", "ONLINE_SESSIONS_CREATE"], "/panel/admin/online-classes?tab=sessions&subject=1");
    await screen.findByText("ریاضی 1");
    expect(screen.getByText("+ جلسهٔ جدید")).toBeTruthy(); expect(screen.queryByText("ویرایش")).toBeNull();
    b.unmount();
    sess();
    await screen.findByText("ریاضی 1");
    expect(screen.getAllByText("ویرایش")).toHaveLength(2); // sessions 1 and 4 only; cancelled / completed rows have no actions
    expect(screen.getAllByText("ثبت برگزارشد")).toHaveLength(1); // only the one that has already started
  });

  it("create: rooms are those of the chosen class, teachers come from the class list, the body is exactly the schema", async () => {
    sess(); const u = userEvent.setup();
    await fillCreate(u);
    const rs = Array.from(byId("ss-room").options).map((o) => o.textContent);
    expect(rs.join()).toContain("اتاق دیگر ب"); expect(rs.join()).not.toContain("اتاق ثابت الف");
    await waitFor(() => expect(lastCall("GET", "online-session-options?classId=2")).toBeTruthy());
    await waitFor(() => expect(byId("ss-teacher").options.length).toBeGreaterThan(2));
    await u.selectOptions(byId("ss-room"), "3"); await u.selectOptions(byId("ss-teacher"), "2"); await u.selectOptions(byId("ss-subject"), "2");
    await u.type(byId("ss-title"), "علوم هفته"); await u.type(byId("ss-desc"), "مرور");
    await u.click(screen.getByRole("button", { name: "ذخیره" }));
    await waitFor(() => expect(lastCall("POST", "/online-sessions")).toBeTruthy());
    const b = lastCall("POST", "/online-sessions")!.body as Record<string, unknown>;
    expect(b).toMatchObject({ classId: 2, roomId: 3, teacherId: 2, subjectId: 2, title: "علوم هفته", description: "مرور", startTime: "08:00", endTime: "09:30" });
    expect(Object.keys(b).sort()).toEqual(["classId", "date", "description", "endTime", "roomId", "startTime", "subjectId", "teacherId", "title"]);
    expect(await screen.findByText("جلسه ثبت شد")).toBeTruthy();
  });

  it("create: validation stops before any request; a class without an active room cannot be submitted", async () => {
    sess(); const u = userEvent.setup();
    await fillCreate(u);
    await u.click(screen.getByRole("button", { name: "ذخیره" }));
    expect(await screen.findByText("اتاق برگزاری را انتخاب کنید")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    await u.selectOptions(byId("ss-class"), "3");
    expect(await screen.findByText(/اتاق فعالی ثبت نشده است/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "ذخیره" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("create: a room clash (409) blocks the save and the server's message stays in the form", async () => {
    sess(); const u = userEvent.setup();
    await fillCreate(u);
    await waitFor(() => expect(byId("ss-teacher").options.length).toBeGreaterThan(2));
    await u.selectOptions(byId("ss-room"), "3"); await u.selectOptions(byId("ss-teacher"), "1"); await u.type(byId("ss-title"), "تداخل");
    sessionReply = { status: 409, message: "این اتاق در این زمان برای جلسهٔ «ریاضی» (2026-11-12 از 08:00 تا 09:30) رزرو شده است؛ ساعت دیگری انتخاب کنید" };
    await u.click(screen.getByRole("button", { name: "ذخیره" }));
    expect(await screen.findByText(/رزرو شده است/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "ذخیره" })).toBeTruthy(); // still open
    expect(SESSIONS.some((x) => x.title === "تداخل")).toBe(false);
  });

  it("create: other server refusals (inactive room, validation) are shown as they are", async () => {
    sess(); const u = userEvent.setup();
    await fillCreate(u);
    await waitFor(() => expect(byId("ss-teacher").options.length).toBeGreaterThan(2));
    await u.selectOptions(byId("ss-room"), "3"); await u.selectOptions(byId("ss-teacher"), "1"); await u.type(byId("ss-title"), "x یک");
    sessionReply = { status: 400, message: "این اتاق غیرفعال است؛ ابتدا آن را فعال کنید" };
    await u.click(screen.getByRole("button", { name: "ذخیره" }));
    expect(await screen.findByText("این اتاق غیرفعال است؛ ابتدا آن را فعال کنید")).toBeTruthy();
    sessionReply = { status: 403, message: "به این بخش دسترسی ندارید" };
    await u.click(screen.getByRole("button", { name: "ذخیره" }));
    expect(await screen.findByText("به این بخش دسترسی ندارید")).toBeTruthy();
  });

  it("create: a teacher clash is only a warning: the session is saved and the warning is shown", async () => {
    sess(); const u = userEvent.setup();
    await fillCreate(u);
    await waitFor(() => expect(byId("ss-teacher").options.length).toBeGreaterThan(2));
    await u.selectOptions(byId("ss-room"), "3"); await u.selectOptions(byId("ss-teacher"), "1"); await u.type(byId("ss-title"), "هشدار");
    sessionReply = { status: 201, warnings: [{ type: "TEACHER_OVERLAP", sessionId: 1, title: "ریاضی ۱", className: "اول الف", teacherName: "علی رضایی", startsAt: "2026-11-12T04:30:00.000Z", endsAt: "2026-11-12T06:00:00.000Z" }] };
    await u.click(screen.getByRole("button", { name: "ذخیره" }));
    expect(await screen.findByText(/فقط هشدار/)).toBeTruthy();
    expect(screen.getByText(/علی رضایی در «ریاضی ۱»/)).toBeTruthy();
    expect(SESSIONS.some((x) => x.title === "هشدار")).toBe(true);
    expect(screen.queryByRole("button", { name: "ذخیره" })).toBeNull(); // saved, form closed
  });

  it("edit: prefilled, class locked, only the changed fields are sent (the room is not resent when unchanged)", async () => {
    sess(); const u = userEvent.setup();
    await screen.findByText("ریاضی 1");
    await u.click(screen.getAllByText("ویرایش")[0]);
    await waitFor(() => expect(byId("ss-teacher").value).toBe("1"));
    expect(byId("ss-class").disabled).toBe(true);
    expect(byId("ss-title").value).toBe("ریاضی 1"); expect(byId("ss-start").value).toBe("08:00");
    await u.clear(byId("ss-title")); await u.type(byId("ss-title"), "عنوان جدید");
    await u.click(screen.getByRole("button", { name: "ذخیره" }));
    await waitFor(() => expect(lastCall("PATCH", "/online-sessions/1")).toBeTruthy());
    const b = lastCall("PATCH", "/online-sessions/1")!.body as Record<string, unknown>;
    expect(b.title).toBe("عنوان جدید"); expect("roomId" in b).toBe(false); expect("classId" in b).toBe(false); expect("joinUrl" in b).toBe(false); expect("accessNote" in b).toBe(false);
    expect(await screen.findByText("جلسه ذخیره شد")).toBeTruthy();
  });

  it("edit: moving to another active room of the same class sends roomId; a refusal (not editable any more) is shown", async () => {
    sess(); const u = userEvent.setup();
    await screen.findByText("ریاضی 1");
    await u.click(screen.getAllByText("ویرایش")[0]);
    await waitFor(() => expect(byId("ss-room").options.length).toBeGreaterThan(2));
    await u.selectOptions(byId("ss-room"), "2");
    sessionReply = { status: 409, message: "جلسهٔ لغوشده یا برگزارشده قابل ویرایش نیست" };
    await u.click(screen.getByRole("button", { name: "ذخیره" }));
    expect(await screen.findByText("جلسهٔ لغوشده یا برگزارشده قابل ویرایش نیست")).toBeTruthy();
    expect((lastCall("PATCH", "/online-sessions/1")!.body as Record<string, unknown>).roomId).toBe(2);
  });

  it("cancel: needs a reason, sends it, keeps the row (no physical delete) and shows the reason", async () => {
    sess(); const u = userEvent.setup();
    await screen.findByText("ریاضی 1");
    await u.click(screen.getAllByText("لغو")[0]);
    await u.type(byId("cn-reason"), "ab");
    await u.click(screen.getByRole("button", { name: "لغو جلسه" }));
    expect(await screen.findByText("دلیل لغو را بنویسید")).toBeTruthy();
    expect(calls.some((c) => c.url.includes("/cancel"))).toBe(false);
    await u.type(byId("cn-reason"), "c بیماری معلم");
    await u.click(screen.getByRole("button", { name: "لغو جلسه" }));
    await waitFor(() => expect(lastCall("POST", "/online-sessions/1/cancel")).toBeTruthy());
    expect(lastCall("POST", "/online-sessions/1/cancel")!.body).toEqual({ reason: "abc بیماری معلم" });
    expect(await screen.findByText("جلسه لغو شد")).toBeTruthy();
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    expect(SESSIONS.find((x) => x.id === 1)!.status).toBe("CANCELLED");
  });

  it("complete: only for started sessions; asks first; a server refusal is shown", async () => {
    sess(); const u = userEvent.setup();
    await screen.findByText("ریاضی 1");
    sessionReply = { status: 409, message: "وضعیت جلسه تغییر کرده است؛ صفحه را دوباره باز کنید" };
    await u.click(screen.getByText("ثبت برگزارشد"));
    expect(window.confirm).toHaveBeenCalled();
    expect(await screen.findByText("وضعیت جلسه تغییر کرده است؛ صفحه را دوباره باز کنید")).toBeTruthy();
    sessionReply = null;
    await u.click(screen.getByText("ثبت برگزارشد"));
    expect(await screen.findByText("جلسه به‌عنوان برگزارشده ثبت شد")).toBeTruthy();
    expect(lastCall("POST", "/online-sessions/4/complete")).toBeTruthy();
    expect(SESSIONS.find((x) => x.id === 4)!.status).toBe("COMPLETED");
  });

  it("no link or password anywhere in the sessions tab or its forms", async () => {
    sess(); const u = userEvent.setup();
    await screen.findByText("ریاضی 1");
    await u.click(screen.getAllByText("ویرایش")[0]);
    await waitFor(() => expect(byId("ss-teacher").value).toBe("1"));
    expect(document.body.textContent).not.toMatch(/SecretRoom|محرمانه|https:\/\//);
    expect(document.querySelector('input[type="url"]')).toBeNull();
  });
});
