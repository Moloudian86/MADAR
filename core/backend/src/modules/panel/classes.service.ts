import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";
import { assertUsable } from "./gradeLevels.service";
import { canTeach, canTeachWhere } from "./teacherEligibility";

/**
 * School classes (SchoolClass) and who sits in them (Student.classId). No new tables: the existing model is enough.
 * Only the fields the admin screens need are returned: never a user id, password, permissions or national code.
 */

const rowSelect = {
  id: true,
  name: true,
  gradeLevel: true,
  academicYear: true,
  homeroomTeacherId: true,
  homeroomTeacher: { select: { id: true, firstName: true, lastName: true } },
  _count: { select: { students: true } },
} satisfies Prisma.SchoolClassSelect;

type ClassRow = Prisma.SchoolClassGetPayload<{ select: typeof rowSelect }>;

const present = (c: ClassRow) => ({
  id: c.id,
  name: c.name,
  gradeLevel: c.gradeLevel,
  academicYear: c.academicYear,
  homeroomTeacherId: c.homeroomTeacherId,
  homeroomTeacher: c.homeroomTeacher ? `${c.homeroomTeacher.firstName} ${c.homeroomTeacher.lastName}` : null,
  studentCount: c._count.students,
});

const studentSelect = { id: true, studentCode: true, firstName: true, lastName: true, gradeLevel: true, isActive: true } satisfies Prisma.StudentSelect;

const isUnique = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
const DUPLICATE = "کلاسی با همین نام در همین سال تحصیلی وجود دارد";

async function assertTeacher(id: number | null | undefined, current?: number | null) {
  if (id === null || id === undefined || id === current) return; // keeping the teacher the class already has is always fine
  const t = await prisma.teacher.findUnique({ where: { id }, select: { isActive: true, user: { select: { isActive: true } } } });
  if (!t) throw ApiError.badRequest("معلم انتخاب‌شده وجود ندارد");
  if (!canTeach(t)) throw ApiError.badRequest("معلم انتخاب‌شده غیرفعال است");
}

export async function list(q: { gradeLevel?: number; academicYear?: string }) {
  const rows = await prisma.schoolClass.findMany({
    where: { ...(q.gradeLevel ? { gradeLevel: q.gradeLevel } : {}), ...(q.academicYear ? { academicYear: q.academicYear } : {}) },
    select: rowSelect,
    orderBy: [{ academicYear: "desc" }, { gradeLevel: "asc" }, { name: "asc" }],
  });
  return rows.map(present);
}

/** Teachers the admin can choose as homeroom teacher. */
export async function teacherOptions() {
  const rows = await prisma.teacher.findMany({ where: canTeachWhere, select: { id: true, firstName: true, lastName: true }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] });
  return rows.map((t) => ({ id: t.id, name: `${t.firstName} ${t.lastName}` }));
}

export async function getWithStudents(id: number) {
  const c = await prisma.schoolClass.findUnique({ where: { id }, select: { ...rowSelect, students: { select: studentSelect, orderBy: [{ lastName: "asc" }, { firstName: "asc" }] } } });
  if (!c) throw ApiError.notFound("کلاس پیدا نشد");
  const { students, ...row } = c;
  return { ...present(row), students };
}

export async function create(input: { name: string; gradeLevel: number; academicYear: string; homeroomTeacherId?: number | null }) {
  await assertUsable(input.gradeLevel);
  await assertTeacher(input.homeroomTeacherId);
  try {
    return present(await prisma.schoolClass.create({ data: { ...input, homeroomTeacherId: input.homeroomTeacherId ?? null }, select: rowSelect }));
  } catch (e) {
    if (isUnique(e)) throw ApiError.conflict(DUPLICATE);
    throw e;
  }
}

export async function update(id: number, input: { name?: string; gradeLevel?: number; academicYear?: string; homeroomTeacherId?: number | null }) {
  const existing = await prisma.schoolClass.findUnique({ where: { id }, select: { id: true, gradeLevel: true, homeroomTeacherId: true } });
  if (!existing) throw ApiError.notFound("کلاس پیدا نشد");
  await assertTeacher(input.homeroomTeacherId, existing.homeroomTeacherId);
  // The grade of a class cannot change while students of the old grade sit in it (a class has ONE grade).
  if (input.gradeLevel !== undefined && input.gradeLevel !== existing.gradeLevel) {
    await assertUsable(input.gradeLevel);
    const others = await prisma.student.count({ where: { classId: id } });
    if (others > 0) throw ApiError.conflict("این کلاس دانش‌آموز دارد؛ پایهٔ آن را نمی‌توان تغییر داد. ابتدا دانش‌آموزان را منتقل کنید");
  }
  try {
    return present(await prisma.schoolClass.update({ where: { id }, data: input, select: rowSelect }));
  } catch (e) {
    if (isUnique(e)) throw ApiError.conflict(DUPLICATE);
    throw e;
  }
}

/** Deleting is allowed only for an EMPTY class that has no timetable and no homework. Otherwise nothing is deleted. */
export async function remove(id: number) {
  const c = await prisma.schoolClass.findUnique({ where: { id }, select: { _count: { select: { students: true, classSubjects: true, homeworks: true } } } });
  if (!c) throw ApiError.notFound("کلاس پیدا نشد");
  if (c._count.students > 0) throw ApiError.conflict("این کلاس دانش‌آموز دارد؛ ابتدا دانش‌آموزان را به کلاس دیگری منتقل کنید");
  if (c._count.classSubjects > 0 || c._count.homeworks > 0) throw ApiError.conflict("این کلاس برنامهٔ درسی یا تکلیف دارد و حذف آن امن نیست");
  await prisma.schoolClass.delete({ where: { id } });
}

/** Put a student into a class, move him to another one, or (classId = null) take him out. Grade must match. */
export async function moveStudent(studentId: number, classId: number | null) {
  const student = await prisma.student.findUnique({ where: { id: studentId }, select: { id: true, gradeLevel: true, classId: true } });
  if (!student) throw ApiError.notFound("دانش‌آموز پیدا نشد");
  if (classId !== null) {
    const cls = await prisma.schoolClass.findUnique({ where: { id: classId }, select: { gradeLevel: true } });
    if (!cls) throw ApiError.notFound("کلاس پیدا نشد");
    if (cls.gradeLevel !== student.gradeLevel) throw ApiError.badRequest("پایهٔ کلاس با پایهٔ دانش‌آموز یکی نیست");
  }
  const updated = await prisma.student.update({
    where: { id: studentId },
    data: { classId },
    select: { ...studentSelect, class: { select: { id: true, name: true, academicYear: true } } },
  });
  return { ...updated, classId: updated.class?.id ?? null, className: updated.class?.name ?? null };
}
