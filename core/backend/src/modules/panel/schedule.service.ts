import { Prisma, Weekday } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";
import { canTeach } from "./teacherEligibility";

/**
 * The weekly timetable of a class = rows of the EXISTING table ClassSubject (class + subject + teacher + weekday + times).
 * No new table, no migration. Rows without a weekday (old "this class has this subject" rows) are not part of the timetable.
 * Only names are returned: never a user id, phone, password or permissions.
 */

const WEEKDAY_ORDER: Weekday[] = ["SATURDAY", "SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY"];
const WEEKDAY_FA: Record<Weekday, string> = { SATURDAY: "شنبه", SUNDAY: "یکشنبه", MONDAY: "دوشنبه", TUESDAY: "سه‌شنبه", WEDNESDAY: "چهارشنبه", THURSDAY: "پنجشنبه" };

const rowSelect = {
  id: true,
  classId: true,
  subjectId: true,
  teacherId: true,
  weekday: true,
  startTime: true,
  endTime: true,
  subject: { select: { title: true } },
  teacher: { select: { firstName: true, lastName: true } },
} satisfies Prisma.ClassSubjectSelect;
type Row = Prisma.ClassSubjectGetPayload<{ select: typeof rowSelect }>;

const present = (r: Row) => ({
  id: r.id,
  classId: r.classId,
  weekday: r.weekday,
  startTime: r.startTime,
  endTime: r.endTime,
  subjectId: r.subjectId,
  subject: r.subject.title,
  teacherId: r.teacherId,
  teacher: r.teacher ? `${r.teacher.firstName} ${r.teacher.lastName}` : null,
});

const sorted = <T extends { weekday: Weekday | null; startTime: string | null }>(rows: T[]) =>
  [...rows].sort((a, b) => WEEKDAY_ORDER.indexOf(a.weekday ?? "THURSDAY") - WEEKDAY_ORDER.indexOf(b.weekday ?? "THURSDAY") || (a.startTime ?? "").localeCompare(b.startTime ?? ""));

/** Two time ranges overlap when each starts before the other ends (touching ends, 08:00-09:00 and 09:00-10:00, is fine). */
const overlaps = (aStart: string, aEnd: string, bStart: string | null, bEnd: string | null) => !!bStart && !!bEnd && aStart < bEnd && aEnd > bStart;

type Tx = Prisma.TransactionClient;
type Slot = { weekday: Weekday; startTime: string; endTime: string; subjectId: number; teacherId: number | null };

/** Every rule about ONE session. `selfId` = the session being edited (it must not conflict with itself). */
async function validate(tx: Tx, classId: number, slot: Slot, selfId?: number, subjectChanged = true) {
  if (slot.endTime <= slot.startTime) throw ApiError.badRequest("ساعت پایان باید بعد از ساعت شروع باشد");

  const cls = await tx.schoolClass.findUnique({ where: { id: classId }, select: { gradeLevel: true } });
  if (!cls) throw ApiError.notFound("کلاس پیدا نشد");

  const subject = await tx.subject.findUnique({ where: { id: slot.subjectId }, select: { gradeLevel: true, isActive: true } });
  if (!subject) throw ApiError.badRequest("درس انتخاب‌شده وجود ندارد");
  // an inactive subject cannot be chosen for a NEW lesson; a lesson that already has it may keep it
  if (!subject.isActive && subjectChanged) throw ApiError.badRequest("این درس غیرفعال است و برای برنامهٔ جدید قابل انتخاب نیست");
  if (subject.gradeLevel !== null && subject.gradeLevel !== cls.gradeLevel) throw ApiError.badRequest("این درس مخصوص پایهٔ دیگری است و برای این کلاس مناسب نیست");

  if (slot.teacherId !== null) {
    const teacher = await tx.teacher.findUnique({ where: { id: slot.teacherId }, select: { isActive: true, user: { select: { isActive: true } } } });
    if (!teacher) throw ApiError.badRequest("معلم انتخاب‌شده وجود ندارد");
    if (!canTeach(teacher)) throw ApiError.badRequest("معلم انتخاب‌شده غیرفعال است");
  }

  const sameDay = await tx.classSubject.findMany({
    where: { weekday: slot.weekday },
    select: { id: true, classId: true, teacherId: true, startTime: true, endTime: true, class: { select: { name: true } } },
  });
  for (const o of sameDay) {
    if (o.id === selfId || !overlaps(slot.startTime, slot.endTime, o.startTime, o.endTime)) continue;
    if (o.classId === classId) throw ApiError.conflict(`این کلاس در روز ${WEEKDAY_FA[slot.weekday]} ساعت ${o.startTime} تا ${o.endTime} درس دیگری دارد`);
    if (slot.teacherId !== null && o.teacherId === slot.teacherId) throw ApiError.conflict(`این معلم در همین زمان در کلاس «${o.class.name}» درس دارد`);
  }
}


