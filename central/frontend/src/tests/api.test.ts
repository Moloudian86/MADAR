// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiRequestError, SESSION_EXPIRED_EVENT, get, qs, request, send } from "../lib/api";
import { fail, mockApi, ok } from "./helpers";

afterEach(() => vi.unstubAllGlobals());

describe("API client", () => {
  it("sends the login cookie (credentials: include) and JSON, and unwraps { data }", async () => {
    const calls = mockApi({ "POST /schools": ok({ id: 1 }, null, "ثبت شد") });
    const r = await request<{ id: number }>("POST", "/schools", { name: "x" });
    expect(r.data).toEqual({ id: 1 }); expect(r.message).toBe("ثبت شد");
    expect(calls[0].credentials).toBe("include"); expect(calls[0].body).toEqual({ name: "x" });
  });
  it("turns an error answer into ApiRequestError with status, code and field errors", async () => {
    mockApi({ "POST /schools": () => fail(400, "اطلاعات ارسال‌شده نامعتبر است", { code: "X", errors: [{ field: "phone", message: "نامعتبر" }] }) });
    const e: any = await send("POST", "/schools", {}).catch((x) => x);
    expect(e).toBeInstanceOf(ApiRequestError); expect(e.status).toBe(400); expect(e.code).toBe("X"); expect(e.errors).toEqual([{ field: "phone", message: "نامعتبر" }]);
  });
  it("a network failure is a clear Persian message with status 0", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("failed"); }));
    const e: any = await get("/dashboard").catch((x) => x);
    expect(e.status).toBe(0); expect(e.message).toMatch(/ارتباط با سرور/);
  });
  it("401 on a normal call tells the app the session ended; 401 on login / me does not", async () => {
    mockApi({ "GET /schools": () => fail(401, "x"), "POST /auth/login": () => fail(401, "x"), "GET /auth/me": () => fail(401, "x") });
    const fired = vi.fn(); window.addEventListener(SESSION_EXPIRED_EVENT, fired);
    await get("/auth/me").catch(() => 0); await send("POST", "/auth/login", {}).catch(() => 0); expect(fired).not.toHaveBeenCalled();
    await get("/schools").catch(() => 0); expect(fired).toHaveBeenCalledTimes(1);
    window.removeEventListener(SESSION_EXPIRED_EVENT, fired);
  });
  it("qs keeps only filled values and encodes them", () => {
    expect(qs({ a: "x y", b: "", c: undefined, d: 2 })).toBe("?a=x+y&d=2"); expect(qs({})).toBe("");
  });
});
