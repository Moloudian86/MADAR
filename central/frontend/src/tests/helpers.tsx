import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import { ToastProvider } from "../components/ui";
import { AuthProvider } from "../lib/auth";

export type Handler = (body: any, url: URL) => { status?: number; body: unknown } | Promise<{ status?: number; body: unknown }>;
export interface Call { method: string; path: string; search: string; body: any; credentials?: RequestCredentials }

/** Replaces fetch: routes are "METHOD /path" (without /api/v1). Every request is recorded. */
export function mockApi(routes: Record<string, Handler | unknown>) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    const path = url.pathname.replace(/^\/api\/v1/, "");
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, search: url.search, body, credentials: init?.credentials });
    const h = routes[`${method} ${path}`];
    if (h === undefined) return reply(404, { success: false, message: `no mock for ${method} ${path}` });
    const r = typeof h === "function" ? await (h as Handler)(body, url) : { body: h };
    return reply(r.status ?? 200, r.body);
  }));
  return calls;
}
const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body }) as Response;

export const ok = <T,>(data: T, meta: unknown = null, message: string | null = null) => ({ success: true, data, meta, message });
export const fail = (status: number, message: string, extra: Record<string, unknown> = {}) => ({ status, body: { success: false, message, ...extra } });
export const OWNER = { id: 1, username: "owner", displayName: "مالک مادر" };
export const loggedIn = { "GET /auth/me": ok({ owner: OWNER }) };
export const loggedOut = { "GET /auth/me": fail(401, "برای ادامه باید وارد حساب کاربری شوید") };
export const page = (total: number, limit = 15, p = 1) => ({ page: p, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) });

export function renderApp(ui: ReactElement, route = "/") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={qc}><MemoryRouter initialEntries={[route]}><AuthProvider><ToastProvider>{ui}</ToastProvider></AuthProvider></MemoryRouter></QueryClientProvider>
  );
}

export const school = (over: Record<string, unknown> = {}) => ({
  id: 7, name: "دبستان نمونه", shortName: null, schoolType: "دبستان پسرانه", phone: "02112345678", email: null, address: null, city: "تهران", contactName: "خانم احمدی", contactPhone: null, contactEmail: null,
  notes: null, status: "PENDING", installationId: null, productVersion: null, schemaVersion: null, lastReportAt: null, createdAt: "2026-12-20T08:00:00.000Z", updatedAt: "2026-12-20T08:00:00.000Z",
  subscription: null, disabledFeatureCount: 0, activationCodeCount: 0, ...over,
});
