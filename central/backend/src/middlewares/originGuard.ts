import { NextFunction, Request, Response } from "express";
import { env } from "../config/env";
import { ApiError } from "../utils/ApiError";

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF defence for the cookie login (on top of SameSite=Strict): a request that CHANGES something and says it comes from another website
 * (Origin / Referer header) is refused. Requests without those headers (curl, scripts, tests) are not browsers acting for a visitor, so they pass
 * (they still need the login cookie).
 */
export function originGuard(req: Request, _res: Response, next: NextFunction) {
  if (SAFE.has(req.method)) return next();
  const origin = req.headers.origin;
  const referer = req.headers.referer;
  const from = origin ?? (referer ? safeOrigin(referer) : undefined);
  if (from && !env.clientOrigins.includes(from.replace(/\/+$/, ""))) return next(ApiError.forbidden("درخواست از آدرس مجاز ارسال نشده است", "BAD_ORIGIN"));
  next();
}

function safeOrigin(url: string): string | undefined {
  try { return new URL(url).origin; } catch { return "invalid"; }
}
