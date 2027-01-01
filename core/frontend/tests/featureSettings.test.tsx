// @vitest-environment jsdom
/**
 * Site features, website side: the menus follow the flags (per role, independent) and a disabled page shows a notice.
 * The flags are OWNER-CONTROLLED: the school admin has no page, menu item, route or request for changing them (guarded below).
 * Run:  npx vitest run tests/featureSettings.test.tsx
 */
import fs from "fs";
import path from "path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let USER: any;
vi.mock("../src/auth/AuthContext", () => ({
  HOME_BY_ROLE: { ADMIN: "/panel/admin", STAFF: "/panel/admin", TEACHER: "/panel/teacher", STUDENT: "/panel/student", PARENT: "/panel/parent" },
  useAuth: () => ({ user: USER, loading: false, logout: async () => {} }),
  useCan: () => () => true,
}));

import GuardedOutlet from "../src/components/panel/GuardedOutlet";
import { moduleOfPath, navFor } from "../src/components/panel/nav";
import { ToastProvider } from "../src/components/ui/Toast";

const ALLP = ["CLASSES_VIEW", "SCHEDULE_VIEW", "SUBJECTS_VIEW", "EXAMS_VIEW", "ONLINE_SESSIONS_VIEW", "VIDEO_LIBRARY_VIEW", "ENROLLMENTS_VIEW", "STUDENTS_VIEW", "PARENTS_VIEW", "STAFF_VIEW", "MESSAGES_VIEW", "NEWS_VIEW", "EVENTS_CREATE", "GALLERY_CREATE", "FACILITIES_VIEW", "HOMEPAGE_VIEW"];
const user = (role: string) => ({ id: 1, role, firstName: "علی", lastName: "رضایی", permissions: role === "ADMIN" || role === "STAFF" ? ALLP : [], mustChangePassword: false });
const labels = (role: string, hidden: string[] = []) => navFor(user(role) as any, { hidden, disabled: [] }).map((i) => i.label);

