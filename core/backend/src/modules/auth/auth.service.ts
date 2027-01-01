import { canChangePassword, PASSWORD_CHANGE_DISABLED, PASSWORD_CHANGE_DISABLED_MESSAGE } from "../../utils/passwordPolicy";
import bcrypt from "bcryptjs";
import { Prisma, Role, User } from "@prisma/client";
import { signAuthToken } from "../../middlewares/auth";
import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";
import { effectivePermissions } from "../../utils/permissions";
import { LoginIdentifier } from "../../utils/identifiers";

// Used when the account does not exist, so "unknown account" and "wrong password" take the same time.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 10);

const LOGIN_FAILED = "نام کاربری یا رمز عبور اشتباه است";

// A student's code lives on the Student row; we load it together with the user.
// (the teacher's national code is loaded too: it is the login name and the new password must never equal it)
const withStudent = { student: { select: { studentCode: true, isActive: true, nationalCode: true } }, teacher: { select: { nationalCode: true } }, parent: { select: { nationalCode: true } } } satisfies Prisma.UserInclude;

type PublicUserSource = Pick<User, "id" | "phone" | "username" | "role" | "firstName" | "lastName" | "mustChangePassword" | "position" | "permissions"> & {
  student?: { studentCode: string } | null;
};

/** What the browser is allowed to know about the logged-in user (never the password hash). */
export function toPublicUser(user: PublicUserSource) {
  return {
    id: user.id,
    phone: user.phone,
    /** free login name (admin only; null for everybody else) */
    username: user.username,
    studentCode: user.student?.studentCode ?? null,
    role: user.role,
    firstName: user.firstName,
    lastName: user.lastName,
    /** true = the person still has a temporary password and must change it before anything else */
    mustChangePassword: user.mustChangePassword && canChangePassword(user.role),
    /** false = the website shows the "change password" option disabled */
    canChangePassword: canChangePassword(user.role),
    /** job title (staff) */
    position: user.position,
    /** what the person may do in the admin area (the website only uses this to show or hide menu items; the server checks again) */
    permissions: effectivePermissions(user.role, user.permissions),
  };
}

/**
 * Finds the account for what the person typed, and checks that the ROLE fits the kind of login:
 *   mobile number -> ADMIN / TEACHER / PARENT only   (a student can never log in with a phone)
 *   student code  -> STUDENT only (and the student must still be active)
 * Returns null when nothing fits. The caller must NOT tell the person why.
 */
async function findLoginUser(identifier: LoginIdentifier | null) {
  if (!identifier) return null;
  if (identifier.kind === "NATIONAL_CODE") {
    // Students, teachers and parents (the role is read from the database, never from the request). The code is unique across both (see staff.service).
    const student = await prisma.user.findFirst({ where: { role: Role.STUDENT, student: { is: { nationalCode: identifier.nationalCode } } }, include: withStudent });
    if (student) return student.student?.isActive ? student : null;
    const teacher = await prisma.user.findFirst({ where: { role: Role.TEACHER, teacher: { is: { nationalCode: identifier.nationalCode } } }, include: withStudent });
    if (teacher) return teacher;
    const parent = await prisma.user.findFirst({ where: { role: Role.PARENT, parent: { is: { nationalCode: identifier.nationalCode } } }, include: withStudent });
    if (parent) return parent;
    if (identifier.phone) {
      // 10 digits that nobody owns as a national code may be a mobile number typed without its 0
      const byPhone = await prisma.user.findUnique({ where: { phone: identifier.phone }, include: withStudent });
      return byPhone && byPhone.role !== Role.STUDENT ? byPhone : null;
    }
    return null;
  }
  if (identifier.kind === "PHONE") {
    const user = await prisma.user.findUnique({ where: { phone: identifier.phone }, include: withStudent });
    return user && user.role !== Role.STUDENT ? user : null;
  }

  const user = await prisma.user.findFirst({
    where: { role: Role.STUDENT, student: { is: { studentCode: identifier.code } } },
    include: withStudent,
  });
  return user && user.student?.isActive ? user : null;
}

