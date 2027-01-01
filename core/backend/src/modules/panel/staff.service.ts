import bcrypt from "bcryptjs";
import { Prisma, Role } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AuthUser } from "../../middlewares/auth";
import { ApiError } from "../../utils/ApiError";
import { parsePermissions, withImplied, Permission } from "../../utils/permissions";
import { canChangePassword } from "../../utils/passwordPolicy";
import { generateTempPassword } from "../../utils/tempPassword";

/**
 * School staff accounts (role STAFF) and teacher accounts (role TEACHER), managed by the admin.
 *
 * Safety rules, all enforced here on the server:
 *   - only STAFF / TEACHER accounts can be touched; ADMIN, PARENT and STUDENT accounts look "not found"
 *   - nobody can change or deactivate his OWN account here (that is "حساب من")
 *   - a mobile number can belong to ONE account (users) and cannot be a parent's number
 *   - the temporary password is shown once, in the answer to the creating request; the database keeps only its bcrypt hash
 *   - passwordHash is never part of an answer (rows are built field by field)
 */

const MANAGED: Role[] = [Role.STAFF, Role.TEACHER];
const withTeacher = { teacher: { select: { id: true, position: true, isActive: true, nationalCode: true } } } satisfies Prisma.UserInclude;
type ManagedUser = Prisma.UserGetPayload<{ include: typeof withTeacher }>;

const NO_VALUE = "تعیین نشده";

function present(u: ManagedUser) {
  return {
    key: `u${u.id}`,
    userId: u.id,
    teacherId: u.teacher?.id ?? null,
    firstName: u.firstName,
    lastName: u.lastName,
    phone: u.phone,
    nationalCode: u.teacher?.nationalCode ?? null,
    position: u.role === Role.TEACHER ? u.teacher?.position ?? u.position : u.position,
    role: u.role,
    isActive: u.isActive,
    mustChangePassword: u.mustChangePassword,
    permissions: u.role === Role.STAFF ? parsePermissions(u.permissions) : [],
    createdAt: u.createdAt,
    hasAccount: true,
  };
}

/** Everybody the admin can manage: staff + teachers with an account, then teachers that have NO account yet. */
export async function list() {
  const [users, teachersWithoutAccount] = await Promise.all([
    prisma.user.findMany({ where: { role: { in: MANAGED } }, include: withTeacher, orderBy: { createdAt: "desc" } }),
    prisma.teacher.findMany({
      where: { userId: null },
      select: { id: true, firstName: true, lastName: true, position: true, isActive: true, createdAt: true, nationalCode: true },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    }),
  ]);
  return [
    ...users.map(present),
    ...teachersWithoutAccount.map((t) => ({
      key: `t${t.id}`,
      userId: null,
      teacherId: t.id,
      firstName: t.firstName,
      lastName: t.lastName,
      phone: null,
      nationalCode: t.nationalCode,
      position: t.position,
      role: Role.TEACHER,
      isActive: t.isActive,
      mustChangePassword: false,
      permissions: [] as string[],
      createdAt: t.createdAt,
      hasAccount: false,
    })),
  ];
}

type Db = Prisma.TransactionClient;

/** One mobile number = one login account, and a parent's number is not available for staff. */
async function assertPhoneFree(db: Db, phone: string, exceptUserId?: number) {
  const user = await db.user.findUnique({ where: { phone }, select: { id: true } });
  if (user && user.id !== exceptUserId) throw ApiError.conflict("این شماره موبایل برای حساب دیگری ثبت شده است");
  const parent = await db.parent.findUnique({ where: { phone }, select: { id: true } });
  if (parent) throw ApiError.conflict("این شماره موبایل متعلق به یکی از والدین است");
}

/**
 * One national code = ONE person. It is the login name of students and teachers, so it must not belong to another teacher or to a student
 * (otherwise "log in with the national code" could not know whom you mean).
 */
