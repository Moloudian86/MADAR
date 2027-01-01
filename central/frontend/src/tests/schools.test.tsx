// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { fail, loggedIn, mockApi, ok, page, renderApp, school } from "./helpers";
import { emptySchool, validateSchool } from "../components/SchoolForm";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("schools list", () => {
  it("shows the schools with status, subscription and installation state", async () => {
    mockApi({ ...loggedIn, "GET /schools": ok([
      school({ id: 1, name: "دبستان الف", status: "ACTIVE", installationId: "abc", subscription: { status: "ACTIVE", effectiveStatus: "ACTIVE", planName: null, startsAt: "2026-01-01", endsAt: "2027-01-01", notes: null, daysLeft: 10, endingSoon: true } }),
      school({ id: 2, name: "دبستان ب" })], page(2)) });
    renderApp(<App />, "/schools");
    const row = (await screen.findByRole("link", { name: "دبستان الف" })).closest("tr")!;
    expect(within(row).getAllByText("فعال").length).toBe(2); // school status + subscription status expect(within(row).getByText("۱۰ روز مانده")).toBeTruthy(); expect(within(row).getByText("متصل")).toBeTruthy();
    const row2 = screen.getByRole("link", { name: "دبستان ب" }).closest("tr")!;
    expect(within(row2).getByText("در انتظار فعال‌سازی")).toBeTruthy(); expect(within(row2).getByText("ثبت نشده")).toBeTruthy(); expect(within(row2).getByText("متصل نشده")).toBeTruthy();
  });
  it("no schools at all: a welcome empty state; with a filter: 'nothing found' and a way to clear it", async () => {
    mockApi({ ...loggedIn, "GET /schools": ok([], page(0)) });
    const a = renderApp(<App />, "/schools");
    expect(await screen.findByText("هنوز مدرسه‌ای ثبت نشده است")).toBeTruthy(); a.unmount(); cleanup();
    renderApp(<App />, "/schools?status=ACTIVE");
    expect(await screen.findByText("مدرسه‌ای با این شرایط پیدا نشد")).toBeTruthy(); expect(screen.getByRole("button", { name: "پاک‌کردن فیلترها" })).toBeTruthy();
  });
  it("typing in the search box asks the server (after a short pause); the filters too", async () => {
    const calls = mockApi({ ...loggedIn, "GET /schools": ok([school()], page(1)) });
    renderApp(<App />, "/schools");
    await screen.findByRole("link", { name: "دبستان نمونه" });
    await userEvent.type(screen.getByRole("searchbox"), "اصفهان");
    await waitFor(() => expect(calls.some((c) => c.path === "/schools" && c.search.includes("search=" + encodeURIComponent("اصفهان")))).toBe(true), { timeout: 2000 });
    expect(calls.filter((c) => c.search.includes("search=")).every((c) => c.search.includes(encodeURIComponent("اصفهان")))).toBe(true); // not one request per letter
    await userEvent.selectOptions(screen.getByLabelText("وضعیت مدرسه"), "SUSPENDED");
    await waitFor(() => expect(calls.some((c) => c.search.includes("status=SUSPENDED"))).toBe(true));
    await userEvent.selectOptions(screen.getByLabelText("اشتراک"), "ENDING_SOON");
    await waitFor(() => expect(calls.some((c) => c.search.includes("subscription=ENDING_SOON"))).toBe(true));
  });
  it("more than one page: the pager asks for the next page", async () => {
    const calls = mockApi({ ...loggedIn, "GET /schools": () => ({ body: ok([school()], page(40)) }) });
    renderApp(<App />, "/schools");
    await userEvent.click(await screen.findByRole("button", { name: /بعدی/ }));
    await waitFor(() => expect(calls.some((c) => c.search.includes("page=2"))).toBe(true));
  });
});