export async function login(identifier: LoginIdentifier | null, password: string, username?: string) {
  // 1) ADMIN: look up the EXACT username first (so a number-like username such as a national code is never taken for a mobile number).
  //    Only a real ADMIN with this username AND the right password gets in here; anything else falls through to the usual rules below,
  //    so a teacher / parent / student who types the same digits as their own login still works.
  if (username) {
    const admin = await prisma.user.findUnique({ where: { username }, include: withStudent });
    if (admin && admin.role === Role.ADMIN && admin.isActive && (await bcrypt.compare(password, admin.passwordHash))) {
      return { token: signAuthToken(admin), user: toPublicUser(admin) };
    }
  }
  // 2) The usual identifiers (national code / mobile / student code). This also keeps the old admin login with the mobile number.
  const user = await findLoginUser(identifier);
  const passwordOk = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !passwordOk || !user.isActive) {
    // Same message for every failure: never tell an attacker which part was wrong.
    throw ApiError.unauthorized(LOGIN_FAILED);
  }

  const token = signAuthToken(user);
  return { token, user: toPublicUser(user) };
}

export async function getMe(id: number) {
  const user = await prisma.user.findUnique({ where: { id }, include: withStudent });
  if (!user || !user.isActive) throw ApiError.unauthorized();
  return toPublicUser(user);
}

/** Checks the current password, saves the new one (hashed), clears the first-login flag. */
export async function changePassword(userId: number, currentPassword: string, newPassword: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, include: withStudent });
  if (!user || !user.isActive) throw ApiError.unauthorized();
  if (!canChangePassword(user.role)) throw ApiError.forbidden(PASSWORD_CHANGE_DISABLED_MESSAGE, PASSWORD_CHANGE_DISABLED);

  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
    throw ApiError.badRequest("رمز عبور فعلی اشتباه است");
  }
  if (await bcrypt.compare(newPassword, user.passwordHash)) {
    throw ApiError.badRequest("رمز جدید باید با رمز فعلی متفاوت باشد");
  }
  // The national code is the login name and the first password, so it can never be the new password.
  const nationalCode = user.student?.nationalCode ?? user.teacher?.nationalCode ?? user.parent?.nationalCode ?? null;
  if (nationalCode && newPassword === nationalCode) throw ApiError.badRequest("رمز جدید نباید برابر کد ملی باشد");

  // The new password is stored only as a bcrypt hash. The flag is cleared and the "password version" moves on,
  // so every login token issued before this moment (for example on another device) stops working.
  const updated = await prisma.user.update({
    where: { id: userId },
    data: { passwordHash: await bcrypt.hash(newPassword, 10), mustChangePassword: false, passwordChangedAt: new Date() },
    include: withStudent,
  });
  return { token: signAuthToken(updated), user: toPublicUser(updated) };
}

export interface ProfileInput {
  firstName?: string;
  lastName?: string;
  phone?: string;
  username?: string;
  currentPassword?: string;
}

/** Which fields each role may change about HIMSELF. Role, permissions, isActive and the password hash are never in this list. */
const EDITABLE: Record<Role, ("firstName" | "lastName" | "phone" | "username")[]> = {
  ADMIN: ["firstName", "lastName", "phone", "username"],
  STAFF: ["firstName", "lastName", "phone"],
  PARENT: ["firstName", "lastName", "phone"],
  TEACHER: ["phone"], // the name of a teacher is the public record kept by the admin
  STUDENT: [], // a student's data is the school's record; he logs in with his student code
};

/**
 * "اطلاعات حساب من". Changing the mobile number (it is the login name) needs the current password.
 * A parent's name and number are kept in the Parent row too, so both change together in one transaction.
 */
