// @vitest-environment jsdom
/** Dynamic academic grades (admin page + the forms that use the list) and the plain two-field login page. Run: npx vitest run tests/gradeLevelsAndLogin.test.tsx */
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls: { method: string; url: string; body?: any }[] = [];
let GRADES: any[];
let FAIL_DELETE: string | null = null;
vi.mock("../src/auth/AuthContext", () => ({ useAuth: () => ({ user: null, login: vi.fn() }), useCan: () => () => true, HOME_BY_ROLE: {} }));
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "../src/components/ui/Toast";
import AdminGradeLevels from "../src/pages/panel/admin/AdminGradeLevels";
import Enrollment from "../src/pages/Enrollment";
import Login from "../src/pages/Login";

const usage = (o = {}) => ({ classes: 0, students: 0, subjects: 0, enrollments: 0, ...o });
const mk = (id: number, name: string, extra = {}) => ({ id, level: id, name, sortOrder: id, isActive: true, usage: usage(), ...extra });

beforeEach(() => {
  calls.length = 0; FAIL_DELETE = null;
  GRADES = [mk(1, "هفتم"), mk(2, "هشتم", { usage: usage({ classes: 1, students: 12 }) }), mk(3, "نهم", { isActive: false })];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET"; const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url, body });
    const ok = (data: unknown, status = 200) => new Response(JSON.stringify({ success: true, data }), { status, headers: { "Content-Type": "application/json" } });
    if (method === "DELETE") return FAIL_DELETE ? new Response(JSON.stringify({ success: false, message: FAIL_DELETE }), { status: 409, headers: { "Content-Type": "application/json" } }) : ok(null);
    if (method === "POST") { const g = mk(GRADES.length + 1, body.name, { isActive: body.isActive }); GRADES = [...GRADES, g]; return ok(g, 201); }
    if (method === "PUT") { GRADES = body.ids.map((id: number) => GRADES.find((g) => g.id === id)); return ok(GRADES); }
    if (method === "PATCH") { const id = Number(url.split("/").pop()); GRADES = GRADES.map((g) => (g.id === id ? { ...g, ...body } : g)); return ok(GRADES.find((g) => g.id === id)); }
    return ok(GRADES); // GET /grade-levels and /panel/admin/grade-levels
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const wrap = (ui: JSX.Element) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><MemoryRouter>{ui}</MemoryRouter></ToastProvider></QueryClientProvider>);

describe("admin: «مدیریت پایه‌های تحصیلی»", () => {
  it("lists the school's own grades (no fixed list), with status and what depends on each", async () => {
    wrap(<AdminGradeLevels />);
    expect(await screen.findByText("هفتم")).toBeTruthy(); expect(screen.getByText("هشتم")).toBeTruthy(); expect(screen.getByText("نهم")).toBeTruthy();
    expect(screen.queryByText("ششم")).toBeNull(); // not hard-coded
    expect(screen.getByText("1 کلاس، 12 دانش‌آموز".replace(/\d+/g, (d) => d)) ).toBeTruthy();
    expect(screen.getByText("غیرفعال")).toBeTruthy();
  });
  it("adds a new grade", async () => {
    wrap(<AdminGradeLevels />); const u = userEvent.setup();
    await u.click(await screen.findByRole("button", { name: /پایهٔ جدید/ }));
    await u.type(screen.getByLabelText(/نام پایه/), "دهم"); await u.click(screen.getByRole("button", { name: "ذخیره" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.body.name === "دهم")).toBe(true));
  });
  it("renames a grade and changes the order (▲)", async () => {
    wrap(<AdminGradeLevels />); const u = userEvent.setup(); await screen.findByText("هفتم");
    await u.click(screen.getAllByRole("button", { name: "ویرایش" })[0]);
    const f = screen.getByLabelText(/نام پایه/); await u.clear(f); await u.type(f, "هفتم ممتاز"); await u.click(screen.getByRole("button", { name: "ذخیره" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PATCH" && c.url.endsWith("/1") && c.body.name === "هفتم ممتاز")).toBe(true));
    await u.click(await screen.findByRole("button", { name: "بالا بردن پایهٔ هشتم" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ ids: [2, 1, 3] }));
  });
  it("deletes a grade without dependents; a blocked delete shows the clear server message and nothing else changes", async () => {
    wrap(<AdminGradeLevels />); const u = userEvent.setup(); await screen.findByText("هفتم");
    vi.stubGlobal("confirm", () => true);
    await u.click(screen.getAllByRole("button", { name: "حذف" })[0]);
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE" && c.url.endsWith("/1"))).toBe(true));
    FAIL_DELETE = "پایهٔ «هشتم» حذف نمی‌شود چون اطلاعات وابسته دارد (1 کلاس، 12 دانش‌آموز). اگر نمی‌خواهید دیگر استفاده شود، آن را غیرفعال کنید";
    await u.click(screen.getAllByRole("button", { name: "حذف" })[1]);
    expect(await screen.findByText(/حذف نمی‌شود چون اطلاعات وابسته دارد/)).toBeTruthy();
  });
});

describe("forms use the saved list", () => {
  it("the public enrollment form offers ONLY the active grades of the school", async () => {
    wrap(<Enrollment />);
    const sel = (await screen.findByLabelText(/پایهٔ تحصیلی/)) as HTMLSelectElement;
    await waitFor(() => expect(within(sel).queryByText("پایهٔ هفتم")).toBeTruthy());
    const opts = Array.from(sel.options).map((o) => o.textContent);
    expect(opts).toContain("پایهٔ هفتم"); expect(opts).toContain("پایهٔ هشتم");
    expect(opts).not.toContain("پایهٔ نهم"); // inactive
    expect(opts.some((o) => o?.includes("ششم"))).toBe(false); // the old hard-coded list is gone
  });
});

describe("login page", () => {
  it("shows only the two titles «نام کاربری» and «رمز عبور»; no placeholder, no explanation", () => {
    const { container } = wrap(<Login />);
    const labels = Array.from(container.querySelectorAll("label")).map((l) => l.textContent?.replace(/\s|\*/g, ""));
    expect(labels).toEqual(["نامکاربری", "رمزعبور"]);
    const inputs = Array.from(container.querySelectorAll("input"));
    expect(inputs.length).toBe(2);
    for (const i of inputs) expect(i.getAttribute("placeholder")).toBeNull();
    const text = container.textContent ?? "";
    for (const bad of ["کد ملی", "موبایل", "کد دانش‌آموزی", "شمارهٔ", "مدیر با", "رمز اولیه"]) expect(text.includes(bad)).toBe(false);
    expect(container.querySelector("p")).toBeNull();
  });
});
