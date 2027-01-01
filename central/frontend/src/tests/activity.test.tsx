// @vitest-environment jsdom
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { loggedIn, mockApi, ok, page, renderApp, school } from "./helpers";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const ev = (id: number, action: string, summary: string) => ({ id, action, actorName: "مالک مادر", summary, school: { id: 7, name: "دبستان نمونه" }, createdAt: "2026-12-22T09:00:00Z" });

describe("activity", () => {
  it("empty log: an empty state; with items: sentence, kind, actor", async () => {
    mockApi({ ...loggedIn, "GET /activity": ok([], page(0, 20)) });
    const a = renderApp(<App />, "/activity"); expect(await screen.findByText("فعالیتی پیدا نشد")).toBeTruthy(); a.unmount(); cleanup(); vi.unstubAllGlobals();
    mockApi({ ...loggedIn, "GET /activity": ok([ev(2, "FEATURES_CHANGED", "امکانات مدرسه تغییر کرد"), ev(1, "SCHOOL_CREATED", "مدرسه ثبت شد")], page(2, 20)) });
    renderApp(<App />, "/activity");
    expect(await screen.findByText("امکانات مدرسه تغییر کرد")).toBeTruthy(); expect(screen.getAllByText(/تغییر امکانات/).length).toBeGreaterThan(0);
  });
  it("filtering by kind asks the server", async () => {
    const calls = mockApi({ ...loggedIn, "GET /activity": ok([ev(1, "SCHOOL_CREATED", "مدرسه ثبت شد")], page(1, 20)) });
    renderApp(<App />, "/activity");
    await screen.findByText("مدرسه ثبت شد");
    await userEvent.selectOptions(screen.getByLabelText("نوع فعالیت"), "FEATURES_CHANGED");
    await waitFor(() => expect(calls.some((c) => c.search.includes("action=FEATURES_CHANGED"))).toBe(true));
  });
  it("the school's own tab asks only for that school's events", async () => {
    const calls = mockApi({ ...loggedIn, "GET /schools/7": ok(school()), "GET /activity": ok([ev(1, "SCHOOL_CREATED", "مدرسه ثبت شد")], page(1, 20)) });
    renderApp(<App />, "/schools/7?tab=activity");
    await screen.findByText("مدرسه ثبت شد");
    expect(calls.filter((c) => c.path === "/activity").every((c) => c.search.includes("schoolId=7"))).toBe(true);
  });
});
