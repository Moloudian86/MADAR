import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";

/**
 * Subject categories (online classes, recorded videos): built from the REAL subjects in the database (no fixed list, nothing stored twice).
 * A category is a subject the person is related to (the lessons of the class / of the teacher / all active subjects for the admin),
 * plus any subject that already has content in his scope, with how many items it holds. Subjects with nothing in them are listed with 0,
 * so the page can say "no content yet". Content that belongs to no subject (old online sessions) is counted apart in `unassigned`.
 */
export interface SubjectCategories {
  subjects: { id: number; title: string; total: number }[];
  /** items without a subject (only online sessions can be like that); they are never hidden */
  unassigned: number;
  total: number;
}

export async function buildCategories(universe: Prisma.SubjectWhereInput, grouped: { subjectId: number | null; count: number }[]): Promise<SubjectCategories> {
  const counts = new Map<number, number>();
  let unassigned = 0;
  for (const g of grouped) (g.subjectId === null ? (unassigned += g.count) : counts.set(g.subjectId, (counts.get(g.subjectId) ?? 0) + g.count));
  const rows = await prisma.subject.findMany({
    where: { OR: [universe, ...(counts.size ? [{ id: { in: [...counts.keys()] } }] : [])] },
    select: { id: true, title: true },
  });
  const subjects = rows.map((s) => ({ id: s.id, title: s.title, total: counts.get(s.id) ?? 0 })).sort((a, b) => a.title.localeCompare(b.title, "fa"));
  return { subjects, unassigned, total: unassigned + subjects.reduce((n, s) => n + s.total, 0) };
}

/** Which subjects a person is related to (the base of his categories). `classId` narrows it to one class. */
export const universeOf = {
  admin: (classId?: number): Prisma.SubjectWhereInput => ({ isActive: true, ...(classId ? { classSubjects: { some: { classId } } } : {}) }),
  teacher: (teacherId: number, classId?: number): Prisma.SubjectWhereInput => ({ classSubjects: { some: { teacherId, ...(classId ? { classId } : {}) } } }),
  classOf: (classId: number | null): Prisma.SubjectWhereInput => ({ classSubjects: { some: { classId: classId ?? -1 } } }),
};
