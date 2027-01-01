// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { diffChanges } from "../components/tabs/FeaturesTab";
import { fail, loggedIn, mockApi, ok, renderApp, school } from "./helpers";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const features = (off: string[] = []) => {
  const mod = (key: string, label: string, roles: string[]) => ({ key, label, roles: roles.map((role) => ({ role, enabled: !off.includes(`${key}:${role}`) })), enabledCount: 0, totalCount: roles.length, fullyDisabled: false });
  const modules = [mod("grades", "نمرات", ["TEACHER", "STUDENT", "PARENT"]), mod("onlineSessions", "کلاس آنلاین", ["ADMIN", "STAFF", "TEACHER", "STUDENT", "PARENT"])];
  const total = 8, disabled = off.length;
  return { modules, summary: { enabledPairs: total - disabled, totalPairs: total, disabledPairs: disabled, fullyDisabledModules: [] } };
};

describe("contract features", () => {
  it("diffChanges keeps only the pairs that differ from the server", () => {
    const server = new Map([["a:ADMIN", true], ["a:STAFF", false], ["b:ADMIN", true]]);
    expect(diffChanges(server, new Map([["a:ADMIN", true], ["a:STAFF", true], ["b:ADMIN", false]]))).toEqual([{ moduleKey: "a", role: "STAFF", enabled: true }, { moduleKey: "b", role: "ADMIN", enabled: false }]);
    expect(diffChanges(server, new Map())).toEqual([]);
  });
  it("shows the real modules with one switch per role and the 'x of y' summary", async () => {
    mockApi({ ...loggedIn, "GET /schools/7": ok(school()), "GET /schools/7/features": ok(features(["onlineSessions:STUDENT"])) });
    renderApp(<App />, "/schools/7?tab=features");
    expect((await screen.findByTestId("features-summary")).textContent).toBe("۷ از ۸ امکان فعال است");
    expect(screen.getAllByRole("switch")).toHaveLength(8);
    expect(screen.getByRole("switch", { name: "کلاس آنلاین برای دانش‌آموز" }).getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("switch", { name: "نمرات برای معلم" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("switch", { name: "نمرات برای والدین" })).toBeTruthy();
    expect(screen.queryByRole("switch", { name: "نمرات برای مدیر" })).toBeNull(); // grades does not exist for ADMIN
  });
  it("nothing to save until something changes; saving sends ONLY the changed pairs", async () => {
    const calls = mockApi({ ...loggedIn, "GET /schools/7": ok(school()), "GET /schools/7/features": ok(features()), "PUT /schools/7/features": () => ({ body: ok({ changed: 2, ...features(["grades:TEACHER", "onlineSessions:PARENT"]) }) }) });
    renderApp(<App />, "/schools/7?tab=features");
    const save = await screen.findByRole("button", { name: "ذخیرهٔ امکانات" });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole("switch", { name: "نمرات برای معلم" })); await userEvent.click(screen.getByRole("switch", { name: "کلاس آنلاین برای والدین" }));
    expect(screen.getByTestId("features-summary").textContent).toBe("۶ از ۸ امکان فعال است"); expect(screen.getByText("۲ تغییر ذخیره‌نشده")).toBeTruthy();
    await userEvent.click(save);
    await waitFor(() => expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ changes: [{ moduleKey: "grades", role: "TEACHER", enabled: false }, { moduleKey: "onlineSessions", role: "PARENT", enabled: false }] }));
  });
  it("toggling back removes the change; 'revert' clears all changes", async () => {
    mockApi({ ...loggedIn, "GET /schools/7": ok(school()), "GET /schools/7/features": ok(features()) });
    renderApp(<App />, "/schools/7?tab=features");
    const sw = await screen.findByRole("switch", { name: "نمرات برای معلم" });
    await userEvent.click(sw); await userEvent.click(sw);
    expect(screen.queryByText(/تغییر ذخیره‌نشده/)).toBeNull();
    await userEvent.click(sw); await userEvent.click(screen.getByRole("button", { name: "بازگردانی" }));
    expect(sw.getAttribute("aria-checked")).toBe("true"); expect(screen.queryByText(/تغییر ذخیره‌نشده/)).toBeNull();
  });
  it("'all off' / 'all on' of a module change every role of it at once", async () => {
    mockApi({ ...loggedIn, "GET /schools/7": ok(school()), "GET /schools/7/features": ok(features()) });
    renderApp(<App />, "/schools/7?tab=features");
    await userEvent.click(await screen.findByRole("button", { name: "خاموش‌کردن همهٔ نقش‌های کلاس آنلاین" }));
    expect(screen.getByTestId("features-summary").textContent).toBe("۳ از ۸ امکان فعال است");
    await userEvent.click(screen.getByRole("button", { name: "روشن‌کردن همهٔ نقش‌های کلاس آنلاین" }));
    expect(screen.getByTestId("features-summary").textContent).toBe("۸ از ۸ امکان فعال است");
  });
  it("a server refusal is shown and the unsaved changes are kept", async () => {
    mockApi({ ...loggedIn, "GET /schools/7": ok(school()), "GET /schools/7/features": ok(features()), "PUT /schools/7/features": () => fail(400, "امکان «x» در کاتالوگ MADAR وجود ندارد") });
    renderApp(<App />, "/schools/7?tab=features");
    await userEvent.click(await screen.findByRole("switch", { name: "نمرات برای معلم" })); await userEvent.click(screen.getByRole("button", { name: "ذخیرهٔ امکانات" }));
    expect(await screen.findByText("امکان «x» در کاتالوگ MADAR وجود ندارد")).toBeTruthy(); expect(screen.getByText("۱ تغییر ذخیره‌نشده")).toBeTruthy();
  });
});
