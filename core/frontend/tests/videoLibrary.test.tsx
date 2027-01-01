// @vitest-environment jsdom
/**
 * Video library pages (student / teacher / admin) against an imitation of the API, plus the Aparat input rules.
 * Run:  npx vitest run tests/videoLibrary.test.tsx
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/auth/AuthContext", () => ({
  HOME_BY_ROLE: { ADMIN: "/panel/admin", STAFF: "/panel/admin", TEACHER: "/panel/teacher", STUDENT: "/panel/student", PARENT: "/panel/parent" },
  useAuth: () => ({ user: { role: "STUDENT", permissions: [] }, loading: false }),
  useCan: () => () => true,
}));

import { navFor } from "../src/components/panel/nav";
import { navFor as liveNavFor } from "../src/components/panel/PanelLayout";
import { ToastProvider } from "../src/components/ui/Toast";
import StudentVideoLibrary from "../src/pages/panel/student/StudentVideoLibrary";
import TeacherVideoLibrary from "../src/pages/panel/teacher/TeacherVideoLibrary";
import AdminVideoLibrary from "../src/pages/panel/admin/AdminVideoLibrary";
import { parseAparatInput } from "../src/lib/aparat";

const V = (id: number, over: Record<string, unknown> = {}) => ({
  id, title: "فیلم " + id, description: "شرح " + id, aparatHash: "hash" + id + "abc", embedUrl: "", watchUrl: "", isPublished: true,
  classId: 1, className: "اول الف", subjectId: 1, subjectTitle: "ریاضی", teacherId: 1, teacherName: "علی رضایی", createdAt: "2026-11-10T08:00:00.000Z", updatedAt: "2026-11-10T08:00:00.000Z", ...over,
});
let calls: { method: string; url: string; body?: any }[];
let list: any[];
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
function server(input: RequestInfo | URL, init?: RequestInit) {
  const url = new URL(String(input), "http://x"); const path = url.pathname.replace("/api/v1", "");
  const method = init?.method ?? "GET";
  calls.push({ method, url: path + url.search, body: init?.body ? JSON.parse(String(init.body)) : undefined });
  if (path.endsWith("/subject-categories")) return json(200, { success: true, data: { subjects: [{ id: 1, title: "ریاضی", total: 1 }, { id: 2, title: "فارسی", total: 1 }], unassigned: 0, total: 2 }, meta: null });
  if (method === "GET" && path.endsWith("/video-library")) return json(200, { success: true, data: list });
  if (method === "GET" && path === "/panel/admin/video-library/options") return json(200, { success: true, data: [{ id: 1, name: "اول الف", subjects: [{ id: 1, title: "ریاضی", teacherId: 1, teacherName: "علی رضایی" }] }] });
  if (method === "GET" && path === "/panel/teacher/classes") return json(200, { success: true, data: [{ id: 1, name: "اول الف", gradeLevel: 1, academicYear: "1405", studentCount: 2, isHomeroom: true, subjects: [{ id: 1, title: "ریاضی" }] }] });
  if (method === "POST" && path.endsWith("/video-library")) return json(201, { success: true, data: V(99), message: "ok" });
  return json(404, { success: false, message: "nf" });
}
const mount = (ui: JSX.Element) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={["/?subject=1"]}><ToastProvider>{ui}</ToastProvider></MemoryRouter></QueryClientProvider>);
beforeEach(() => { calls = []; list = [V(1), V(2, { subjectId: 2, subjectTitle: "فارسی" })]; vi.stubGlobal("fetch", vi.fn(async (i: any, init: any) => server(i, init))); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Aparat input rules (frontend copy)", () => {
  it("accepts link / embed / id and refuses everything else", () => {
    expect(parseAparatInput("https://www.aparat.com/v/abc123")).toEqual({ ok: true, hash: "abc123" });
    expect(parseAparatInput('<iframe src="https://www.aparat.com/video/video/embed/videohash/abc123/vt/frame"></iframe>')).toEqual({ ok: true, hash: "abc123" });
    for (const bad of ["https://evil.com/v/abc123", "<script>alert(1)</script>", '<iframe src="https://evil.com/x"></iframe>', "javascript:alert(1)", ""]) expect(parseAparatInput(bad).ok).toBe(false);
  });
});

describe("student page", () => {
  it("groups by lesson, shows title + description, loads the player only from the official Aparat address after a click", async () => {
    mount(<StudentVideoLibrary />);
    expect(await screen.findByRole("heading", { name: "ریاضی" })).toBeTruthy();
    expect(screen.queryByText("فیلم 2")).toBeNull(); // only the chosen subject (?subject=1) is shown
    expect(screen.getByText("شرح 1")).toBeTruthy();
    expect(document.querySelector("iframe")).toBeNull(); // nothing is loaded before the click
    await userEvent.setup().click(screen.getByRole("button", { name: /پخش فیلم: فیلم 1/ }));
    const f = document.querySelector("iframe")!;
    expect(f.getAttribute("src")).toBe("https://www.aparat.com/video/video/embed/videohash/hash1abc/vt/frame");
    expect(f.getAttribute("sandbox")).toBeTruthy();
    expect(calls.every((c) => c.method === "GET")).toBe(true);
    expect(calls.some((c) => c.url.includes("classId"))).toBe(false); // the class is never sent: the server decides
  });
  it("never trusts a bad id coming from data", async () => {
    list = [V(3, { aparatHash: '"><script>x' })];
    mount(<StudentVideoLibrary />);
    expect(await screen.findByText("شناسهٔ ویدئو نامعتبر است.")).toBeTruthy();
    expect(document.querySelector("iframe")).toBeNull();
  });
  it("empty state", async () => { list = []; mount(<StudentVideoLibrary />); expect(await screen.findByText(/هنوز موردی/)).toBeTruthy(); });
});

describe("teacher page", () => {
  it("validates before saving, then registers with the pasted link", async () => {
    mount(<TeacherVideoLibrary />); const u = userEvent.setup();
    await u.click(await screen.findByRole("button", { name: "ثبت فیلم جدید" }));
    const dlg = within(screen.getByRole("dialog"));
    await u.type(dlg.getByLabelText(/عنوان فیلم/), "جلسه اول");
    await u.type(dlg.getByLabelText(/لینک فیلم آپارات/), "https://evil.com/v/abc123");
    await u.click(dlg.getByRole("button", { name: "ثبت و انتشار" }));
    expect(await dlg.findByText(/آپارات نیست/)).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false); // nothing sent
    await u.clear(dlg.getByLabelText(/لینک فیلم آپارات/));
    await u.type(dlg.getByLabelText(/لینک فیلم آپارات/), "https://www.aparat.com/v/abc123");
    await u.click(dlg.getByRole("button", { name: "ثبت و انتشار" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    expect(calls.find((c) => c.method === "POST")!.body).toMatchObject({ title: "جلسه اول", classId: 1, subjectId: 1, aparat: "https://www.aparat.com/v/abc123", isPublished: true });
  });
});

describe("admin page + menus", () => {
  it("lists with filters (class / teacher / lesson / status)", async () => {
    mount(<AdminVideoLibrary />);
    await userEvent.setup().click(await screen.findByRole("button", { name: /ریاضی/ })); // the subject cards come first
    expect(await screen.findByText("فیلم 1")).toBeTruthy();
    for (const l of ["فیلتر کلاس", "فیلتر معلم", "فیلتر درس", "فیلتر وضعیت"]) expect(screen.getByLabelText(l)).toBeTruthy();
    await userEvent.setup().selectOptions(screen.getByLabelText("فیلتر وضعیت"), "false");
    await waitFor(() => expect(calls.some((c) => c.url.includes("isPublished=false"))).toBe(true));
  });
  it("menu entries exist in both menu definitions", () => {
    for (const f of [navFor, liveNavFor] as any[]) {
      expect(f({ role: "TEACHER", permissions: [] }).some((i: any) => i.to === "/panel/teacher/video-library")).toBe(true);
      expect(f({ role: "STUDENT", permissions: [] }).some((i: any) => i.to === "/panel/student/video-library")).toBe(true);
      expect(f({ role: "ADMIN", permissions: ["VIDEO_LIBRARY_VIEW"] }).some((i: any) => i.to === "/panel/admin/video-library")).toBe(true);
    }
  });
});
