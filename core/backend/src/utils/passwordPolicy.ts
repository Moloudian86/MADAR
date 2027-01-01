import { Role } from "@prisma/client";

/**
 * School policy: these roles log in with their NATIONAL CODE (username = first password = national code)
 * and, for now, cannot change their password. Admin and staff are never affected.
 *
 * To change the policy for another school, set in .env, for example:
 *   PASSWORD_CHANGE_DISABLED_ROLES=STUDENT,PARENT        (teacher may change)
 *   PASSWORD_CHANGE_DISABLED_ROLES=                      (nobody is blocked: old behaviour for new accounts)
 * ADMIN and STAFF are ignored in this list on purpose.
 */
const PROTECTED: Role[] = [Role.ADMIN, Role.STAFF];
const raw = process.env.PASSWORD_CHANGE_DISABLED_ROLES;
const parsed = (raw ?? "STUDENT,PARENT,TEACHER")
  .split(",")
  .map((s) => s.trim().toUpperCase())
  .filter((s): s is Role => (Object.values(Role) as string[]).includes(s) && !PROTECTED.includes(s as Role));
const DISABLED = new Set<Role>(parsed);

export const PASSWORD_CHANGE_DISABLED = "PASSWORD_CHANGE_DISABLED";
export const PASSWORD_CHANGE_DISABLED_MESSAGE = "فعلاً امکان تغییر رمز عبور وجود ندارد";

/** true = this role may change its own password */
export const canChangePassword = (role: Role) => !DISABLED.has(role);
