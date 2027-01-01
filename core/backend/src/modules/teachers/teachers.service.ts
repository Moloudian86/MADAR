import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";

// The public site never sees user ids, account data or hidden (inactive) teachers.
const publicSelect = {
  id: true,
  firstName: true,
  lastName: true,
  position: true,
  subject: true,
  degree: true,
  experienceYears: true,
  bio: true,
  imageUrl: true,
} satisfies Prisma.TeacherSelect;

export const listPublic = () =>
  prisma.teacher.findMany({ where: { isActive: true }, select: publicSelect, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] });

/** For the admin: the profile fields + whether the teacher has a login. Never the user's id, password or permissions. */
const adminSelect = {
  ...publicSelect,
  sortOrder: true,
  isActive: true,
  userId: true,
  createdAt: true,
} satisfies Prisma.TeacherSelect;

const presentAdmin = ({ userId, ...t }: Prisma.TeacherGetPayload<{ select: typeof adminSelect }>) => ({ ...t, hasAccount: userId !== null });

export async function listAll() {
  const rows = await prisma.teacher.findMany({ select: adminSelect, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] });
  return rows.map(presentAdmin);
}

export async function create(data: Prisma.TeacherUncheckedCreateInput) {
  return presentAdmin(await prisma.teacher.create({ data, select: adminSelect }));
}

/**
 * Edit the public profile of a teacher. When the teacher has a login, the name and job title are kept equal
 * in the login (users) in the same transaction, so the staff list and "my account" never disagree with the website.
 */
export async function update(id: number, data: Prisma.TeacherUncheckedUpdateInput) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.teacher.findUnique({ where: { id }, select: { userId: true } });
    if (!existing) throw ApiError.notFound("معلم پیدا نشد");
    const row = await tx.teacher.update({ where: { id }, data, select: adminSelect });
    if (existing.userId && (data.firstName !== undefined || data.lastName !== undefined || data.position !== undefined)) {
      await tx.user.update({
        where: { id: existing.userId },
        data: {
          ...(typeof data.firstName === "string" ? { firstName: data.firstName } : {}),
          ...(typeof data.lastName === "string" ? { lastName: data.lastName } : {}),
          ...(typeof data.position === "string" ? { position: data.position } : {}),
        },
      });
    }
    return presentAdmin(row);
  });
}

/**
 * Delete is refused when the teacher has a login or is used by classes / grades / homework:
 * hiding him (isActive = false) removes him from the website without breaking anything.
 */
export async function remove(id: number) {
  const row = await prisma.teacher.findUnique({ where: { id }, select: { userId: true } });
  if (!row) throw ApiError.notFound("معلم پیدا نشد");
  if (row.userId) throw ApiError.conflict("این معلم حساب ورود دارد؛ به‌جای حذف، او را از سایت مخفی کنید و حسابش را غیرفعال کنید");
  try {
    await prisma.teacher.delete({ where: { id } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") {
      throw ApiError.conflict("این معلم در کلاس‌ها، نمرات یا تکالیف استفاده شده است؛ به‌جای حذف، او را مخفی کنید");
    }
    throw err;
  }
}
