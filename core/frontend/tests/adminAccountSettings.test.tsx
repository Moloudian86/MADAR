// @vitest-environment jsdom
/** «تنظیمات حساب کاربری» of the ADMIN: a free username field, a separate optional mobile number, honest error messages. Run: npx vitest run tests/adminAccountSettings.test.tsx */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

let USER: any;
let updateProfile: ReturnType<typeof vi.fn>;
vi.mock("../src/auth/AuthContext", () => ({ useAuth: () => ({ user: USER, updateProfile }) }));
vi.mock("../src/hooks/usePanelApi", () => ({ usePermissionCatalogue: () => ({ data: [] }) }));
import { ToastProvider } from "../src/components/ui/Toast";
import { FormError } from "../src/lib/api";
import AccountProfile from "../src/pages/panel/account/AccountProfile";

const admin = (o = {}) => ({ id: 1, role: "ADMIN", firstName: "علی", lastName: "مدیری", phone: "09120000555", username: null, studentCode: null, position: null, permissions: [], mustChangePassword: false, ...o });
const show = () => render(<ToastProvider><AccountProfile /></ToastProvider>);
afterEach(cleanup);

const oldBox = () => document.getElementById("pf-username-old") as HTMLInputElement;
const newBox = () => document.getElementById("pf-username-new") as HTMLInputElement;
const save = (u: ReturnType<typeof userEvent.setup>) => u.click(screen.getByRole("button", { name: /ذخیرهٔ تغییرات/ }));

describe("admin account settings", () => {
  it("has exactly three fields: new username, old username (read only, shows the current one), contact number", () => {
    USER = admin({ username: "school.boss" }); updateProfile = vi.fn(); show();
    expect(document.querySelectorAll("input").length).toBe(3);
    expect(screen.getByText("نام کاربری جدید")).toBeTruthy(); expect(screen.getByText("نام کاربری قدیم")).toBeTruthy();
    expect(screen.getByText(/شماره تماس ادمین برای کارهای متفرقه/)).toBeTruthy();
    expect(oldBox().value).toBe("school.boss"); expect(oldBox().readOnly).toBe(true); expect(newBox().readOnly).toBe(false);
    expect(screen.queryByLabelText(/رمز عبور/)).toBeNull();
  });
  it.each([["a national code", "0012345678"], ["Persian", "مدیر مدرسه".replace(" ", "-")], ["mixed", "Boss2026-ی"]])("sends %s as `username` only (the contact number is not sent)", async (_n, value) => {
    USER = admin(); updateProfile = vi.fn().mockResolvedValue(USER); show();
    const u = userEvent.setup(); await u.type(newBox(), value); await save(u);
    await waitFor(() => expect(updateProfile).toHaveBeenCalled());
    expect(updateProfile.mock.calls[0][0]).toEqual({ username: value });
  });
  it("changing only the contact number sends only the contact number", async () => {
    USER = admin({ username: "school.boss" }); updateProfile = vi.fn().mockResolvedValue(USER); show();
    const u = userEvent.setup(); const ph = document.getElementById("pf-phone")!; await u.clear(ph); await u.type(ph, "09129998877"); await save(u);
    await waitFor(() => expect(updateProfile).toHaveBeenCalled());
    expect(updateProfile.mock.calls[0][0]).toEqual({ phone: "09129998877" });
  });
  it("refuses an empty change, a too short name and forbidden characters with Persian messages", async () => {
    USER = admin(); updateProfile = vi.fn(); show(); const u = userEvent.setup();
    await save(u); expect(await screen.findByText("تغییری برای ذخیره وجود ندارد")).toBeTruthy();
    await u.type(newBox(), "ab"); await save(u); expect(await screen.findByText(/حداقل ۳ کاراکتر/)).toBeTruthy();
    await u.clear(newBox()); await u.type(newBox(), "a b@c"); await save(u); expect(await screen.findByText(/فاصله مجاز نیست/)).toBeTruthy();
    expect(updateProfile).not.toHaveBeenCalled();
  });
  it("a duplicate username shows the server's clear message", async () => {
    USER = admin(); updateProfile = vi.fn().mockRejectedValue(new FormError("این نام کاربری قبلاً استفاده شده است")); show();
    const u = userEvent.setup(); await u.type(newBox(), "taken.name"); await save(u);
    expect(await screen.findByText("این نام کاربری قبلاً استفاده شده است")).toBeTruthy();
  });
  it("an admin without a username yet is told he still logs in with the mobile number", () => {
    USER = admin(); updateProfile = vi.fn(); show(); expect(screen.getByText(/هنوز نام کاربری تعیین نشده/)).toBeTruthy();
  });
  it("a teacher keeps the old page: mobile is still the login name, no username fields", () => {
    USER = admin({ role: "TEACHER" }); updateProfile = vi.fn(); show();
    expect(newBox()).toBeNull();
    expect(screen.getByLabelText(/شمارهٔ موبایل \(نام کاربری ورود\)/)).toBeTruthy();
  });
});
