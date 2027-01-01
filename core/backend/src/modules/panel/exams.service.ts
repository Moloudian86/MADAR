import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";
import { phaseOf } from "./exams.rules";
import { removeStored } from "./homework.files";

/**
 * The exam timetable (table Exam). Only names and times are returned: never a user id, phone or password.
 */

export const rowSelect = {
  id: true,
  classId: true,
  title: true,
  kind: true,
  teacherId: true,
  subjectId: true,
  examDate: true,
  startTime: true,
  endTime: true,
  description: true,
  class: { select: { name: true } },
  subject: { select: { title: true } },
} satisfies Prisma.ExamSelect;
export type Row = Prisma.ExamGetPayload<{ select: typeof rowSelect }>;

export const present = (e: Row) => ({
  id: e.id,
  title: e.title,
  kind: e.kind,
  phase: phaseOf(e.examDate, e.startTime, e.endTime),
  classId: e.classId,
  className: e.class.name,
  subjectId: e.subjectId,
  subject: e.subject.title,
  examDate: e.examDate.toISOString().slice(0, 10),
  startTime: e.startTime,
  endTime: e.endTime,
  description: e.description,
});

export const toDate = (v: string) => new Date(`${v}T00:00:00.000Z`);
const order = [{ examDate: "asc" as const }, { startTime: "asc" as const }, { id: "asc" as const }];
const overlaps = (aS: string, aE: string, bS: string, bE: string) => aS < bE && aE > bS;

type Tx = Prisma.TransactionClient;
type Slot = { examDate: string; startTime: string; endTime: string; subjectId: number };

export async function validate(tx: Tx, classId: number, slot: Slot, selfId?: number, subjectChanged = true) {
  if (slot.endTime <= slot.startTime) throw ApiError.badRequest("ساعت پایان باید بعد از ساعت شروع باشد");
  const cls = await tx.schoolClass.findUnique({ where: { id: classId }, select: { gradeLevel: true } });
  if (!cls) throw ApiError.notFound("کلاس پیدا نشد");
  const subject = await tx.subject.findUnique({ where: { id: slot.subjectId }, select: { gradeLevel: true, isActive: true } });
  if (!subject) throw ApiError.notFound("درس پیدا نشد");
  if (subjectChanged && !subject.isActive) throw ApiError.badRequest("این درس غیرفعال است و برای امتحان جدید قابل انتخاب نیست");
  if (subject.gradeLevel !== null && subject.gradeLevel !== cls.gradeLevel) throw ApiError.badRequest("این درس برای پایهٔ این کلاس مجاز نیست");

  const sameDay = await tx.exam.findMany({ where: { classId, examDate: toDate(slot.examDate) }, select: { id: true, startTime: true, endTime: true, subject: { select: { title: true } } } });
  for (const o of sameDay) {
    if (o.id !== selfId && overlaps(slot.startTime, slot.endTime, o.startTime, o.endTime)) throw ApiError.conflict(`این کلاس در همین روز ساعت ${o.startTime} تا ${o.endTime} امتحان «${o.subject.title}» دارد`);
  }
}

export async function list(q: { classId?: number }) {
  return (await prisma.exam.findMany({ where: q.classId ? { classId: q.classId } : {}, select: rowSelect, orderBy: order })).map(present);
}

export async function create(input: { classId: number; subjectId: number; examDate: string; startTime: string; endTime: string; description?: string | null }, extra: { title?: string; kind?: "MULTIPLE_CHOICE" | "DESCRIPTIVE"; teacherId?: number } = {}) {
  const { classId, description, ...slot } = input;
  return prisma.$transaction(async (tx) => {
    await validate(tx, classId, slot);
    return present(await tx.exam.create({ data: { classId, subjectId: slot.subjectId, ...extra, examDate: toDate(slot.examDate), startTime: slot.startTime, endTime: slot.endTime, description: description || null }, select: rowSelect }));
  });
}

export async function update(id: number, patch: Partial<Slot> & { description?: string | null }) {
  return prisma.$transaction(async (tx) => {
    const cur = await tx.exam.findUnique({ where: { id }, select: { id: true, classId: true, subjectId: true, examDate: true, startTime: true, endTime: true } });
    if (!cur) throw ApiError.notFound("امتحان پیدا نشد");
    const slot: Slot = { subjectId: patch.subjectId ?? cur.subjectId, examDate: patch.examDate ?? cur.examDate.toISOString().slice(0, 10), startTime: patch.startTime ?? cur.startTime, endTime: patch.endTime ?? cur.endTime };
    await validate(tx, cur.classId, slot, id, slot.subjectId !== cur.subjectId);
    return present(await tx.exam.update({ where: { id }, data: { subjectId: slot.subjectId, examDate: toDate(slot.examDate), startTime: slot.startTime, endTime: slot.endTime, ...(patch.description === undefined ? {} : { description: patch.description || null }) }, select: rowSelect }));
  });
}

export async function remove(id: number) {
  try {
    const files = await prisma.examSubmission.findMany({ where: { examId: id }, select: { storedFile: true } });
    await prisma.exam.delete({ where: { id } });
    files.forEach((f) => removeStored(f.storedFile)); // answer files of descriptive exams must not stay on the disk
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") throw ApiError.notFound("امتحان پیدا نشد");
    throw e;
  }
}

/** Exams of one class (student / parent panels: the caller already checked that the person may see this class). */
export async function forClass(classId: number | null) {
  if (classId === null) return [];
  return (await prisma.exam.findMany({ where: { classId }, select: rowSelect, orderBy: order })).map(present);
}

/**
 * Exams a teacher is connected to by the EXISTING relations: all exams of the classes where he is the homeroom teacher,
 * plus the exams of the subjects he teaches (timetable lessons) in other classes.
 */
export async function forTeacher(teacherId: number) {
  const [homeroom, lessons] = await Promise.all([
    prisma.schoolClass.findMany({ where: { homeroomTeacherId: teacherId }, select: { id: true } }),
    prisma.classSubject.findMany({ where: { teacherId }, select: { classId: true, subjectId: true } }),
  ]);
  const homeroomIds = new Set(homeroom.map((c) => c.id));
  const taught = new Set(lessons.map((l) => `${l.classId}:${l.subjectId}`));
  const classIds = [...new Set([...homeroomIds, ...lessons.map((l) => l.classId)])];
  if (!classIds.length) return [];
  const rows = await prisma.exam.findMany({ where: { classId: { in: classIds } }, select: rowSelect, orderBy: order });
  return rows.filter((e) => homeroomIds.has(e.classId) || taught.has(`${e.classId}:${e.subjectId}`)).map(present);
}
