// @vitest-environment jsdom
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { validateSubscription } from "../components/tabs/SubscriptionTab";
import { loggedIn, mockApi, ok, renderApp, school } from "./helpers";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("subscription", () => {
  it("date rules", () => {
    expect(validateSubscription({ startsAt: "2026-01-01", endsAt: "2026-01-01" })).toEqual({});
    expect(validateSubscription({ startsAt: "2026-01-02", endsAt: "2026-01-01" }).endsAt).toBeTruthy();
    expect(validateSubscription({ startsAt: "", endsAt: "" })).toMatchObject({ startsAt: expect.any(String), endsAt: expect.any(String) });
  });
  it("no subscription yet: says so, and saving sends the chosen values", async () => {
    const calls = mockApi({ ...loggedIn, "GET /schools/7": ok(school()), "PUT /schools/7/subscription": () => ({ body: ok({}) }) });
    renderApp(<App />, "/schools/7?tab=subscription");
    expect(await screen.findByText(/هنوز اشتراکی ثبت نشده/)).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText(/وضعیت اشتراک/), "ACTIVE"); await userEvent.type(screen.getByLabelText("نام طرح"), "سالانه");
    await userEvent.click(screen.getByRole("button", { name: "ذخیرهٔ اشتراک" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PUT")).toBeTruthy());
    const body = calls.find((c) => c.method === "PUT")!.body; expect(body.status).toBe("ACTIVE"); expect(body.planName).toBe("سالانه"); expect(body.startsAt).toMatch(/^\d{4}-\d{2}-\d{2}$/); expect(body.endsAt >= body.startsAt).toBe(true);
  });
  it("an end date before the start date is refused on the page", async () => {
    const calls = mockApi({ ...loggedIn, "GET /schools/7": ok(school()) });
    renderApp(<App />, "/schools/7?tab=subscription");
    const end = await screen.findByLabelText(/تاریخ پایان/); const start = screen.getByLabelText(/تاریخ شروع/);
    await userEvent.clear(start); await userEvent.type(start, "2026-12-30"); await userEvent.clear(end); await userEvent.type(end, "2026-12-01");
    await userEvent.click(screen.getByRole("button", { name: "ذخیرهٔ اشتراک" }));
    expect(await screen.findByText("تاریخ پایان نباید قبل از تاریخ شروع باشد")).toBeTruthy(); expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });
  it("shows today's real state: a lapsed ACTIVE subscription is explained as expired", async () => {
    mockApi({ ...loggedIn, "GET /schools/7": ok(school({ subscription: { status: "ACTIVE", effectiveStatus: "EXPIRED", planName: "سالانه", startsAt: "2025-01-01", endsAt: "2025-12-31", notes: null, daysLeft: -356, endingSoon: false } })) });
    renderApp(<App />, "/schools/7?tab=subscription");
    expect(await screen.findByText("منقضی", { selector: "span" })).toBeTruthy(); expect(screen.getByText(/چون تاریخ پایان گذشته/)).toBeTruthy(); expect(screen.getByText("۳۵۶ روز پیش به پایان رسیده")).toBeTruthy();
  });
});
