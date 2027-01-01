import { CookieOptions, Router } from "express";
import { z } from "zod";
import { env } from "../../config/env";
import { AUTH_COOKIE, requireOwner } from "../../middlewares/auth";
import { loginLimiter } from "../../middlewares/rateLimit";
import { asyncHandler } from "../../utils/asyncHandler";
import { sendSuccess } from "../../utils/response";
import { login, readOwnerToken } from "./auth.service";

export const authRouter = Router();

// httpOnly: JavaScript in the browser cannot read it. SameSite=Strict + the origin check stop cross-site requests.
const cookieBase: CookieOptions = { httpOnly: true, sameSite: "strict", secure: env.isProd, path: "/" };

const loginSchema = z.object({ username: z.string().min(1).max(50), password: z.string().min(1).max(200) }).strict();

authRouter.post(
  "/login",
  loginLimiter,
  asyncHandler(async (req, res) => {
    const { username, password } = loginSchema.parse(req.body);
    const { token, owner } = await login(username, password);
    const exp = readOwnerToken(token)!.exp;
    res.cookie(AUTH_COOKIE, token, { ...cookieBase, maxAge: exp * 1000 - Date.now() });
    sendSuccess(res, { owner }, { message: "ورود موفق" });
  })
);

authRouter.post("/logout", (_req, res) => {
  res.clearCookie(AUTH_COOKIE, cookieBase);
  sendSuccess(res, null, { message: "خروج انجام شد" });
});

authRouter.get("/me", requireOwner, (req, res) => sendSuccess(res, { owner: req.owner }));