export async function updateProfile(userId: number, input: ProfileInput) {
  const user = await prisma.user.findUnique({ where: { id: userId }, include: withStudent });
  if (!user || !user.isActive) throw ApiError.unauthorized();

  const allowed = EDITABLE[user.role];
  if (allowed.length === 0) throw ApiError.forbidden("اطلاعات دانش‌آموز را فقط مدرسه می‌تواند تغییر دهد");
  for (const field of ["firstName", "lastName", "phone", "username"] as const) {
    if (input[field] !== undefined && input[field] !== user[field] && !allowed.includes(field)) {
      throw ApiError.forbidden("شما اجازهٔ تغییر این مورد را ندارید");
    }
  }

  if (input.phone === "" && user.role !== Role.ADMIN) throw ApiError.badRequest("شمارهٔ موبایل نمی‌تواند خالی باشد");
  const newPhone: string | null | undefined = input.phone === undefined ? undefined : input.phone === "" ? null : input.phone;
  const phoneChanges = newPhone !== undefined && newPhone !== user.phone;
  const usernameChanges = input.username !== undefined && input.username !== user.username;
  // an admin who logs in only with his mobile number must not lose the way in by clearing it
  if (phoneChanges && newPhone === null && !(input.username ?? user.username)) throw ApiError.badRequest("ابتدا یک نام کاربری برای ورود تعیین کنید؛ بدون آن، با حذف شمارهٔ موبایل دیگر نمی‌توانید وارد شوید");
  // The admin's username and contact number are plain account settings (he is already logged in; the PASSWORD itself still needs the current one).
  // For the other roles the mobile number is still their login name, so changing it keeps asking for the current password, as before.
  const needsPassword = user.role !== Role.ADMIN && phoneChanges;
  if (needsPassword) {
    if (!input.currentPassword) throw ApiError.badRequest("برای تغییر شمارهٔ موبایل، رمز عبور فعلی را وارد کنید");
    if (!(await bcrypt.compare(input.currentPassword, user.passwordHash))) throw ApiError.badRequest("رمز عبور فعلی اشتباه است");
  }

  try {
    const updated = await prisma.$transaction(async (tx) => {
      if (usernameChanges) {
        const other = await tx.user.findUnique({ where: { username: input.username! }, select: { id: true } });
        if (other && other.id !== user.id) throw ApiError.conflict("این نام کاربری قبلاً استفاده شده است");
      }
      if (phoneChanges) {
        const other = newPhone ? await tx.user.findUnique({ where: { phone: newPhone }, select: { id: true } }) : null;
        if (other && other.id !== user.id) throw ApiError.conflict("این شماره موبایل برای حساب دیگری ثبت شده است");
        if (newPhone && user.role !== Role.PARENT) {
          const parent = await tx.parent.findUnique({ where: { phone: newPhone }, select: { id: true } });
          if (parent) throw ApiError.conflict("این شماره موبایل برای حساب دیگری ثبت شده است");
        }
      }
      const data = {
        ...(allowed.includes("firstName") && input.firstName !== undefined ? { firstName: input.firstName } : {}),
        ...(allowed.includes("lastName") && input.lastName !== undefined ? { lastName: input.lastName } : {}),
        ...(phoneChanges ? { phone: newPhone } : {}),
        ...(usernameChanges ? { username: input.username } : {}),
      };
      const saved = await tx.user.update({ where: { id: user.id }, data, include: withStudent });
      if (user.role === Role.PARENT) await tx.parent.updateMany({ where: { userId: user.id }, data: { ...(data.firstName ? { firstName: data.firstName } : {}), ...(data.lastName ? { lastName: data.lastName } : {}), ...(data.phone ? { phone: data.phone } : {}) } });
      return saved;
    });
    return toPublicUser(updated);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw ApiError.conflict(usernameChanges ? "این نام کاربری قبلاً استفاده شده است" : "این شماره موبایل برای حساب دیگری ثبت شده است");
    }
    throw err;
  }
}
