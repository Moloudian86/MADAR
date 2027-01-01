// @vitest-environment jsdom
/**
 * Task UX-1: the menus of all roles (order, removed «پیام‌ها» / «شهریه»), the admin keeps «پیام‌های صفحه عمومی», old addresses go home, active page is marked.
 * Run:  npx vitest run tests/panelMenus.test.tsx
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

let USER: any;
vi.mock("../src/auth/AuthContext", () => ({
  HOME_BY_ROLE: { ADMIN: "/panel/admin", STAFF: "/panel/admin", TEACHER: "/panel/teacher", STUDENT: "/panel/student", PARENT: "/panel/parent" },
  useAuth: () => ({ user: USER, loading: false, logout: async () => {} }),
  useCan: () => () => true,
}));

import App from "../src/App";
import { navFor, navGroupsFor } from "../src/components/panel/nav";
import { navFor as liveNavFor } from "../src/components/panel/PanelLayout";

const ALL = ["CLASSES_VIEW", "SCHEDULE_VIEW", "SUBJECTS_VIEW", "EXAMS_VIEW", "ONLINE_SESSIONS_VIEW", "VIDEO_LIBRARY_VIEW", "ENROLLMENTS_VIEW", "STUDENTS_VIEW", "PARENTS_VIEW", "STAFF_VIEW", "MESSAGES_VIEW", "NEWS_VIEW", "EVENTS_CREATE", "GALLERY_CREATE", "FACILITIES_VIEW", "HOMEPAGE_VIEW"];
const user = (role: string, permissions: string[] = []) => ({ id: 1, role, firstName: "علی", lastName: "رضایی", permissions, mustChangePassword: false });
const labels = (role: string, perms: string[] = []) => navFor(user(role, perms) as any).map((i) => i.label);

afterEach(() => cleanup());

describe("menu order", () => {
  it("student", () => expect(labels("STUDENT")).toEqual(["پروفایل", "کلاس‌های آنلاین", "فیلم‌های آموزشی", "تکالیف", "آزمون‌ها", "حضور و غیاب", "کارنامه", "نمرات", "برنامه هفتگی", "اطلاعیه‌ها", "حساب من", "تغییر رمز عبور"]));
  it("parent (read-only pages of the child, incl. online classes and videos)", () => expect(labels("PARENT")).toEqual(["پروفایل", "کلاس‌های آنلاین", "فیلم‌های آموزشی", "تکالیف", "آزمون‌ها", "حضور و غیاب", "کارنامه", "نمرات", "برنامه هفتگی", "اطلاعیه‌ها", "حساب من", "تغییر رمز عبور"]));
  it("teacher", () => expect(labels("TEACHER")).toEqual(["کلاس‌های من", "کلاس‌های آنلاین", "تکالیف", "آزمون‌ها", "فیلم‌های آموزشی", "حضور و غیاب", "ثبت نمرات", "برنامه هفتگی", "حساب من", "تغییر رمز عبور"]));
  it("admin: groups in the requested order", () => {
    const g = navGroupsFor(user("ADMIN", ALL) as any).map((x) => x.label);
    expect(g).toEqual(["نمای کلی", "مدیریت آموزشی و کلاس‌ها", "مدیریت کاربران", "مدیریت پیام‌های صفحه عمومی", "امور اجرایی و گزارش‌ها", "تنظیمات و دسترسی‌ها", "حساب کاربری"]);
  });
  it("the live layout uses the same menus", () => { for (const r of ["STUDENT", "PARENT", "TEACHER"]) expect(liveNavFor(user(r) as any)).toEqual(navFor(user(r) as any)); });
});

describe("«پیام‌ها» and «شهریه»", () => {
  it("are gone for student, parent and teacher", () => {
    for (const r of ["STUDENT", "PARENT", "TEACHER"]) expect(navFor(user(r) as any).some((i) => /messages|tuition/.test(i.to) || /پیام|شهریه/.test(i.label))).toBe(false);
  });
  it("the admin keeps the public-site messages, with its permission rule", () => {
    const i = navFor(user("ADMIN", ["MESSAGES_VIEW"]) as any).find((x) => x.to === "/panel/admin/messages")!;
    expect(i.label).toBe("پیام‌های صفحه عمومی");
    expect(navFor(user("STAFF", ["NEWS_VIEW"]) as any).some((x) => x.to.endsWith("/messages"))).toBe(false); // staff: only with the permission
  });
  it("staff see only what their permissions allow, in the grouped order", () => {
    const l = navFor(user("STAFF", ["STUDENTS_VIEW", "CLASSES_VIEW"]) as any).map((x) => x.label);
    expect(l).toEqual(["داشبورد", "مدیریت پایه‌های تحصیلی", "کلاس‌ها", "دانش‌آموزان", "حساب من", "تغییر رمز عبور"]);
  });
  it("the admin API / page for messages is untouched (route and API still in the code)", () => {
    expect(readFileSync("src/App.tsx", "utf8")).toMatch(/permission="MESSAGES_VIEW"[^\n]*path="messages" element=\{<AdminMessages/);
    expect(readFileSync("src/hooks/usePanelApi.ts", "utf8")).toContain("/contact?limit=10");
  });
});

describe("routes", () => {
  const qc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const at = (role: string, url: string, perms: string[] = []) => {
    USER = user(role, perms);
    vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ success: true, data: [] }), { status: 200, headers: { "Content-Type": "application/json" } })));
    return render(<QueryClientProvider client={qc()}><MemoryRouter initialEntries={[url]}><App /></MemoryRouter></QueryClientProvider>);
  };
  it("the old student messages address goes back to the student home", async () => { at("STUDENT", "/panel/student/messages"); expect(await screen.findByRole("navigation", { name: "منوی پنل" })).toBeTruthy(); expect(screen.queryByText("گفت‌وگو بین معلم", { exact: false })).toBeNull(); });
  it("the active page is marked (aria-current)", async () => {
    at("STUDENT", "/panel/student/homework");
    const cur = (await screen.findAllByRole("link")).filter((a) => a.getAttribute("aria-current") === "page");
    expect(cur.map((a) => a.textContent)).toEqual(["تکالیف"]);
  });
  it("desktop group headings appear for the admin menu", async () => {
    at("ADMIN", "/panel/admin", ALL);
    expect(await screen.findByText("مدیریت پیام‌های صفحه عمومی")).toBeTruthy();
  });
});
