// @vitest-environment jsdom
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Dashboard from "../pages/Dashboard";
import { faNumber } from "../lib/fa";
import { loggedIn, mockApi, ok, renderApp } from "./helpers";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const base = { schools: { total: 0, active: 0, pending: 0, suspended: 0, inactive: 0 }, subscriptions: { endingSoonDays: 30, endingSoonCount: 0, expiredCount: 0, endingSoon: [] as any[] }, recentActivity: [] as any[] };

describe("dashboard shows real numbers", () => {
  it("an empty database: zeros, empty states and a way to register the first school (no invented numbers)", async () => {
    mockApi({ ...loggedIn, "GET /dashboard": ok(base) });
    renderApp(<Dashboard />);
    expect(await screen.findByText("هنوز مدرسه‌ای ثبت نشده است")).toBeTruthy();
    for (const l of ["کل مدارس", "مدارس فعال", "در انتظار فعال‌سازی", "تعلیق‌شده", "غیرفعال"]) expect(screen.getByTestId(`stat-${l}`).textContent).toBe("۰");
    expect(screen.getByText("هنوز فعالیتی ثبت نشده است")).toBeTruthy();
    expect(screen.getByText(/اشتراکی در ۳۰ روز آینده تمام نمی‌شود/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "ثبت اولین مدرسه" }).getAttribute("href")).toBe("/schools/new");
  });
  it("shows exactly the numbers the server sends (two different data sets give two different screens)", async () => {
    const mk = (n: number) => ({ ...base, schools: { total: 10 * n, active: 4 * n, pending: 3 * n, suspended: 2 * n, inactive: n } });
    mockApi({ ...loggedIn, "GET /dashboard": ok(mk(1)) });
    const a = renderApp(<Dashboard />);
    expect((await screen.findByTestId("stat-کل مدارس")).textContent).toBe(faNumber(10));
    expect(screen.getByTestId("stat-مدارس فعال").textContent).toBe(faNumber(4)); expect(screen.getByTestId("stat-غیرفعال").textContent).toBe(faNumber(1));
    a.unmount(); cleanup(); vi.unstubAllGlobals();
    mockApi({ ...loggedIn, "GET /dashboard": ok(mk(7)) });
    renderApp(<Dashboard />);
    expect((await screen.findByTestId("stat-کل مدارس")).textContent).toBe(faNumber(70));
    expect(screen.getByTestId("stat-مدارس فعال").textContent).toBe(faNumber(28)); expect(screen.queryByText("هنوز مدرسه‌ای ثبت نشده است")).toBeNull();
  });
  it("lists subscriptions that end soon (name, date, days left) and counts expired ones", async () => {
    mockApi({ ...loggedIn, "GET /dashboard": ok({ ...base, schools: { ...base.schools, total: 2, active: 2 }, subscriptions: { endingSoonDays: 30, endingSoonCount: 2, expiredCount: 3, endingSoon: [
      { schoolId: 4, schoolName: "مدرسهٔ الف", schoolStatus: "ACTIVE", endsAt: "2026-12-25", daysLeft: 3, status: "ACTIVE" }, { schoolId: 9, schoolName: "مدرسهٔ ب", schoolStatus: "ACTIVE", endsAt: "2027-01-10", daysLeft: 19, status: "TRIAL" }] } }) });
    renderApp(<Dashboard />);
    const link = await screen.findByRole("link", { name: "مدرسهٔ الف" });
    expect(link.getAttribute("href")).toBe("/schools/4?tab=subscription");
    expect(screen.getByText("۳ روز مانده")).toBeTruthy(); expect(screen.getByText("۱۹ روز مانده")).toBeTruthy(); expect(screen.getByText("۳ منقضی")).toBeTruthy();
  });
  it("recent activity shows the sentence, the actor and links to the school", async () => {
    mockApi({ ...loggedIn, "GET /dashboard": ok({ ...base, schools: { ...base.schools, total: 1, pending: 1 }, recentActivity: [{ id: 1, action: "SCHOOL_CREATED", actorName: "مالک مادر", summary: "مدرسهٔ «دبستان الف» ثبت شد", school: { id: 3, name: "دبستان الف" }, createdAt: "2026-12-22T09:00:00Z" }] }) });
    renderApp(<Dashboard />);
    expect(await screen.findByText("مدرسهٔ «دبستان الف» ثبت شد")).toBeTruthy();
    const item = screen.getByText("مدرسهٔ «دبستان الف» ثبت شد").closest("li")!;
    expect(within(item).getByRole("link", { name: "دبستان الف" }).getAttribute("href")).toBe("/schools/3");
    expect(within(item).getByText(/ثبت مدرسه/)).toBeTruthy();
  });
  it("a server error is shown with a retry button, not a blank page", async () => {
    mockApi({ ...loggedIn, "GET /dashboard": () => ({ status: 500, body: { success: false, message: "خطای داخلی سرور" } }) });
    renderApp(<Dashboard />);
    expect(await screen.findByText("خطای داخلی سرور")).toBeTruthy(); expect(screen.getByRole("button", { name: "تلاش دوباره" })).toBeTruthy();
  });
});
