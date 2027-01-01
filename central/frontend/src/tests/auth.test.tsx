// @vitest-environment jsdom
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { OWNER, fail, loggedIn, loggedOut, mockApi, ok, page, renderApp } from "./helpers";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const emptyDash = { schools: { total: 0, active: 0, pending: 0, suspended: 0, inactive: 0 }, subscriptions: { endingSoonDays: 30, endingSoonCount: 0, expiredCount: 0, endingSoon: [] }, recentActivity: [] };

describe("login and protection", () => {
  it("a visitor who is not logged in is sent to the login page for ANY address, and nothing private is requested", async () => {
    const calls = mockApi({ ...loggedOut });
    renderApp(<App />, "/schools/5");
    expect(await screen.findByRole("heading", { name: "ورود به MADAR Central" })).toBeTruthy();
    expect(calls.map((c) => c.path)).toEqual(["/auth/me"]);
  });
  it("the login form starts empty: no built-in username or password", async () => {
    mockApi({ ...loggedOut });
    renderApp(<App />, "/login");
    const user = await screen.findByLabelText(/نام کاربری/); const pass = screen.getByLabelText(/رمز عبور/);
    expect((user as HTMLInputElement).value).toBe(""); expect((pass as HTMLInputElement).value).toBe(""); expect(pass.getAttribute("type")).toBe("password");
  });
  it("empty fields are refused before anything is sent", async () => {
    const calls = mockApi({ ...loggedOut });
    renderApp(<App />, "/login");
    await userEvent.click(await screen.findByRole("button", { name: "ورود" }));
    expect(await screen.findByRole("alert")).toBeTruthy(); expect(calls.some((c) => c.path === "/auth/login")).toBe(false);
  });
  it("a wrong password shows the server's message and stays on the login page", async () => {
    mockApi({ ...loggedOut, "POST /auth/login": () => fail(401, "نام کاربری یا رمز عبور اشتباه است، یا حساب موقتاً قفل شده است") });
    renderApp(<App />, "/login");
    await userEvent.type(await screen.findByLabelText(/نام کاربری/), "owner"); await userEvent.type(screen.getByLabelText(/رمز عبور/), "bad-password1");
    await userEvent.click(screen.getByRole("button", { name: "ورود" }));
    expect(await screen.findByText(/نام کاربری یا رمز عبور اشتباه است/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "ورود به MADAR Central" })).toBeTruthy();
  });
  it("a correct login opens the dashboard and the password is only sent to /auth/login", async () => {
    const calls = mockApi({ ...loggedOut, "POST /auth/login": ok({ owner: OWNER }), "GET /dashboard": ok(emptyDash) });
    renderApp(<App />, "/login");
    await userEvent.type(await screen.findByLabelText(/نام کاربری/), "owner"); await userEvent.type(screen.getByLabelText(/رمز عبور/), "Str0ng-Passw0rd!");
    await userEvent.click(screen.getByRole("button", { name: "ورود" }));
    expect(await screen.findByRole("heading", { name: "داشبورد" })).toBeTruthy();
    expect(calls.filter((c) => JSON.stringify(c.body ?? "").includes("Str0ng")).map((c) => c.path)).toEqual(["/auth/login"]);
  });
  it("a logged-in owner sees the panel with their name, and logout returns to the login page", async () => {
    mockApi({ ...loggedIn, "GET /dashboard": ok(emptyDash), "POST /auth/logout": ok(null) });
    renderApp(<App />, "/");
    expect(await screen.findByRole("heading", { name: "داشبورد" })).toBeTruthy();
    expect(screen.getAllByText("مالک مادر").length).toBeGreaterThan(0);
    await userEvent.click(screen.getAllByRole("button", { name: /خروج از حساب/ })[0]);
    expect(await screen.findByRole("heading", { name: "ورود به MADAR Central" })).toBeTruthy();
  });
  it("when the server ends the session in the middle of work, the owner is sent to the login page", async () => {
    let n = 0;
    mockApi({ ...loggedIn, "GET /schools": () => (n++ === 0 ? { body: ok([], page(0)) } : fail(401, "نشست شما معتبر نیست")) });
    renderApp(<App />, "/schools");
    expect(await screen.findByText("هنوز مدرسه‌ای ثبت نشده است")).toBeTruthy();
    await userEvent.type(screen.getByRole("searchbox"), "abc");
    await waitFor(() => expect(screen.getByRole("heading", { name: "ورود به MADAR Central" })).toBeTruthy(), { timeout: 3000 });
  });
});