async function assertNationalCodeFree(db: Db, nationalCode: string, exceptTeacherId?: number) {
  const [teacher, student, parent] = await Promise.all([
    db.teacher.findUnique({ where: { nationalCode }, select: { id: true } }),
    db.student.findUnique({ where: { nationalCode }, select: { id: true } }),
    db.parent.findUnique({ where: { nationalCode }, select: { id: true } }),
  ]);
  if ((teacher && teacher.id !== exceptTeacherId) || student || parent) throw ApiError.conflict("این کد ملی برای شخص دیگری ثبت شده است");
}

async function loadManaged(db: Db, userId: number, actor: AuthUser): Promise<ManagedUser> {
  const target = await db.user.findUnique({ where: { id: userId }, include: withTeacher });
  if (!target || !MANAGED.includes(target.role)) throw ApiError.notFound("کاربر کادر پیدا نشد");
  if (target.id === actor.id) throw ApiError.badRequest("حساب خودتان را از بخش «حساب من» ویرایش کنید");
  return target;
}

export interface CreateInput {
  firstName: string;
  lastName: string;
  phone: string;
  position: string;
  role: "STAFF" | "TEACHER";
  permissions?: string[];
  nationalCode?: string;
}

/** what is saved: only known names, with every area's VIEW added when it has any action */
const clean = (list: string[]) => withImplied(parsePermissions(list));

/**
 * New staff / teacher account. In ONE transaction:
 *   1. User (role, phone, bcrypt hash of a random temporary password, mustChangePassword = true)
 *   2. for a TEACHER also a Teacher row linked to it (hidden from the public website until the profile is completed)
 */
export async function create(actor: AuthUser, input: CreateInput) {
  const permissions = input.permissions ?? [];
  if (permissions.length > 0 && actor.role !== Role.ADMIN) throw ApiError.forbidden("فقط مدیر می‌تواند دسترسی‌ها را تعیین کند");
  if (permissions.length > 0 && input.role !== "STAFF") throw ApiError.badRequest("دسترسی مدیریتی فقط برای کادر مدرسه است، نه معلم");

  // A teacher's first password is his national code (stored only as a bcrypt hash, changed at the first login); staff keep a random temporary one.
  const temporaryPassword = input.role === "TEACHER" && input.nationalCode ? input.nationalCode : generateTempPassword();
  const passwordHash = await bcrypt.hash(temporaryPassword, 10);

  return prisma.$transaction(async (tx) => {
    await assertPhoneFree(tx, input.phone);
    if (input.role === "TEACHER" && input.nationalCode) await assertNationalCodeFree(tx, input.nationalCode);
    const user = await tx.user.create({
      data: {
        phone: input.phone,
        passwordHash,
        role: input.role === "TEACHER" ? Role.TEACHER : Role.STAFF,
        firstName: input.firstName,
        lastName: input.lastName,
        position: input.position,
        ...(input.role === "STAFF" ? { permissions: clean(permissions) } : {}),
        mustChangePassword: input.role === "TEACHER" ? canChangePassword(Role.TEACHER) : true,
      },
    });
    const teacher =
      input.role === "TEACHER"
        ? await tx.teacher.create({
            data: { userId: user.id, nationalCode: input.nationalCode ?? null, firstName: input.firstName, lastName: input.lastName, position: input.position, subject: NO_VALUE, degree: NO_VALUE, isActive: false },
            select: { id: true, position: true, isActive: true, nationalCode: true },
          })
        : null;
    return { user: present({ ...user, teacher }), credentials: { username: input.nationalCode ?? input.phone, phone: input.phone, temporaryPassword } };
  });
}

