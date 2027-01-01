import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { assertUsable } from "./gradeLevels.service";
import { ApiError } from "../../utils/ApiError";

/**
 * School subjects (table Subject). Subjects are never deleted: an inactive subject simply cannot be chosen for NEW
 * timetable lessons or exams, while everything that already uses it (lessons, grades, homework, exams) keeps working.
 */

const select = { id: true, title: true, gradeLevel: true, isActive: true } satisfies Prisma.SubjectSelect;
const DUPLICATE = "درسی با همین نام و همین پایه از قبل وجود دارد";

export const list = () => prisma.subject.findMany({ select, orderBy: [{ title: "asc" }, { id: "asc" }] });

async function assertUnique(title: string, gradeLevel: number | null, selfId?: number) {
  const same = await prisma.subject.findMany({ where: { gradeLevel }, select: { id: true, title: true } });
  if (same.some((s) => s.id !== selfId && s.title.trim() === title)) throw ApiError.conflict(DUPLICATE);
}

export async function create(input: { title: string; gradeLevel: number | null; isActive: boolean }) {
  if (input.gradeLevel !== null) await assertUsable(input.gradeLevel);
  await assertUnique(input.title, input.gradeLevel);
  return prisma.subject.create({ data: input, select });
}

export async function update(id: number, input: { title?: string; gradeLevel?: number | null; isActive?: boolean }) {
  const cur = await prisma.subject.findUnique({ where: { id }, select });
  if (!cur) throw ApiError.notFound("درس پیدا نشد");
  const title = input.title ?? cur.title;
  const gradeLevel = input.gradeLevel === undefined ? cur.gradeLevel : input.gradeLevel;
  await assertUnique(title, gradeLevel, id);

  // Narrowing the allowed grade must not make old data wrong: no lesson / exam of ANOTHER grade may use the subject.
  if (gradeLevel !== null && gradeLevel !== cur.gradeLevel) {
    await assertUsable(gradeLevel);
    const [lessons, exams] = await Promise.all([
      prisma.classSubject.findMany({ where: { subjectId: id }, select: { class: { select: { gradeLevel: true } } } }),
      prisma.exam.findMany({ where: { subjectId: id }, select: { class: { select: { gradeLevel: true } } } }),
    ]);
    if ([...lessons, ...exams].some((r) => r.class.gradeLevel !== gradeLevel)) throw ApiError.conflict("این درس در برنامه یا امتحان کلاس‌های پایهٔ دیگری استفاده شده است؛ پایهٔ آن را نمی‌توان محدود کرد");
  }
  return prisma.subject.update({ where: { id }, data: { title, gradeLevel, ...(input.isActive === undefined ? {} : { isActive: input.isActive }) }, select });
}
