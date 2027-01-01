import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";

/**
 * Dynamic academic grades ("پایه"). The list lives in the database (table grade_levels), edited by the admin; there is no enum
 * and no fixed 1-6 anywhere. `level` is the stable internal code that classes / students / subjects / enrollments already store
 * in their grade_level columns, so renaming or re-ordering a grade never touches any other data.
 */
const select = { id: true, level: true, name: true, sortOrder: true, isActive: true } satisfies Prisma.GradeLevelSelect;
const DUPLICATE = "پایه‌ای با این نام قبلاً ثبت شده است";
const isUnique = (e: unknown) => (e as { code?: string } | null)?.code === "P2002";

/** Public list (enrollment form, labels in every panel): every grade, inactive ones flagged. Only names / order, nothing secret. */
export function listPublic() {
  return prisma.gradeLevel.findMany({ select, orderBy: [{ sortOrder: "asc" }, { level: "asc" }] });
}

async function usage(level: number) {
  const [classes, students, subjects, enrollments] = await Promise.all([
    prisma.schoolClass.count({ where: { gradeLevel: level } }),
    prisma.student.count({ where: { OR: [{ gradeLevel: level }, { entryGrade: level }] } }),
    prisma.subject.count({ where: { gradeLevel: level } }),
    prisma.enrollment.count({ where: { gradeLevel: level } }),
  ]);
  return { classes, students, subjects, enrollments };
}

/** Admin list: with how much data depends on each grade (so the screen can say why a delete is blocked). */
export async function listForAdmin() {
  const rows = await listPublic();
  return Promise.all(rows.map(async (g) => ({ ...g, usage: await usage(g.level) })));
}

export async function create(input: { name: string; isActive: boolean }) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const agg = await prisma.gradeLevel.aggregate({ _max: { level: true, sortOrder: true } });
    try {
      return await prisma.gradeLevel.create({
        data: { name: input.name, isActive: input.isActive, level: (agg._max.level ?? 0) + 1, sortOrder: (agg._max.sortOrder ?? 0) + 1 },
        select,
      });
    } catch (e) {
      if (!isUnique(e)) throw e;
      if (await prisma.gradeLevel.findUnique({ where: { name: input.name }, select: { id: true } })) throw ApiError.conflict(DUPLICATE);
      // otherwise two admins took the same level at the same moment: try again with the next number
    }
  }
  throw ApiError.conflict("ثبت پایه انجام نشد؛ دوباره تلاش کنید");
}

export async function update(id: number, input: { name?: string; sortOrder?: number; isActive?: boolean }) {
  const cur = await prisma.gradeLevel.findUnique({ where: { id }, select: { id: true } });
  if (!cur) throw ApiError.notFound("پایه پیدا نشد");
  try {
    return await prisma.gradeLevel.update({ where: { id }, data: input, select });
  } catch (e) {
    if (isUnique(e)) throw ApiError.conflict(DUPLICATE);
    throw e;
  }
}

/** The new display order: the ids in the order the admin wants (position 1, 2, 3 ...). */
export async function reorder(ids: number[]) {
  if (new Set(ids).size !== ids.length) throw ApiError.badRequest("فهرست ترتیب تکراری دارد");
  const found = await prisma.gradeLevel.count({ where: { id: { in: ids } } });
  if (found !== ids.length) throw ApiError.badRequest("یکی از پایه‌ها پیدا نشد");
  await prisma.$transaction(ids.map((id, i) => prisma.gradeLevel.update({ where: { id }, data: { sortOrder: i + 1 } })));
  return listPublic();
}

/** Deleting is allowed ONLY for a grade nothing depends on. Otherwise nothing is deleted and the message says why. */
export async function remove(id: number) {
  const g = await prisma.gradeLevel.findUnique({ where: { id }, select: { id: true, level: true, name: true } });
  if (!g) throw ApiError.notFound("پایه پیدا نشد");
  const u = await usage(g.level);
  const parts = [u.classes && `${u.classes} کلاس`, u.students && `${u.students} دانش‌آموز`, u.subjects && `${u.subjects} درس`, u.enrollments && `${u.enrollments} درخواست ثبت‌نام`].filter(Boolean);
  if (parts.length) throw ApiError.conflict(`پایهٔ «${g.name}» حذف نمی‌شود چون اطلاعات وابسته دارد (${parts.join("، ")}). اگر نمی‌خواهید دیگر استفاده شود، آن را غیرفعال کنید`);
  await prisma.gradeLevel.delete({ where: { id } });
}

/** Used by every place that creates / moves something into a grade: the grade must exist in the list and be active. */
export async function assertUsable(level: number) {
  const g = await prisma.gradeLevel.findUnique({ where: { level }, select: { name: true, isActive: true } });
  if (!g) throw ApiError.badRequest("پایهٔ انتخاب‌شده در فهرست پایه‌ها وجود ندارد");
  if (!g.isActive) throw ApiError.badRequest(`پایهٔ «${g.name}» غیرفعال است`);
}