/** An existing teacher (public staff page) that has no login yet gets one. A teacher that already has a user never gets a second one. */
export async function createTeacherAccount(teacherId: number, phone: string, nationalCodeInput?: string) {
  return prisma.$transaction(async (tx) => {
    const teacher = await tx.teacher.findUnique({ where: { id: teacherId }, select: { id: true, userId: true, firstName: true, lastName: true, position: true, isActive: true, nationalCode: true } });
    if (!teacher) throw ApiError.notFound("معلم پیدا نشد");
    if (teacher.userId) throw ApiError.conflict("این معلم از قبل حساب کاربری دارد");
    const nationalCode = teacher.nationalCode ?? nationalCodeInput;
    if (!nationalCode) throw ApiError.badRequest("کد ملی معلم را وارد کنید");
    if (!teacher.nationalCode) await assertNationalCodeFree(tx, nationalCode, teacher.id);
    await assertPhoneFree(tx, phone);
    const temporaryPassword = nationalCode; // first password = national code, stored as a bcrypt hash
    const passwordHash = await bcrypt.hash(temporaryPassword, 10);
    const user = await tx.user.create({
      data: { phone, passwordHash, role: Role.TEACHER, firstName: teacher.firstName, lastName: teacher.lastName, position: teacher.position, mustChangePassword: canChangePassword(Role.TEACHER) },
    });
    await tx.teacher.update({ where: { id: teacher.id }, data: { userId: user.id, nationalCode } });
    return { user: present({ ...user, teacher: { id: teacher.id, position: teacher.position, isActive: teacher.isActive, nationalCode } }), credentials: { username: nationalCode, phone, temporaryPassword } };
  });
}

export async function update(
  actor: AuthUser,
  userId: number,
  input: { firstName?: string; lastName?: string; phone?: string; position?: string; nationalCode?: string; resetPasswordToNationalCode?: boolean }
) {
  // Hash outside the transaction (slow work first). Only used when the admin asked for the reset.
  const needsReset = input.resetPasswordToNationalCode === true;
  return prisma.$transaction(async (tx) => {
    const target = await loadManaged(tx, userId, actor);
    const teacherRow = target.teacher;
    if ((input.nationalCode !== undefined || needsReset) && !teacherRow) throw ApiError.badRequest("کد ملی فقط برای معلم قابل ثبت است");
    const newCode = input.nationalCode ?? teacherRow?.nationalCode ?? null;
    if (needsReset && !newCode) throw ApiError.badRequest("برای بازنشانی رمز، اول کد ملی معلم را ثبت کنید");
    if (input.nationalCode !== undefined && input.nationalCode !== teacherRow?.nationalCode) await assertNationalCodeFree(tx, input.nationalCode, teacherRow!.id);
    const resetData = needsReset ? { passwordHash: await bcrypt.hash(newCode!, 10), mustChangePassword: true, passwordChangedAt: new Date() } : {};
    if (input.phone && input.phone !== target.phone) await assertPhoneFree(tx, input.phone, target.id);
    const updated = await tx.user.update({
      where: { id: target.id },
      data: { firstName: input.firstName, lastName: input.lastName, phone: input.phone, position: input.position, ...resetData },
      include: withTeacher,
    });
    let teacher = updated.teacher;
    if (target.teacher) {
      teacher = await tx.teacher.update({
        where: { id: target.teacher.id },
        data: { firstName: input.firstName, lastName: input.lastName, position: input.position, ...(input.nationalCode !== undefined ? { nationalCode: input.nationalCode } : {}) },
        select: { id: true, position: true, isActive: true, nationalCode: true },
      });
    }
    return present({ ...updated, teacher });
  });
}

/**
 * Activate / deactivate the LOGIN. A deactivated user cannot log in, and his existing login token stops working at once
 * (the middleware reads isActive from the database on every request). The public teacher profile is not touched.
 */
export async function setActive(actor: AuthUser, userId: number, isActive: boolean) {
  const target = await loadManaged(prisma, userId, actor);
  const updated = await prisma.user.update({ where: { id: target.id }, data: { isActive }, include: withTeacher });
  return present(updated);
}

export async function setPermissions(actor: AuthUser, userId: number, permissions: string[]) {
  const target = await loadManaged(prisma, userId, actor);
  if (target.role !== Role.STAFF) throw ApiError.badRequest("فقط برای کادر مدرسه می‌توان دسترسی تعیین کرد");
  const updated = await prisma.user.update({ where: { id: target.id }, data: { permissions: clean(permissions) }, include: withTeacher });
  return present(updated);
}
