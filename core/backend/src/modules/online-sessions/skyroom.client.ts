import { env } from "../../config/env";

/**
 * Safe connection to the Skyroom web service (backend only).
 *  - The API key lives in the environment and is part of the request URL, so it is NEVER put in a message, a log or a result: every text that leaves
 *    this file is cleaned of the key and of any URL.
 *  - Personal login links are created per user and room, kept only in memory until shortly before they expire (so a class starting with many
 *    students does not repeat requests), and are never stored in the database or written to a log.
 *  - A small limiter keeps us under the account's request limit (500/min at Skyroom) on its own.
 * The wire format (POST {apiUrl}/{key} with {action, params} -> {ok, result | error_code, error_message}) follows the public Skyroom web service
 * guide; the base URL is configurable because it belongs to the account, not to the code.
 */

export type SkyroomErrorKind = "NOT_CONFIGURED" | "INVALID_KEY" | "SERVICE_DISABLED" | "RATE_LIMITED" | "UNREACHABLE" | "API_ERROR";

export class SkyroomError extends Error {
  constructor(public readonly kind: SkyroomErrorKind, message: string, public readonly detail?: { code?: string | number; message?: string; httpStatus?: number }) {
    super(message);
    this.name = "SkyroomError";
  }
}

export interface SkyroomConfig {
  apiKey: string;
  apiUrl: string;
  linkTtlSeconds: number;
  maxRequestsPerMinute: number;
  timeoutMs: number;
}
export interface SkyroomRoom { id: number; name: string; title: string | null }
export interface LoginLinkInput { skyroomRoomId: number; userId: number; nickname: string; access: 1 | 2 | 3; ttlSeconds: number }

/** The words the service may use for "this key is wrong" / "the web service is off"; shown to the ADMIN exactly as received (cleaned). */
const clean = (text: unknown, cfg: SkyroomConfig): string => {
  let t = String(text ?? "");
  if (cfg.apiKey) t = t.split(cfg.apiKey).join("***");
  return t.replace(/https?:\/\/\S+/gi, "[link]").slice(0, 300);
};

export function createSkyroomClient(cfg: SkyroomConfig, fetchFn: () => typeof fetch = () => globalThis.fetch, now: () => number = () => Date.now()) {
  const stamps: number[] = []; // times of the requests of the last minute
  const cache = new Map<string, { url: string; expiresAt: number }>();
  const inflight = new Map<string, Promise<string>>();
  const MARGIN_MS = 60_000; // a cached link is reused only while it has at least this much life left
  const MAX_CACHE = 5000;

  const isConfigured = () => cfg.apiKey.length > 0;

  function takeToken() {
    const t = now();
    while (stamps.length && t - stamps[0] >= 60_000) stamps.shift();
    if (stamps.length >= cfg.maxRequestsPerMinute) throw new SkyroomError("RATE_LIMITED", "سرویس ورود به کلاس لحظه‌ای شلوغ است؛ چند ثانیه دیگر دوباره تلاش کنید");
    stamps.push(t);
  }

  async function call<T>(action: string, params: Record<string, unknown> = {}): Promise<T> {
    if (!isConfigured()) throw new SkyroomError("NOT_CONFIGURED", "اتصال به اسکای‌روم تنظیم نشده است");
    takeToken();
    let res: Response;
    try {
      res = await fetchFn()(`${cfg.apiUrl}/${encodeURIComponent(cfg.apiKey)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, params }),
        signal: AbortSignal.timeout(cfg.timeoutMs),
      });
    } catch {
      // the original error text can contain the request URL (= the key), so it is dropped on purpose
      throw new SkyroomError("UNREACHABLE", "ارتباط با سرویس اسکای‌روم برقرار نشد؛ کمی بعد دوباره تلاش کنید");
    }
    let body: any = null;
    try { body = await res.json(); } catch { /* not JSON */ }
    if (res.status === 429) throw new SkyroomError("RATE_LIMITED", "سرویس ورود به کلاس لحظه‌ای شلوغ است؛ چند ثانیه دیگر دوباره تلاش کنید", { httpStatus: 429 });
    if (body && body.ok === true) return body.result as T;
    const code = body?.error_code, message = clean(body?.error_message, cfg);
    const detail = { code, message, httpStatus: res.status };
    if (res.status === 401 || res.status === 403) throw new SkyroomError("INVALID_KEY", "کلید API اسکای‌روم پذیرفته نشد", detail);
    if (res.status === 503) throw new SkyroomError("SERVICE_DISABLED", "وب‌سرویس اسکای‌روم در دسترس یا فعال نیست", detail);
    throw new SkyroomError("API_ERROR", "اسکای‌روم درخواست را نپذیرفت", detail);
  }

  /** Health check for the admin: asks for the rooms (the cheapest call that needs a valid key). The error, if any, is returned as received (cleaned). */
  async function status(): Promise<{ configured: boolean; ok: boolean; roomCount?: number; error?: { kind: SkyroomErrorKind; message: string; code?: string | number; serviceMessage?: string; httpStatus?: number } }> {
    if (!isConfigured()) return { configured: false, ok: false };
    try {
      const rooms = await getRooms();
      return { configured: true, ok: true, roomCount: rooms.length };
    } catch (e) {
      if (e instanceof SkyroomError) return { configured: true, ok: false, error: { kind: e.kind, message: e.message, code: e.detail?.code, serviceMessage: e.detail?.message, httpStatus: e.detail?.httpStatus } };
      throw e;
    }
  }

  async function getRooms(): Promise<SkyroomRoom[]> {
    const raw = await call<any>("getRooms");
    const list: any[] = Array.isArray(raw) ? raw : Array.isArray(raw?.rooms) ? raw.rooms : [];
    return list
      .filter((r) => r && Number.isInteger(Number(r.id)))
      .map((r) => ({ id: Number(r.id), name: String(r.name ?? r.title ?? r.id), title: r.title ? String(r.title) : null }));
  }

  /** One login link for ONE user in ONE room. Same user + room + access within the link's life -> the same link, one request. */
  async function createLoginUrl(i: LoginLinkInput): Promise<string> {
    const key = `${i.skyroomRoomId}:${i.userId}:${i.access}`;
    const t = now();
    for (const [k, v] of cache) if (v.expiresAt <= t) cache.delete(k);
    const hit = cache.get(key);
    if (hit && hit.expiresAt - t >= MARGIN_MS) return hit.url;
    const running = inflight.get(key);
    if (running) return running; // many identical requests at the same moment share one call

    const ttl = Math.max(60, Math.min(Math.floor(i.ttlSeconds), cfg.linkTtlSeconds));
    const p = (async () => {
      const url = await call<unknown>("createLoginUrl", { room_id: i.skyroomRoomId, user_id: String(i.userId), nickname: i.nickname, access: i.access, ttl });
      if (typeof url !== "string" || !/^https:\/\//i.test(url)) throw new SkyroomError("API_ERROR", "اسکای‌روم لینک ورود معتبری برنگرداند");
      if (cache.size >= MAX_CACHE) cache.clear();
      cache.set(key, { url, expiresAt: now() + ttl * 1000 });
      return url;
    })().finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  }

  return { isConfigured, status, getRooms, createLoginUrl, _clearCache: () => cache.clear() };
}

/** The one client of the running server (configuration comes from the environment). */
export const skyroom = createSkyroomClient(env.skyroom);
