import { PageMeta } from "../types";

export interface ApiReply<T> { data: T; meta: PageMeta | null }

/** Sent when the server says "you are not logged in" in the middle of using the panel. */
export const AUTH_EXPIRED_EVENT = "madar:auth-expired";
/** Sent when the server says "first change your temporary password" (the page then opens the change-password form). */
export const PASSWORD_CHANGE_EVENT = "madar:password-change-required";

function notifyIfExpired(status: number, path: string, code?: string) {
  if (status === 401 && !path.startsWith("/auth/")) window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
  if (status === 403 && code === "PASSWORD_CHANGE_REQUIRED") window.dispatchEvent(new Event(PASSWORD_CHANGE_EVENT));
}

/** Every page reads data through this one function. */
export async function api<T>(path: string): Promise<ApiReply<T>> {
  const res = await fetch(`/api/v1${path}`, { credentials: "include" });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    notifyIfExpired(res.status, path, json?.code);
    throw new Error(json?.message ?? "ارتباط با سرور برقرار نشد");
  }
  return { data: json.data as T, meta: json.meta as PageMeta | null };
}

/** Error thrown by write requests. `fields` holds per-field messages sent by the backend validation. */
export class FormError extends Error {
  constructor(message: string, public fields: Record<string, string> = {}) {
    super(message);
  }
}

type Method = "POST" | "PUT" | "PATCH" | "DELETE";

/** Sends JSON to the backend (forms, login, panel actions). */
export async function apiSend<T>(method: Method, path: string, body?: unknown): Promise<{ data: T; message: string | null }> {
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      credentials: "include",
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new FormError("ارتباط با سرور برقرار نشد. اتصال اینترنت یا روشن بودن Backend را بررسی کنید");
  }
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    notifyIfExpired(res.status, path, json?.code);
    const fields: Record<string, string> = {};
    (json?.errors as { field: string; message: string }[] | undefined)?.forEach((e) => {
      if (e.field && !fields[e.field]) fields[e.field] = e.message;
    });
    throw new FormError(json?.message ?? "ارسال اطلاعات انجام نشد", fields);
  }
  return { data: json.data as T, message: json.message ?? null };
}

export const apiPost = <T>(path: string, body: unknown) => apiSend<T>("POST", path, body);

/** Uploads one picture (JPG / PNG / WebP, max 5 MB) to the existing /uploads system and returns its address, e.g. "/uploads/abc.jpg". */
export async function uploadImage(file: File): Promise<string> {
  const form = new FormData();
  form.append("image", file);
  let res: Response;
  try {
    res = await fetch("/api/v1/uploads", { method: "POST", credentials: "include", body: form });
  } catch {
    throw new FormError("ارتباط با سرور برقرار نشد");
  }
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    notifyIfExpired(res.status, "/uploads", json?.code);
    throw new FormError(json?.message ?? "آپلود تصویر انجام نشد");
  }
  return json.data.url as string;
}

/** Sends a file (multipart) to the private homework upload routes. `form` holds the field "file" (and, for answers, "note"). */
export async function apiUpload<T>(method: "PUT", path: string, form: FormData): Promise<{ data: T; message: string | null }> {
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, { method, credentials: "include", body: form });
  } catch {
    throw new FormError("ارتباط با سرور برقرار نشد");
  }
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    notifyIfExpired(res.status, path, json?.code);
    throw new FormError(json?.message ?? "ارسال فایل انجام نشد");
  }
  return { data: json.data as T, message: json.message ?? null };
}
