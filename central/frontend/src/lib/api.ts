import type { PageMeta } from "./types";

const BASE: string = (import.meta.env.VITE_API_BASE as string | undefined) ?? "/api/v1";
/** Fired when the server says the login is no longer valid, so the website can go back to the login page. */
export const SESSION_EXPIRED_EVENT = "central:session-expired";

export interface FieldError { field: string; message: string }
export class ApiRequestError extends Error {
  constructor(message: string, public readonly status: number, public readonly code?: string, public readonly errors?: FieldError[]) {
    super(message);
    this.name = "ApiRequestError";
  }
}
export interface ApiResult<T> { data: T; meta: PageMeta | null; message: string | null }

/** The only place that talks to the Central API. The login lives in an HttpOnly cookie: the website never sees or stores a token. */
export async function request<T>(method: string, path: string, body?: unknown): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(BASE + path, { method, credentials: "include", headers: body !== undefined ? { "Content-Type": "application/json" } : undefined, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiRequestError("ارتباط با سرور برقرار نشد. اتصال اینترنت یا اجرای سرور را بررسی کنید", 0);
  }
  let json: any = null;
  try { json = await res.json(); } catch { /* not json */ }
  if (!res.ok || !json?.success) {
    if (res.status === 401 && !path.startsWith("/auth/login") && !path.startsWith("/auth/me")) window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    throw new ApiRequestError(json?.message ?? "خطای ناشناخته از سرور", res.status, json?.code, json?.errors);
  }
  return { data: json.data as T, meta: json.meta ?? null, message: json.message ?? null };
}

export const get = <T,>(path: string) => request<T>("GET", path).then((r) => r.data);
export const getPage = <T,>(path: string) => request<T[]>("GET", path).then((r) => ({ items: r.data, meta: r.meta as PageMeta }));
export const send = <T,>(method: "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: unknown) => request<T>(method, path, body ?? {}).then((r) => r.data);
export const qs = (o: Record<string, string | number | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
};
