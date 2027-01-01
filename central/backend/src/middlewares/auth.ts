import { NextFunction, Request, Response } from "express";
import { ApiError } from "../utils/ApiError";
import { asyncHandler } from "../utils/asyncHandler";
import { OwnerSession, ownerFromToken } from "../modules/auth/auth.service";

/** Own cookie name: the login cookie of a MADAR School installation is a different thing and is never read here. */
export const AUTH_COOKIE = "madar_central_token";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express { interface Request { owner?: OwnerSession } }
}

/** Every management route goes through this: only a logged-in MADAR owner passes. There is no other role. */
export const requireOwner = asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
  const token = req.cookies?.[AUTH_COOKIE];
  if (typeof token !== "string" || !token) throw ApiError.unauthorized();
  const owner = await ownerFromToken(token);
  if (!owner) throw ApiError.unauthorized("نشست شما معتبر نیست. دوباره وارد شوید", "SESSION_INVALID");
  req.owner = { id: owner.id, username: owner.username, displayName: owner.displayName };
  next();
});
