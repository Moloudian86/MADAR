// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { loggedIn, mockApi, ok, renderApp, school } from "./helpers";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const RAW = "MADAR-7KQ2-XH4P-9WZD-M3TB-C8VN-52FA";
const item = (over: Record<string, unknown> = {}) => ({ id: 1, hint: "52FA", status: "ACTIVE", expiresAt: "2027-01-05T10:00:00.000Z", usedAt: null, revokedAt: null, createdAt: "2026-12-22T10:00:00.000Z", createdBy: "مالک مادر", ...over });

describe("activation codes", () => {
  it("with no code: an empty state; making one asks for the validity and shows the code ONCE", async () => {
    let list: any[] = [];
    const calls = mockApi({ ...loggedIn, "GET /schools/7": ok(school()), "GET /schools/7/activation-codes": () => ({ body: ok(list) }),
      "POST /schools/7/activation-codes": () => { list = [item()]; return { status: 201, body: ok({ ...item(), code: RAW }) }; } });
    renderApp(<App />, "/schools/7?tab=codes");
    expect(await screen.findByText("هنوز کدی ساخته نشده است")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /ساخت کد جدید/ }));
    const dlg = await screen.findByRole("dialog");
    await userEvent.selectOptions(within(dlg).getByLabelText("مدت اعتبار"), "30");
    await userEvent.click(within(dlg).getByRole("button", { name: "ساخت کد" }));
    expect((await screen.findByTestId("raw-code")).textContent).toBe(RAW);
    expect(screen.getByText(/فقط همین یک بار نمایش داده می‌شود/)).toBeTruthy();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ expiresInDays: 30 });
    await userEvent.click(screen.getByRole("button", { name: "کپی کردم، بستن" }));
    await waitFor(() => expect(screen.queryByTestId("raw-code")).toBeNull());
    expect(document.body.textContent).not.toContain(RAW); // gone for good
    expect(screen.getByText(/…52FA/)).toBeTruthy(); // only the last 4 characters remain visible
  });
  it("the list never contains a full code or a hash; a usable code blocks making another one", async () => {
    mockApi({ ...loggedIn, "GET /schools/7": ok(school()), "GET /schools/7/activation-codes": ok([item(), item({ id: 2, hint: "AAAA", status: "REVOKED", revokedAt: "2026-12-21T10:00:00Z" })]) });
    renderApp(<App />, "/schools/7?tab=codes");
    await screen.findByText(/…52FA/);
    expect(document.body.textContent).not.toMatch(/MADAR-[A-Z0-9]{4}-[A-Z0-9]{4}/);
    expect((screen.getByRole("button", { name: /ساخت کد جدید/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("قابل استفاده")).toBeTruthy(); expect(screen.getByText("لغوشده", { selector: "span" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "لغو" })).toHaveLength(1); // only the usable one can be revoked
  });
  it("revoking asks for confirmation, then calls the server", async () => {
    const calls = mockApi({ ...loggedIn, "GET /schools/7": ok(school()), "GET /schools/7/activation-codes": ok([item()]), "POST /activation-codes/1/revoke": () => ({ body: ok(item({ status: "REVOKED", revokedAt: "2026-12-22T11:00:00Z" })) }) });
    renderApp(<App />, "/schools/7?tab=codes");
    await userEvent.click(await screen.findByRole("button", { name: "لغو" }));
    const dlg = await screen.findByRole("dialog");
    expect(calls.some((c) => c.path.includes("revoke"))).toBe(false);
    await userEvent.click(within(dlg).getByRole("button", { name: "لغو کد" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.path === "/activation-codes/1/revoke")).toBe(true));
  });
  it("a closed (INACTIVE) school cannot get a code", async () => {
    mockApi({ ...loggedIn, "GET /schools/7": ok(school({ status: "INACTIVE" })), "GET /schools/7/activation-codes": ok([]) });
    renderApp(<App />, "/schools/7?tab=codes");
    expect((await screen.findByRole("button", { name: /ساخت کد جدید/ }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("the server's refusal (a usable code exists) is shown inside the dialog", async () => {
    mockApi({ ...loggedIn, "GET /schools/7": ok(school()), "GET /schools/7/activation-codes": ok([]), "POST /schools/7/activation-codes": () => ({ status: 409, body: { success: false, message: "این مدرسه یک کد فعال‌سازی معتبر دارد. ابتدا آن را لغو کنید", code: "ACTIVE_CODE_EXISTS" } }) });
    renderApp(<App />, "/schools/7?tab=codes");
    await userEvent.click(await screen.findByRole("button", { name: /ساخت کد جدید/ }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "ساخت کد" }));
    expect(await screen.findByText(/یک کد فعال‌سازی معتبر دارد/)).toBeTruthy(); expect(screen.queryByTestId("raw-code")).toBeNull();
  });
});