export async function subjects() {
  return prisma.subject.findMany({ select: { id: true, title: true, gradeLevel: true, isActive: true }, orderBy: [{ title: "asc" }, { id: "asc" }] });
}

export async function classSchedule(classId: number) {
  const cls = await prisma.schoolClass.findUnique({
    where: { id: classId },
    select: { id: true, name: true, gradeLevel: true, academicYear: true, homeroomTeacher: { select: { firstName: true, lastName: true } } },
  });
  if (!cls) throw ApiError.notFound("کلاس پیدا نشد");
  const rows = await prisma.classSubject.findMany({ where: { classId, weekday: { not: null } }, select: rowSelect });
  return {
    class: { id: cls.id, name: cls.name, gradeLevel: cls.gradeLevel, academicYear: cls.academicYear, homeroomTeacher: cls.homeroomTeacher ? `${cls.homeroomTeacher.firstName} ${cls.homeroomTeacher.lastName}` : null },
    sessions: sorted(rows).map(present),
  };
}

/**
 * A timetable lesson with a teacher also makes him THE teacher of that class + subject (TeachingAssignment),
 * so grades/homework work even for lessons that are later removed from the timetable.
 * Deleting a session never deletes the assignment (see deleteSession).
 */
async function syncAssignment(tx: Tx, classId: number, subjectId: number, teacherId: number | null) {
  if (teacherId === null) return;
  await tx.teachingAssignment.upsert({
    where: { classId_subjectId: { classId, subjectId } },
    create: { classId, subjectId, teacherId },
    update: { teacherId },
  });
}

export async function createSession(classId: number, input: { weekday: Weekday; startTime: string; endTime: string; subjectId: number; teacherId?: number | null }) {
  const slot: Slot = { ...input, teacherId: input.teacherId ?? null };
  return prisma.$transaction(async (tx) => {
    await validate(tx, classId, slot);
    const row = await tx.classSubject.create({ data: { classId, ...slot }, select: rowSelect });
    await syncAssignment(tx, classId, slot.subjectId, slot.teacherId);
    return present(row);
  });
}

export async function updateSession(id: number, patch: Partial<Slot>) {
  return prisma.$transaction(async (tx) => {
    const cur = await tx.classSubject.findUnique({ where: { id }, select: { id: true, classId: true, weekday: true, startTime: true, endTime: true, subjectId: true, teacherId: true } });
    if (!cur) throw ApiError.notFound("جلسه پیدا نشد");
    // Old rows may have no day / time yet: then the patch must bring them.
    const slot = { weekday: patch.weekday ?? cur.weekday, startTime: patch.startTime ?? cur.startTime, endTime: patch.endTime ?? cur.endTime, subjectId: patch.subjectId ?? cur.subjectId, teacherId: patch.teacherId === undefined ? cur.teacherId : patch.teacherId };
    if (!slot.weekday || !slot.startTime || !slot.endTime) throw ApiError.badRequest("روز و ساعت شروع و پایان باید مشخص شود");
    await validate(tx, cur.classId, slot as Slot, id, slot.subjectId !== cur.subjectId);
    const row = await tx.classSubject.update({ where: { id }, data: slot, select: rowSelect });
    await syncAssignment(tx, cur.classId, slot.subjectId, slot.teacherId);
    return present(row);
  });
}

/** Deletes ONE timetable session only. The TeachingAssignment of that class + subject stays: the teacher keeps his subject (grades, homework). */
export async function deleteSession(id: number) {
  try {
    await prisma.classSubject.delete({ where: { id } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") throw ApiError.notFound("جلسه پیدا نشد");
    throw e;
  }
}