describe("menus follow the flags", () => {
  it("no flags = the full menu (nothing changes by default)", () => {
    expect(navFor(user("STUDENT") as any)).toEqual(navFor(user("STUDENT") as any, { hidden: [], disabled: [] }));
    expect(labels("STUDENT")).toContain("نمرات");
  });
  it("hiding grades removes only «نمرات» of that role's menu; the other items stay", () => {
    const base = labels("STUDENT"); const hid = labels("STUDENT", ["grades"]);
    expect(base.filter((l) => !hid.includes(l))).toEqual(["نمرات"]);
    expect(labels("TEACHER", ["grades"]).includes("ثبت نمرات")).toBe(false);
  });
  it("one flag set hides the same part in several menus of the same role (the server holds one list per role)", () => {
    const hid = labels("PARENT", ["onlineSessions", "videoLibrary"]);
    expect(hid).not.toContain("کلاس‌های آنلاین"); expect(hid).not.toContain("فیلم‌های آموزشی"); expect(hid).toContain("نمرات");
  });
  it("admin area: parts follow the permission-group keys", () => {
    const hid = labels("ADMIN", ["classes", "onlineSessions", "people", "news", "homepage"]);
    expect(hid).not.toContain("کلاس‌ها"); expect(hid).not.toContain("مدیریت پایه‌های تحصیلی"); expect(hid).not.toContain("دانش‌آموزان"); expect(hid).not.toContain("والدین");
    expect(hid).toContain("مدیریت دسترسی‌ها");
    const every = ["classes", "schedule", "subjects", "exams", "onlineSessions", "videoLibrary", "enrollments", "people", "staff", "messages", "news", "events", "gallery", "facilities", "homepage", "grades", "reportCard", "homework", "attendance", "announcements"];
  });
  it("nobody has «مدیریت امکانات سایت» in the menu any more (owner-controlled)", () => {
    for (const role of ["ADMIN", "STAFF", "TEACHER", "STUDENT", "PARENT"]) expect(labels(role).join("|")).not.toContain("امکانات سایت");
    expect(labels("ADMIN")).toContain("مدیریت دسترسی‌ها"); // the school's own permission screen stays
  });
  it("addresses are mapped to their part from the same menu (no second list)", () => {
    expect(moduleOfPath("STUDENT", "/panel/student/grades")).toBe("grades");
    expect(moduleOfPath("TEACHER", "/panel/teacher/exams/12")).toBe("exams");
    expect(moduleOfPath("PARENT", "/panel/parent/online-classes")).toBe("onlineSessions");
    expect(moduleOfPath("ADMIN", "/panel/admin/features")).toBeNull(); // no such page any more
    expect(moduleOfPath("ADMIN", "/panel/admin")).toBeNull();
  });
});

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let flags: { hidden: string[]; disabled: string[] };
beforeEach(() => {
  flags = { hidden: [], disabled: [] };
  vi.stubGlobal("fetch", vi.fn(async (input: any, init?: any) => {
    const path = new URL(String(input), "http://x").pathname.replace("/api/v1", "");
    if (path === "/panel/features") return json(200, { success: true, data: flags, meta: null });
    return json(404, { success: false, message: "nf" });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const wrap = (ui: any, path: string) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[path]}><ToastProvider>{ui}</ToastProvider></MemoryRouter></QueryClientProvider>);
const gate = (path: string) => wrap(<Routes><Route element={<GuardedOutlet />}><Route path="/panel/student/grades" element={<p>صفحهٔ نمرات</p>} /><Route path="/panel/student/schedule" element={<p>صفحهٔ برنامه</p>} /></Route></Routes>, path);

describe("a disabled page shows a notice", () => {
  it("normal: the page opens", async () => { USER = user("STUDENT"); gate("/panel/student/grades"); expect(await screen.findByText("صفحهٔ نمرات")).toBeTruthy(); });
  it("only hidden from the menu: the page still opens (function kept)", async () => { USER = user("STUDENT"); flags = { hidden: ["grades"], disabled: [] }; gate("/panel/student/grades"); expect(await screen.findByText("صفحهٔ نمرات")).toBeTruthy(); });
  it("disabled: a notice instead of the page, other pages still open", async () => {
    USER = user("STUDENT"); flags = { hidden: ["grades"], disabled: ["grades"] };
    gate("/panel/student/grades");
    expect(await screen.findByText("این بخش غیرفعال است")).toBeTruthy();
    expect(screen.queryByText("صفحهٔ نمرات")).toBeNull();
    cleanup(); gate("/panel/student/schedule");
    expect(await screen.findByText("صفحهٔ برنامه")).toBeTruthy();
  });
});

describe("the school admin has no way to change owner-controlled settings", () => {
  const src = (...p: string[]) => path.join(__dirname, "..", "src", ...p);
  const allSource = (dir = src()): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? allSource(path.join(dir, d.name)) : /\.(tsx?|css)$/.test(d.name) ? [path.join(dir, d.name)] : []));
  it("the feature-management page file is gone and no route / hook / request mentions it", () => {
    expect(fs.existsSync(src("pages", "panel", "admin", "AdminFeatures.tsx"))).toBe(false);
    const hits = allSource().filter((f) => /AdminFeatures|feature-settings|useSaveFeatureSetting|useFeatureSettings/.test(fs.readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });
  it("the website never sends identity fields (name / short name / type / logo) or writes /school-info", () => {
    const hits = allSource().filter((f) => /apiSend\(\s*["'](PUT|POST|PATCH|DELETE)["']\s*,\s*["'`]\/(school-info|brand)/.test(fs.readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });
  it("what stays: the person's own flags are still read (GET /panel/features) and applied to menus and pages", () => {
    const hooks = fs.readFileSync(src("hooks", "usePanelApi.ts"), "utf8");
    expect(hooks).toContain('"/panel/features"');
  });
});
