import { NextFunction, Request, Response } from "express";
import jwt, { JwtPayload } from "jsonwebtoken";
import { Role } from "@prisma/client";
import { env } from "../config/env";
import { prisma } from "../config/prisma";
import { ApiError } from "../utils/ApiError";
import { asyncHandler } from "../utils/asyncHandler";
import { canChangePassword } from "../utils/passwordPolicy";
import { effectivePermissions, hasPermission, Permission } from "../utils/permissions";
import { moduleByKey, moduleOfPermission } from "../utils/featureModules";
import { disabledError, featuresOfRole } from "../modules/panel/featureSettings.service";

/** The login cookie of this installation (see AUTH_COOKIE_NAME in .env) and the older names that are still accepted. */
export const AUTH_COOKIE = env.authCookieName;
export const LEGACY_AUTH_COOKIES: readonly string[] = env.authCookieLegacyNames.filter((n) => n !== env.authCookieName);

/** Sent with the 403 answer so the website knows it must open the "change password" page. */
export const PASSWORD_CHANGE_REQUIRED = "PASSWORD_CHANGE_REQUIRED";

export interface AuthUser {
  id: number;
  role: Role;
  firstName: string;
  lastName: string;
  /** login identifier of admin / teacher / parent (null for students) */
  phone: string | null;
  /** login identifier of a student (null for everybody else) */
  studentCode: string | null;
  mustChangePassword: boolean;
  /** job title (staff) */
  position: string | null;
  /** what this user may do in the admin area (ADMIN: everything, STAFF: his list, others: nothing) */
  permissions: Permission[];
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

interface TokenPayload extends JwtPayload {
  role?: Role;
  /** "password version": time (ms) of the user's last password change, 0 = never changed */
  pwv?: number;
}

/**
 * The login token (JWT). It carries the user id and the "password version".
 * When the password changes the version changes, so every older token stops working.
 */
export function signAuthToken(user: { id: number; role: Role; passwordChangedAt: Date | null }): string {
  const payload: TokenPayload = { role: user.role, pwv: user.passwordChangedAt?.getTime() ?? 0 };
  return jwt.sign(payload, env.jwtSecret, {
    subject: String(user.id),
    expiresIn: env.jwtExpiresIn as jwt.SignOptions["expiresIn"],
  });
}

/** Reads the token (cookie or Bearer header), checks it and loads the user from the database into req.user. */
async function loadUser(req: Request): Promise<void> {
  const header = req.headers.authorization;
  const cookieToken = [AUTH_COOKIE, ...LEGACY_AUTH_COOKIES].map((n) => req.cookies?.[n]).find((v): v is string => typeof v === "string" && v.length > 0);
  const token = cookieToken ?? (header?.startsWith("Bearer ") ? header.slice(7) : undefined);
  if (!token) throw ApiError.unauthorized();

  let payload: TokenPayload;
  try {
    payload = jwt.verify(token, env.jwtSecret) as TokenPayload;
  } catch {
    throw ApiError.unauthorized("نشست شما منقضی شده است. دوباره وارد شوید");
  }

  const user = await prisma.user.findUnique({
    where: { id: Number(payload.sub) },
    include: { student: { select: { studentCode: true, isActive: true } } },
  });
  // The role is ALWAYS read from the database, never trusted from the token or from the browser.
  if (!user || !user.isActive) throw ApiError.unauthorized();
  if (user.role === Role.STUDENT && user.student && !user.student.isActive) throw ApiError.unauthorized();

  // Password changed after this token was issued -> this token is dead.
  if ((payload.pwv ?? 0) !== (user.passwordChangedAt?.getTime() ?? 0)) {
    throw ApiError.unauthorized("رمز عبور تغییر کرده است. دوباره وارد شوید");
  }

  req.user = {
    id: user.id,
    role: user.role,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone,
    studentCode: user.student?.studentCode ?? null,
    // A role that is not allowed to change its password is never forced to (old temporary-password accounts stay usable; nothing is written to the database).
    mustChangePassword: user.mustChangePassword && canChangePassword(user.role),
    position: user.position,
    permissions: effectivePermissions(user.role, user.permissions),
  };
}

/**
 * Only for the few URLs a person with a temporary password may use:
 * /auth/me and /auth/change-password.
 */
export const authenticateAllowPasswordChange = asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
  await loadUser(req);
  next();
});

/**
 * Step 1: "Who are you?"
 * Also blocks anybody who still has a temporary password: everything except changing it is refused.
 */
export const authenticate = asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
  await loadUser(req);
  if (req.user!.mustChangePassword) {
    throw ApiError.forbidden("ابتدا باید رمز عبور موقت خود را تغییر دهید", PASSWORD_CHANGE_REQUIRED);
  }
  next();
});

/** Step 2: "Are you allowed?"  Use after authenticate:  authorize(Role.ADMIN) */
export const authorize =
  (...roles: Role[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(ApiError.unauthorized());
    if (!roles.includes(req.user.role)) return next(ApiError.forbidden());
    next();
  };

/** Shortcut used by every admin route. */
export const adminOnly = [authenticate, authorize(Role.ADMIN)];

export const teacherOnly = [authenticate, authorize(Role.TEACHER)];
export const studentOnly = [authenticate, authorize(Role.STUDENT)];
export const parentOnly = [authenticate, authorize(Role.PARENT)];

/** The admin area (/panel/admin/*): ADMIN and STAFF may come in; what they can DO is decided per route by requirePermission. */
export const adminAreaOnly = [authenticate, authorize(Role.ADMIN, Role.STAFF)];

/**
 * Step 2 for permission-protected routes. Use after authenticate (the router already did it):
 * the user needs ANY ONE of the given permissions. ADMIN always passes.
 */
export const requirePermission =
  (...needed: Permission[]) =>
  async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const user = req.user;
      if (!user) return next(ApiError.unauthorized());
      if (user.role !== Role.ADMIN && user.role !== Role.STAFF) return next(ApiError.forbidden());
      const allowed = needed.filter((p) => hasPermission(user.permissions, p));
      if (!allowed.length) return next(ApiError.forbidden());
      // The main admin may also switch a part off for the admin area (for himself or for STAFF): then its permissions stop working too.
      // (Only the parts that own these permissions are looked at; routes without a permission, e.g. «مدیریت امکانات سایت», are never affected.)
      const owners = allowed.map((p) => moduleOfPermission(p));
      if (owners.every((k) => k !== null)) {
        const { disabled } = await featuresOfRole(user.role);
        if (owners.every((k) => disabled.includes(k as string))) return next(disabledError(moduleByKey(owners[0] as string)?.label));
      }
      next();
    } catch (e) {
      next(e);
    }
  };

/** Same, as a complete "who are you + may you" pair for routes outside the admin router. */
export const permit = (...needed: Permission[]) => [authenticate, requirePermission(...needed)];
