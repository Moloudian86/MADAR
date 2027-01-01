// @vitest-environment jsdom
/**
 * Behaviour test of the student page «کلاس‌های آنلاین» against an imitation of the task 2 / 3-2 student API.
 * Run:  npx vitest run tests/studentOnlineClasses.test.tsx   (dev tools: vitest jsdom @testing-library/react @testing-library/user-event @testing-library/dom)
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let ROLE = "STUDENT";
vi.mock("../src/auth/AuthContext", () => ({
  HOME_BY_ROLE: { ADMIN: "/panel/admin", STAFF: "/panel/admin", TEACHER: "/panel/teacher", STUDENT: "/panel/student", PARENT: "/panel/parent" },
  useAuth: () => ({ user: { role: ROLE }, loading: false }),
  useCan: () => () => false,
}));

import { RoleGate } from "../src/components/panel/RoleGate";
import { navFor } from "../src/components/panel/nav";
import { navFor as liveNavFor } from "../src/components/panel/PanelLayout";
import { ToastProvider } from "../src/components/ui/Toast";
import StudentOnlineClasses from "../src/pages/panel/student/StudentOnlineClasses";

const SECRET_URL = "https://www.skyroom.online/ch/demo/SecretRoom-7";
const SECRET_NOTE = "رمز-محرمانه-۴۴";
const row = (id: number, over: Record<string, unknown>) => ({
  id, title: "جلسه " + id, description: null, classId: 1, className: "اول الف", roomId: 1, roomTitle: "اتاق", roomActive: true, subject: { id: 1, title: "ریاضی" }, teacher: { id: 1, name: "علی رضایی" },
  startsAt: "", endsAt: "", tehran: { date: "2026-11-12", startTime: "08:00", endTime: "09:30" }, platform: "SKYROOM", platformLabel: null,
  status: "SCHEDULED", phase: "UPCOMING", canJoin: false, joinOpensAt: "2026-11-12T04:15:00.000Z", cancelReason: null, ...over,
});
// only the sessions of the student's own class exist in the fake answer: the server cuts by Student.classId, the page must not ask for anything else
const MINE = [
  row(1, { phase: "UPCOMING" }),
  row(2, { phase: "ACTIVE", canJoin: true }),
  row(3, { status: "CANCELLED", phase: "CANCELLED", cancelReason: "بیماری معلم" }),
  row(4, { status: "COMPLETED", phase: "COMPLETED" }),
  row(5, { phase: "ENDED" }),
  row(6, { phase: "ACTIVE", roomActive: false }),
  row(7, { phase: "ACTIVE", roomId: null, roomActive: null }),
];
let calls: { method: string; url: string }[];
let joinAnswer: { status: number; body: unknown };
let listRows = MINE;

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
function server(input: RequestInfo | URL, init?: RequestInit) {
  const url = new URL(String(input), "http://x");
  const path = url.pathname.replace("/api/v1", "");
  if (path.endsWith("/subject-categories")) return json(200, { success: true, data: { subjects: [{ id: 1, title: "ریاضی", total: 1, upcoming: 1, done: 0 }, { id: 2, title: "فارسی", total: 1, upcoming: 0, done: 0 }], unassigned: 0, total: 2 }, meta: null });
  calls.push({ method: init?.method ?? "GET", url: path + url.search });
  if (path === "/panel/student/online-sessions") return json(200, { success: true, data: listRows, meta: { page: 1, limit: 10, total: listRows.length, totalPages: 1 } });
  if (/^\/panel\/student\/online-sessions\/\d+\/join$/.test(path)) return json(joinAnswer.status, joinAnswer.body);
  return json(404, { success: false, message: "not found" });
}
const lastList = () => [...calls].reverse().find((c) => c.url.startsWith("/panel/student/online-sessions?"))!.url;

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={["/?subject=1"]}><ToastProvider><StudentOnlineClasses /></ToastProvider></MemoryRouter></QueryClientProvider>);
}
const card = (title: string) => screen.getByText(title).closest("li") as HTMLElement;
const joinBtn = (title: string) => card(title).querySelector("button") as HTMLButtonElement | null;

beforeEach(() => {
  calls = []; listRows = MINE;
  joinAnswer = { status: 200, body: { success: true, data: { sessionId: 2, title: "جلسه 2", platform: "SKYROOM", platformLabel: null, joinUrl: SECRET_URL, accessNote: SECRET_NOTE, closesAt: "2026-11-12T06:00:00.000Z" }, meta: null } };
  vi.stubGlobal("fetch", vi.fn(async (i: RequestInfo | URL, init?: RequestInit) => server(i, init)));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("list and states", () => {
  it("asks only the teacher API (paged, upcoming first) and shows the main data of each session", async () => {
    mount();
    expect(await screen.findByText("جلسه 1")).toBeTruthy();
    expect(calls.every((c) => c.url.startsWith("/panel/student/"))).toBe(true);
    expect(lastList()).toMatch(/status=SCHEDULED/); expect(lastList()).toMatch(/from=\d{4}-\d{2}-\d{2}/); expect(lastList()).toMatch(/order=asc/); expect(lastList()).toMatch(/limit=10/);
    const c = card("جلسه 1").textContent!;
    expect(c).toContain("اول الف"); expect(c).toContain("ریاضی"); expect(c).toContain("اسکای‌روم"); expect(c).toMatch(/۰۸:۰۰/);
  });
  it("every state is shown from the server's answer: not yet / can enter / cancelled / done / ended / room off / no room", async () => {
    mount(); await screen.findByText("جلسه 1");
    expect(card("جلسه 1").textContent).toContain("هنوز زمان ورود نرسیده"); expect(card("جلسه 1").textContent).toContain("ورود از");
    expect(joinBtn("جلسه 1")!.disabled).toBe(true);
    expect(card("جلسه 2").textContent).toContain("ورود ممکن است"); expect(joinBtn("جلسه 2")!.disabled).toBe(false);
    expect(card("جلسه 3").textContent).toContain("لغو شده"); expect(card("جلسه 3").textContent).toContain("بیماری معلم"); expect(joinBtn("جلسه 3")).toBeNull();
    expect(card("جلسه 4").textContent).toContain("برگزار شد"); expect(joinBtn("جلسه 4")).toBeNull();
    expect(card("جلسه 5").textContent).toContain("زمان جلسه پایان یافته"); expect(joinBtn("جلسه 5")!.disabled).toBe(true);
    expect(card("جلسه 6").textContent).toContain("اتاق این جلسه غیرفعال است"); expect(joinBtn("جلسه 6")!.disabled).toBe(true);
    expect(card("جلسه 7").textContent).toContain("اتاقی ثبت نشده"); expect(joinBtn("جلسه 7")!.disabled).toBe(true);
  });
  it("filters through the API (status views) and NEVER sends a class or student id: the server decides whose sessions these are", async () => {
    mount(); const u = userEvent.setup(); await screen.findByText("جلسه 1");
    await u.click(screen.getByRole("button", { name: "لغوشده" }));
    await waitFor(() => expect(lastList()).toMatch(/status=CANCELLED/)); expect(lastList()).not.toMatch(/from=/); expect(lastList()).toMatch(/order=desc/);
    await u.click(screen.getByRole("button", { name: "برگزارشده" }));
    await waitFor(() => expect(lastList()).toMatch(/status=COMPLETED/));
    await u.click(screen.getByRole("button", { name: "همه" }));
    await waitFor(() => expect(lastList()).not.toMatch(/status=/));
    expect(calls.every((c) => !/classId|studentId|teacherId/.test(c.url))).toBe(true);
    expect(screen.queryByLabelText("کلاس")).toBeNull();
  });
  it("shows the teacher's name; sessions of another class never appear (the server does not send them)", async () => {
    mount(); await screen.findByText("جلسه 1");
    expect(card("جلسه 1").textContent).toContain("علی رضایی");
    expect(screen.queryByText("جلسه کلاس دیگر")).toBeNull();
  });
  it("shows an empty message and no management control at all", async () => {
    listRows = [];
    mount(); expect(await screen.findByText("برای این درس هنوز موردی ثبت نشده است.")).toBeTruthy();
    cleanup(); listRows = MINE; mount(); await screen.findByText("جلسه 1");
    const names = screen.getAllByRole("button").map((b) => b.textContent);
    expect(names.some((n) => /جدید|ویرایش|ثبت برگزارشد|ذخیره/.test(n ?? ""))).toBe(false);
    expect(names.filter((n) => n === "لغو")).toHaveLength(0);
  });
});

describe("entering a class", () => {
  it("a disabled button never calls the join endpoint", async () => {
    mount(); const u = userEvent.setup(); await screen.findByText("جلسه 1");
    await u.click(joinBtn("جلسه 1")!); await u.click(joinBtn("جلسه 5")!);
    expect(calls.some((c) => c.url.includes("/join"))).toBe(false);
  });
  it("inside the window: only the safe join endpoint of that session; the link is a new-tab https link; nothing private before or after", async () => {
    mount(); const u = userEvent.setup(); await screen.findByText("جلسه 2");
    expect(document.body.textContent).not.toMatch(/SecretRoom|محرمانه/);
    await u.click(joinBtn("جلسه 2")!);
    const a = (await screen.findByRole("link", { name: "ورود به کلاس" })) as HTMLAnchorElement;
    expect(calls.filter((c) => c.url.includes("/join")).map((c) => c.url)).toEqual(["/panel/student/online-sessions/2/join"]);
    expect(a.getAttribute("href")).toBe(SECRET_URL); expect(a.target).toBe("_blank"); expect(a.rel).toContain("noopener"); expect(a.rel).toContain("noreferrer");
    expect(document.body.textContent).toContain(SECRET_NOTE); // shown only inside the dialog, to the teacher who asked to enter
    await u.click(screen.getAllByRole("button", { name: "بستن" }).pop()!);
    await waitFor(() => expect(screen.queryByRole("link", { name: "ورود به کلاس" })).toBeNull());
    expect(document.body.textContent).not.toMatch(/SecretRoom|محرمانه/);
  });
  it("a refusal (window closed, cancelled, not his session) shows the server's message, no dialog, and the list is reloaded", async () => {
    mount(); const u = userEvent.setup(); await screen.findByText("جلسه 2");
    joinAnswer = { status: 403, body: { success: false, message: "زمان این جلسه به پایان رسیده است", code: "JOIN_ENDED" } };
    const before = calls.filter((c) => c.url.startsWith("/panel/student/online-sessions?")).length;
    await u.click(joinBtn("جلسه 2")!);
    expect(await screen.findByText("زمان این جلسه به پایان رسیده است")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "ورود به کلاس" })).toBeNull();
    await waitFor(() => expect(calls.filter((c) => c.url.startsWith("/panel/student/online-sessions?")).length).toBeGreaterThan(before));
    joinAnswer = { status: 404, body: { success: false, message: "جلسهٔ آنلاین پیدا نشد" } };
    await u.click(joinBtn("جلسه 2")!);
    expect(await screen.findByText("جلسهٔ آنلاین پیدا نشد")).toBeTruthy();
  });
  it("a link that is not https is never opened", async () => {
    joinAnswer = { status: 200, body: { success: true, data: { sessionId: 2, title: "جلسه 2", platform: "SKYROOM", platformLabel: null, joinUrl: "http://insecure.example.ir/x", accessNote: null, closesAt: "2026-11-12T06:00:00.000Z" }, meta: null } };
    mount(); const u = userEvent.setup(); await screen.findByText("جلسه 2");
    await u.click(joinBtn("جلسه 2")!);
    expect(await screen.findByText(/امن \(https\) نیست/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "ورود به کلاس" })).toBeNull();
  });
  it("personal login: no warning when the link was made for this user; a warning when the shared room link was handed out", async () => {
    mount(); const u = userEvent.setup(); await screen.findByText("جلسه 2");
    (joinAnswer.body as any).data.personalized = true; (joinAnswer.body as any).data.accessNote = null;
    await u.click(joinBtn("جلسه 2")!); await screen.findByRole("link", { name: "ورود به کلاس" });
    expect(document.body.textContent).not.toContain("ورود اختصاصی برای این اتاق فعال نیست");
    await u.click(screen.getAllByRole("button", { name: "بستن" }).at(-1)!);
    await waitFor(() => expect(screen.queryByRole("link", { name: "ورود به کلاس" })).toBeNull());
    (joinAnswer.body as any).data.personalized = false;
    await u.click(joinBtn("جلسه 2")!); await screen.findByRole("link", { name: "ورود به کلاس" });
    expect(document.body.textContent).toContain("ورود اختصاصی برای این اتاق فعال نیست");
  });
  it("no console output contains the link or the password", async () => {
    const spies = (["log", "error", "warn", "info"] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => {}));
    mount(); const u = userEvent.setup(); await screen.findByText("جلسه 2");
    await u.click(joinBtn("جلسه 2")!); await screen.findByRole("link", { name: "ورود به کلاس" });
    expect(JSON.stringify(spies.map((s) => s.mock.calls))).not.toMatch(/SecretRoom|محرمانه/);
  });
});

describe("access", () => {
  const user = (role: "TEACHER" | "STAFF" | "STUDENT" | "PARENT" | "ADMIN") => ({ id: 1, phone: null, studentCode: null, role, firstName: "a", lastName: "b", mustChangePassword: false, position: null, permissions: [] as string[] });
  it("the menu entry exists for students only (both menu lists); the parent has its own read-only entry", () => {
    for (const nf of [navFor, liveNavFor]) {
      expect(nf(user("STUDENT")).some((i) => i.to === "/panel/student/online-classes")).toBe(true);
      for (const r of ["STAFF", "TEACHER", "PARENT", "ADMIN"] as const) expect(nf(user(r)).some((i) => i.to.includes("/student/online-classes"))).toBe(false);
      expect(nf(user("PARENT")).some((i) => i.to === "/panel/parent/online-classes")).toBe(true); // read-only page of the child
    }
  });
  it("the route sits inside the STUDENT gate of App.tsx and not in the pages shared with parents; any other role is sent away", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    const at = app.indexOf('path="online-classes" element={<StudentOnlineClasses />}');
    expect(at).toBeGreaterThan(app.indexOf('<Route path="student" element={<RoleGate role="STUDENT" />}>'));
    expect(at).toBeLessThan(app.indexOf('<Route path="parent"'));
    expect(app.slice(app.indexOf("const studentPages"), app.indexOf("const studentPages") + 900)).not.toContain("StudentOnlineClasses");
    const tree = () => <MemoryRouter initialEntries={["/student/online-classes"]}><Routes><Route path="student" element={<RoleGate role="STUDENT" />}><Route path="online-classes" element={<p>PAGE</p>} /></Route><Route path="*" element={<p>ELSEWHERE</p>} /></Routes></MemoryRouter>;
    ROLE = "STUDENT"; const a = render(tree()); expect(screen.getByText("PAGE")).toBeTruthy(); a.unmount();
    for (const r of ["STAFF", "TEACHER", "PARENT", "ADMIN"]) { ROLE = r; const x = render(tree()); expect(screen.queryByText("PAGE")).toBeNull(); x.unmount(); }
    ROLE = "STUDENT";
  });
});
