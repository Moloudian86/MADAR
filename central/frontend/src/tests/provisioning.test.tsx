// @vitest-environment jsdom
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { loggedIn, mockApi, ok, renderApp, school } from "./helpers";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const installation = { state: "PENDING_ACTIVATION", heartbeatIntervalSec: 300, disconnectAfterSec: 900, connectConfigured: true, installation: null };
const ready = {
  id: 1, schoolId: 7, slug: "farhang", status: "READY", port: 5200, url: "http://localhost:5200",
  containerName: "madar-school-farhang", databaseName: "madar_school_7_farhang", adminUsername: "admin.farhang",
  error: null, startedAt: "2027-01-01T10:00:00.000Z", readyAt: "2027-01-01T10:02:00.000Z",
  createdAt: "2027-01-01T10:00:00.000Z", updatedAt: "2027-01-01T10:02:00.000Z",
};

describe("automatic installation creation (provisioning)", () => {
  it("fills the form, creates the installation and shows the admin temporary password ONCE", async () => {
    let view: unknown = { enabled: true, provisioning: null };
    const calls = mockApi({
      ...loggedIn,
      "GET /schools/7": ok(school()),
      "GET /schools/7/installation": ok(installation),
      "GET /schools/7/provisioning": () => ({ body: ok(view) }),
      "POST /schools/7/provision": () => {
        view = { enabled: true, provisioning: ready };
        return { status: 201, body: ok({ ...ready, temporaryPassword: "Temp-Pass-1234", adminAlreadyExisted: false, alreadyReady: false }) };
      },
    });
    renderApp(<App />, "/schools/7?tab=installation");
    await userEvent.type(await screen.findByLabelText(/نامک مدرسه/), "farhang");
    await userEvent.type(screen.getByLabelText(/نام کاربری مدیر مدرسه/), "admin.farhang");
    await userEvent.type(screen.getByLabelText(/^نام مدیر/), "محمد");
    await userEvent.type(screen.getByLabelText(/نام خانوادگی مدیر/), "مولودیان");
    await userEvent.click(screen.getByRole("button", { name: "ساخت نصب مدرسه" }));
    expect((await screen.findByTestId("admin-temp-password")).textContent).toBe("Temp-Pass-1234");
    expect(screen.getByText(/فقط همین یک بار نمایش داده می‌شود/)).toBeTruthy();
    expect(calls.find((c) => c.method === "POST" && c.path === "/schools/7/provision")?.body).toEqual({
      slug: "farhang", adminFirstName: "محمد", adminLastName: "مولودیان", adminUsername: "admin.farhang",
    });
    await userEvent.click(screen.getByRole("button", { name: "کپی کردم، بستن" }));
    await waitFor(() => expect(screen.queryByTestId("admin-temp-password")).toBeNull());
    expect(document.body.textContent).not.toContain("Temp-Pass-1234"); // gone for good
    expect(await screen.findByText("http://localhost:5200")).toBeTruthy();
  });

  it("a READY installation shows its address and no creation form; a FAILED one offers retry with the error", async () => {
    mockApi({
      ...loggedIn,
      "GET /schools/7": ok(school()),
      "GET /schools/7/installation": ok(installation),
      "GET /schools/7/provisioning": ok({ enabled: true, provisioning: ready }),
    });
    renderApp(<App />, "/schools/7?tab=installation");
    expect(await screen.findByText("ساخته و آماده")).toBeTruthy();
    expect(screen.getByText("http://localhost:5200")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "ساخت نصب مدرسه" })).toBeNull();
    cleanup(); vi.unstubAllGlobals();

    mockApi({
      ...loggedIn,
      "GET /schools/7": ok(school()),
      "GET /schools/7/installation": ok(installation),
      "GET /schools/7/provisioning": ok({ enabled: true, provisioning: { ...ready, status: "FAILED", readyAt: null, error: "ساخت کانتینر مدرسه: port is already allocated" } }),
    });
    renderApp(<App />, "/schools/7?tab=installation");
    expect(await screen.findByText(/port is already allocated/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "تلاش دوباره برای ساخت نصب" })).toBeTruthy();
    expect((screen.getByLabelText(/نامک مدرسه/) as HTMLInputElement).value).toBe("farhang");
  });

  it("when provisioning is disabled the panel explains instead of offering the form", async () => {
    mockApi({
      ...loggedIn,
      "GET /schools/7": ok(school()),
      "GET /schools/7/installation": ok(installation),
      "GET /schools/7/provisioning": ok({ enabled: false, provisioning: null }),
    });
    renderApp(<App />, "/schools/7?tab=installation");
    expect(await screen.findByText(/ساخت خودکار نصب در این Central فعال نیست/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "ساخت نصب مدرسه" })).toBeNull();
  });
});