describe("register a school", () => {
  it("the validation rules (same as the server) are checked before sending", () => {
    expect(Object.keys(validateSchool(emptySchool)).sort()).toEqual(["contactName", "name", "phone"]);
    expect(validateSchool({ ...emptySchool, name: "مدرسه", phone: "۰۲۱-۱۲۳۴۵۶۷۸", contactName: "مسئول" })).toEqual({});
    expect(validateSchool({ ...emptySchool, name: "مدرسه", phone: "abc", contactName: "م", email: "x", contactEmail: "y@" })).toMatchObject({ phone: expect.any(String), contactName: expect.any(String), email: expect.any(String), contactEmail: expect.any(String) });
  });
  it("an incomplete form shows the mistakes and sends nothing", async () => {
    const calls = mockApi({ ...loggedIn });
    renderApp(<App />, "/schools/new");
    await userEvent.click(await screen.findByRole("button", { name: "ثبت مدرسه" }));
    expect((await screen.findAllByRole("alert")).length).toBeGreaterThanOrEqual(3);
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });
  it("a valid form is sent as typed (Persian digits allowed) and opens the new school", async () => {
    const calls = mockApi({ ...loggedIn, "POST /schools": () => ({ status: 201, body: ok(school({ id: 12 })) }), "GET /schools/12": ok(school({ id: 12 })) });
    renderApp(<App />, "/schools/new");
    await userEvent.type(await screen.findByLabelText(/نام مدرسه/), "دبستان تازه"); await userEvent.type(screen.getByLabelText(/تلفن مدرسه/), "۰۲۱۱۲۳۴۵۶۷۸"); await userEvent.type(screen.getByLabelText(/نام مسئول/), "آقای رضایی");
    await userEvent.click(screen.getByRole("button", { name: "ثبت مدرسه" }));
    expect(await screen.findByRole("heading", { name: "دبستان نمونه" })).toBeTruthy();
    const post = calls.find((c) => c.method === "POST")!; expect(post.path).toBe("/schools"); expect(post.body.name).toBe("دبستان تازه"); expect(post.body.status).toBeUndefined();
  });
  it("the server's field errors are shown next to the fields", async () => {
    mockApi({ ...loggedIn, "POST /schools": () => fail(400, "اطلاعات ارسال‌شده نامعتبر است", { errors: [{ field: "email", message: "ایمیل معتبر نیست" }] }) });
    renderApp(<App />, "/schools/new");
    await userEvent.type(await screen.findByLabelText(/نام مدرسه/), "دبستان"); await userEvent.type(screen.getByLabelText(/تلفن مدرسه/), "02112345678"); await userEvent.type(screen.getByLabelText(/نام مسئول/), "مسئول");
    await userEvent.click(screen.getByRole("button", { name: "ثبت مدرسه" }));
    expect(await screen.findByText("ایمیل معتبر نیست")).toBeTruthy();
  });
});

describe("school page", () => {
  it("shows the school, the read-only installation block, and changes the status with a reason", async () => {
    const calls = mockApi({ ...loggedIn, "GET /schools/7": ok(school({ status: "ACTIVE" })), "PATCH /schools/7/status": () => ({ body: ok(school({ status: "SUSPENDED" })) }) });
    renderApp(<App />, "/schools/7");
    expect(await screen.findByRole("heading", { name: "دبستان نمونه" })).toBeTruthy();
    expect(screen.getByText("هنوز متصل نشده")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "تغییر وضعیت" }));
    const dlg = await screen.findByRole("dialog");
    await userEvent.selectOptions(within(dlg).getByLabelText("وضعیت جدید"), "SUSPENDED"); await userEvent.type(within(dlg).getByLabelText(/دلیل/), "پرداخت نشده");
    await userEvent.click(within(dlg).getByRole("button", { name: "تغییر وضعیت" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ status: "SUSPENDED", reason: "پرداخت نشده" }));
  });
  it("a missing school and a broken address show clear messages", async () => {
    mockApi({ ...loggedIn, "GET /schools/99": () => fail(404, "مدرسه پیدا نشد") });
    const a = renderApp(<App />, "/schools/99"); expect(await screen.findByText("مدرسه پیدا نشد")).toBeTruthy(); a.unmount(); cleanup();
    renderApp(<App />, "/schools/abc"); expect(await screen.findByText("نشانی مدرسه معتبر نیست")).toBeTruthy();
  });
});
