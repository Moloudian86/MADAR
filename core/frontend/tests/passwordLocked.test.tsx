// @vitest-environment jsdom
/**
 * Password change switched off for student / parent / teacher: the menu entry is faded, a click only shows the message,
 * the direct page shows the same message and no form; admin and staff keep the normal link and form.
 * Run:  npx vitest run tests/passwordLocked.test.tsx
 */
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

let USER: any;
vi.mock("../src/auth/AuthContext", () => ({
  HOME_BY_ROLE: { ADMIN: "/panel/admin", STAFF: "/panel/admin", TEACHER: "/panel/teacher", STUDENT: "/panel/student", PARENT: "/panel/parent" },
  useAuth: () => ({ user: USER, loading: false, logout: async () => {}, changePassword: async () => USER }),
}));

import LockedPasswordItem, { PASSWORD_LOCKED_MESSAGE } from "../src/components/panel/LockedPasswordItem";
import { navFor } from "../src/components/panel/nav";
import { ToastProvider } from "../src/components/ui/Toast";
import AccountPassword from "../src/pages/panel/account/AccountPassword";

const u = (role: string, canChangePassword?: boolean) => ({ id: 1, role, firstName: "علی", lastName: "رضایی", permissions: [], mustChangePassword: false, canChangePassword });
const pwItem = (user: any) => navFor(user).find((i) => i.to === "/panel/account/password")!;
afterEach(cleanup);

describe("menu entry", () => {
  it.each(["STUDENT", "PARENT", "TEACHER"])("%s: the entry is locked", (role) => expect(pwItem(u(role, false)).locked).toBe(true));
  it.each(["ADMIN", "STAFF"])("%s: the entry stays a normal link", (role) => expect(pwItem(u(role, true)).locked).toBeFalsy());
  it("old server answers without the field -> normal link", () => expect(pwItem(u("STUDENT")).locked).toBeFalsy());
  it("a click shows the message and does not navigate", async () => {
    render(<ToastProvider><MemoryRouter><LockedPasswordItem className="x">تغییر رمز عبور</LockedPasswordItem></MemoryRouter></ToastProvider>);
    const b = screen.getByRole("button", { name: "تغییر رمز عبور" });
    expect(b.getAttribute("aria-disabled")).toBe("true");
    expect(b.className).toContain("opacity-40");
    await userEvent.click(b);
    expect(await screen.findByText("فعلاً امکان تغییر رمز عبور وجود ندارد")).toBeTruthy();
  });
});

describe("direct address /panel/account/password", () => {
  it("locked role: only the message, no form", () => {
    USER = u("STUDENT", false);
    render(<ToastProvider><MemoryRouter><AccountPassword /></MemoryRouter></ToastProvider>);
    expect(screen.getByText(PASSWORD_LOCKED_MESSAGE)).toBeTruthy();
    expect(screen.queryByLabelText(/رمز عبور جدید/)).toBeNull();
  });
  it("admin: the form is there", () => {
    USER = u("ADMIN", true);
    render(<ToastProvider><MemoryRouter><AccountPassword /></MemoryRouter></ToastProvider>);
    expect(screen.queryByText(PASSWORD_LOCKED_MESSAGE)).toBeNull();
    expect(screen.getAllByLabelText(/رمز عبور جدید/).length).toBeGreaterThan(0);
  });
});
