import { CookieOptions, Response, Router } from "express";
import jwt, { JwtPayload } from "jsonwebtoken";
import { env } from "../../config/env";
import { authenticate, authenticateAllowPasswordChange, AUTH_COOKIE, LEGACY_AUTH_COOKIES } from "../../middlewares/auth";
import { loginLimiter, passwordChangeLimiter } from "../../middlewares/rateLimit";
import { asyncHandler } from "../../utils/asyncHandler";
import { sendSuccess } from "../../utils/response";
import { changePasswordSchema, loginSchema, updateProfileSchema } from "./auth.schema";
import * as service from "./auth.service";

export const authRouter = Router();

// The token lives in an httpOnly cookie: JavaScript in the browser can't read it (safer against XSS).
const cookieBase: CookieOptions = { httpOnly: true, sameSite: "lax", secure: env.isProd, path: "/" };

function setAuthCookie(res: Response, token: string) {
  const exp = (jwt.decode(token) as JwtPayload).exp as number;
  res.cookie(AUTH_COOKIE, token, { ...cookieBase, maxAge: exp * 1000 - Date.now() });
  for (const old of LEGACY_AUTH_COOKIES) res.clearCookie(old, cookieBase); // a fresh login replaces any older cookie name
}

authRouter.post(
  "/login",
  loginLimiter,
  asyncHandler(async (req, res) => {
    const { identifier, username, password } = loginSchema.parse(req.body);
    const { token, user } = await service.login(identifier, password, username);
    setAuthCookie(res, token);
    sendSuccess(res, { user }, { message: "با موفقیت وارد شدید" });
  })
);

authRouter.post("/logout", (_req, res) => {
  for (const name of [AUTH_COOKIE, ...LEGACY_AUTH_COOKIES]) res.clearCookie(name, cookieBase);
  sendSuccess(res, null, { message: "از حساب خود خارج شدید" });
});

authRouter.get(
  "/me",
  authenticateAllowPasswordChange, // a person with a temporary password may ask "who am I?"
  asyncHandler(async (req, res) => {
    sendSuccess(res, { user: await service.getMe(req.user!.id) });
  })
);

// Allowed even while the password is still temporary (that is its whole purpose). Needs a valid login.
authRouter.post(
  "/change-password",
  authenticateAllowPasswordChange,
  passwordChangeLimiter,
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
    const { token, user } = await service.changePassword(req.user!.id, currentPassword, newPassword);
    setAuthCookie(res, token); // fresh token: the old one is dead now
    sendSuccess(res, { user }, { message: "رمز عبور با موفقیت تغییر کرد" });
  })
);

// "My account": the person changes only his own allowed data (the id always comes from the login token).
authRouter.patch(
  "/profile",
  authenticate,
  asyncHandler(async (req, res) => {
    const user = await service.updateProfile(req.user!.id, updateProfileSchema.parse(req.body));
    sendSuccess(res, { user }, { message: "اطلاعات حساب ذخیره شد" });
  })
);
