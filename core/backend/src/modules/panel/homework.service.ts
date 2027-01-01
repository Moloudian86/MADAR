import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";
import { removeStored, StoredFile } from "./homework.files";
import { deadlineOf, isPastDeadline, statusOf } from "./homework.rules";
import { createHomeworkSchema, updateHomeworkSchema } from "./homework.schema";
import { assertTeachesSubject } from "./teacher.service";
import { toDate } from "./teacher.schema";

/**
 * Homework (Homework table, extended) + the students' answers (HomeworkSubmission, ONE row per homework and student).
 * Teacher: only his OWN homework. Student: only homework of HIS class. Parent: the same data as his child, read only.
 * Files are private: the answers below only say that a file exists; the bytes go through homework.routes.ts after a check.
 */

const teacherName = { select: { firstName: true, lastName: true } };
const fullName = (t: { firstName: string; lastName: string } | null) => (t ? `${t.firstName} ${t.lastName}` : null);

const hwInclude = { subject: { select: { title: true } }, class: { select: { name: true } }, teacher: teacherName } satisfies Prisma.HomeworkInclude;
type Hw = Prisma.HomeworkGetPayload<{ include: typeof hwInclude }>;
type Sub = { note: string | null; fileName: string | null; submittedAt: Date } | null;

const base = (h: Hw) => ({
  id: h.id,
  title: h.title,
  description: h.description,
  dueDate: h.dueDate,
  deadline: deadlineOf(h.dueDate),
  isActive: h.isActive,
  requiresSubmission: h.requiresSubmission,
  subjectId: h.subjectId,
  subject: h.subject.title,
  className: h.class.name,
  teacher: fullName(h.teacher),
  hasAttachment: !!h.attachmentFile,
  attachmentName: h.attachmentName,
});

/** What a student (or his parent) sees about one homework. */
export function presentForStudent(h: Hw, sub: Sub) {
  return {
    ...base(h),
    status: h.requiresSubmission ? statusOf(h.dueDate, sub?.submittedAt) : ("NOT_REQUIRED" as const),
    pastDeadline: isPastDeadline(h.dueDate),
    submission: sub ? { note: sub.note, fileName: sub.fileName, submittedAt: sub.submittedAt } : null,
  };
}

// ---------------------------------------------------------------- teacher

async function owned(teacherId: number, id: number) {
  const h = await prisma.homework.findFirst({ where: { id, teacherId }, include: hwInclude });
  if (!h) throw ApiError.notFound("تکلیف پیدا نشد");
  return h;
}

export async function listForTeacher(teacherId: number) {
  const rows = await prisma.homework.findMany({ where: { teacherId }, include: hwInclude, orderBy: { dueDate: "desc" }, take: 100 });
  if (!rows.length) return [];
  const ids = rows.map((h) => h.id);
  const [subs, students] = await Promise.all([
    prisma.homeworkSubmission.findMany({ where: { homeworkId: { in: ids } }, select: { homeworkId: true, submittedAt: true } }),
    prisma.student.findMany({ where: { classId: { in: [...new Set(rows.map((h) => h.classId))] }, isActive: true }, select: { classId: true } }),
  ]);
  return rows.map((h) => {
    const mine = subs.filter((s) => s.homeworkId === h.id);
    return {
      ...base(h),
      classId: h.classId,
      subjectId: h.subjectId,
      studentCount: students.filter((s) => s.classId === h.classId).length,
      submittedCount: mine.filter((s) => statusOf(h.dueDate, s.submittedAt) === "SUBMITTED").length,
      lateCount: mine.filter((s) => statusOf(h.dueDate, s.submittedAt) === "LATE").length,
    };
  });
}

export async function create(teacherId: number, input: z.infer<typeof createHomeworkSchema>) {
  await assertTeachesSubject(teacherId, input.classId, input.subjectId);
  const row = await prisma.homework.create({
    data: { classId: input.classId, subjectId: input.subjectId, teacherId, title: input.title, description: input.description ?? null, dueDate: toDate(input.dueDate), requiresSubmission: input.requiresSubmission ?? true },
  });
  return { id: row.id };
}

export async function update(teacherId: number, id: number, input: z.infer<typeof updateHomeworkSchema>) {
  await owned(teacherId, id);
  const h = await prisma.homework.update({
    where: { id },
    data: {
      ...(input.title === undefined ? {} : { title: input.title }),
      ...(input.description === undefined ? {} : { description: input.description || null }),
      ...(input.dueDate === undefined ? {} : { dueDate: toDate(input.dueDate) }),
      ...(input.isActive === undefined ? {} : { isActive: input.isActive }),
      ...(input.requiresSubmission === undefined ? {} : { requiresSubmission: input.requiresSubmission }),
    },
    include: hwInclude,
  });
  return base(h);
}

export async function remove(teacherId: number, id: number) {
  await owned(teacherId, id);
  const subs = await prisma.homeworkSubmission.findMany({ where: { homeworkId: id }, select: { storedFile: true } });
  const hw = await prisma.homework.findUnique({ where: { id }, select: { attachmentFile: true } });
  await prisma.homework.delete({ where: { id } }); // the answers go with it (cascade)
  removeStored(hw?.attachmentFile);
  subs.forEach((s) => removeStored(s.storedFile));
}

export async function setAttachment(teacherId: number, id: number, file: StoredFile) {
  const h = await owned(teacherId, id).catch((e) => { removeStored(file.storedFile); throw e; });
  const old = h.attachmentFile;
  const row = await prisma.homework.update({ where: { id }, data: { attachmentFile: file.storedFile, attachmentName: file.fileName, attachmentMime: file.mime }, include: hwInclude });
  removeStored(old);
  return base(row);
}

export async function clearAttachment(teacherId: number, id: number) {
  const h = await owned(teacherId, id);
  await prisma.homework.update({ where: { id }, data: { attachmentFile: null, attachmentName: null, attachmentMime: null } });
  removeStored(h.attachmentFile);
}

export async function attachmentOfOwned(teacherId: number, id: number) {
  const h = await owned(teacherId, id);
  return { stored: h.attachmentFile, name: h.attachmentName, mime: h.attachmentMime };
}

/** Every active student of the class with his status, so the teacher also sees who has NOT handed in. */
export async function submissionsOf(teacherId: number, id: number) {
  const h = await owned(teacherId, id);
  const [students, subs] = await Promise.all([
    prisma.student.findMany({ where: { classId: h.classId, isActive: true }, select: { id: true, studentCode: true, firstName: true, lastName: true }, orderBy: [{ lastName: "asc" }, { firstName: "asc" }] }),
    prisma.homeworkSubmission.findMany({ where: { homeworkId: id }, select: { studentId: true, note: true, fileName: true, submittedAt: true } }),
  ]);
  return {
    homework: base(h),
    students: students.map((s) => {
      const sub = subs.find((x) => x.studentId === s.id) ?? null;
      return { studentId: s.id, studentCode: s.studentCode, firstName: s.firstName, lastName: s.lastName, status: h.requiresSubmission ? statusOf(h.dueDate, sub?.submittedAt) : ("NOT_REQUIRED" as const), submittedAt: sub?.submittedAt ?? null, note: sub?.note ?? null, hasFile: !!sub?.fileName, fileName: sub?.fileName ?? null };
    }),
  };
}

export async function submissionFileOfOwned(teacherId: number, id: number, studentId: number) {
  await owned(teacherId, id);
  const sub = await prisma.homeworkSubmission.findUnique({ where: { homeworkId_studentId: { homeworkId: id, studentId } }, select: { storedFile: true, fileName: true, fileMime: true } });
  if (!sub) throw ApiError.notFound("پاسخی ثبت نشده است");
  return { stored: sub.storedFile, name: sub.fileName, mime: sub.fileMime };
}

// ---------------------------------------------------------------- student / parent

/** The homework, only when it is active AND belongs to the class of this student (else 404: it does not exist for him). */
async function visible(studentId: number, id: number) {
  const st = await prisma.student.findUnique({ where: { id: studentId }, select: { classId: true } });
  if (!st || st.classId === null) throw ApiError.notFound("تکلیف پیدا نشد");
  const h = await prisma.homework.findFirst({ where: { id, classId: st.classId, isActive: true }, include: hwInclude });
  if (!h) throw ApiError.notFound("تکلیف پیدا نشد");
  return h;
}

const subSelect = { id: true, note: true, fileName: true, storedFile: true, fileMime: true, submittedAt: true } satisfies Prisma.HomeworkSubmissionSelect;

export async function detailForStudent(studentId: number, id: number) {
  const h = await visible(studentId, id);
  const sub = await prisma.homeworkSubmission.findUnique({ where: { homeworkId_studentId: { homeworkId: id, studentId } }, select: subSelect });
  return presentForStudent(h, sub);
}

export async function attachmentForStudent(studentId: number, id: number) {
  const h = await visible(studentId, id);
  return { stored: h.attachmentFile, name: h.attachmentName, mime: h.attachmentMime };
}

export async function ownSubmissionFile(studentId: number, id: number) {
  await visible(studentId, id);
  const sub = await prisma.homeworkSubmission.findUnique({ where: { homeworkId_studentId: { homeworkId: id, studentId } }, select: subSelect });
  if (!sub) throw ApiError.notFound("پاسخی ثبت نشده است");
  return { stored: sub.storedFile, name: sub.fileName, mime: sub.fileMime };
}

/**
 * Send (or change) the answer. Rules:
 *   - at least a file or a short note;
 *   - a FIRST answer after the deadline is accepted and shown as late;
 *   - an answer that already exists can be changed only before the deadline (then the new one replaces it, the old file is deleted).
 */
export async function submit(studentId: number, id: number, fields: { note?: string }, file: StoredFile | undefined) {
  const cleanup = () => file && removeStored(file.storedFile);
  try {
    const h = await visible(studentId, id);
    if (!h.requiresSubmission) throw ApiError.conflict("این تکلیف نیاز به ارسال پاسخ ندارد");
    const key = { homeworkId_studentId: { homeworkId: id, studentId } };
    let existing = await prisma.homeworkSubmission.findUnique({ where: key, select: subSelect });
    if (existing && isPastDeadline(h.dueDate)) throw ApiError.conflict("مهلت تحویل تمام شده است و پاسخ ثبت‌شده قابل تغییر نیست");
    const note = fields.note === undefined ? undefined : fields.note || null;
    if (!file && (note === undefined || (note === null && !existing))) throw ApiError.badRequest("یک فایل یا توضیح برای پاسخ وارد کنید");
    if (!file && !existing && !note) throw ApiError.badRequest("یک فایل یا توضیح برای پاسخ وارد کنید");

    const now = new Date();
    const fileData = file ? { fileName: file.fileName, storedFile: file.storedFile, fileMime: file.mime, fileSize: file.size } : {};
    let oldFile: string | null = null;
    const doUpdate = async (prev: NonNullable<typeof existing>) => {
      oldFile = file ? prev.storedFile : null;
      return prisma.homeworkSubmission.update({ where: key, data: { ...(note === undefined ? {} : { note }), ...fileData, submittedAt: now }, select: subSelect });
    };
    let saved;
    if (existing) saved = await doUpdate(existing);
    else {
      try {
        saved = await prisma.homeworkSubmission.create({ data: { homeworkId: id, studentId, note: note ?? null, ...fileData, submittedAt: now }, select: subSelect });
      } catch (e) {
        // two requests at the same moment: the other one won, so this one is a change of it
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
          existing = await prisma.homeworkSubmission.findUnique({ where: key, select: subSelect });
          if (!existing) throw e;
          saved = await doUpdate(existing);
        } else throw e;
      }
    }
    removeStored(oldFile);
    return presentForStudent(h, saved);
  } catch (e) {
    cleanup();
    throw e;
  }
}

/**
 * Delete the student's OWN answer (the row and the file). Same rule as changing it: not after the deadline.
 * The homework itself is never touched.
 */
export async function removeSubmission(studentId: number, id: number) {
  const h = await visible(studentId, id);
  if (!h.requiresSubmission) throw ApiError.conflict("این تکلیف نیاز به ارسال پاسخ ندارد");
  const key = { homeworkId_studentId: { homeworkId: id, studentId } };
  const sub = await prisma.homeworkSubmission.findUnique({ where: key, select: subSelect });
  if (!sub) throw ApiError.notFound("پاسخی ثبت نشده است");
  if (isPastDeadline(h.dueDate)) throw ApiError.conflict("مهلت تحویل تمام شده است و پاسخ ثبت‌شده قابل حذف نیست");
  await prisma.homeworkSubmission.delete({ where: key });
  removeStored(sub.storedFile);
}

/** "Unanswered" counter per subject: active homework that NEEDS an answer and this student has not answered. */
export async function pendingBySubject(studentId: number, classId: number | null) {
  if (classId === null) return [];
  const rows = await prisma.homework.findMany({ where: { classId, isActive: true, requiresSubmission: true }, include: { subject: { select: { title: true } } } });
  if (!rows.length) return [];
  const done = await prisma.homeworkSubmission.findMany({ where: { studentId, homeworkId: { in: rows.map((h) => h.id) } }, select: { homeworkId: true } });
  const answered = new Set(done.map((d) => d.homeworkId));
  const map = new Map<number, { subjectId: number; subject: string; pending: number }>();
  for (const h of rows) {
    if (answered.has(h.id)) continue;
    const cur = map.get(h.subjectId) ?? { subjectId: h.subjectId, subject: h.subject.title, pending: 0 };
    cur.pending += 1;
    map.set(h.subjectId, cur);
  }
  return [...map.values()].sort((a, b) => a.subject.localeCompare(b.subject, "fa"));
}

/**
 * The "subject cards" of the homework page: for each subject that has active homework in the class, how many there are
 * and how many of them THIS student still has to answer (same rule as pendingBySubject: needs an answer, active, not answered).
 */
export async function subjectsSummary(studentId: number, classId: number | null) {
  if (classId === null) return [];
  const rows = await prisma.homework.findMany({ where: { classId, isActive: true }, include: { subject: { select: { title: true } } } });
  if (!rows.length) return [];
  const done = await prisma.homeworkSubmission.findMany({ where: { studentId, homeworkId: { in: rows.map((h) => h.id) } }, select: { homeworkId: true } });
  const answered = new Set(done.map((d) => d.homeworkId));
  const map = new Map<number, { subjectId: number; subject: string; total: number; pending: number }>();
  for (const h of rows) {
    const cur = map.get(h.subjectId) ?? { subjectId: h.subjectId, subject: h.subject.title, total: 0, pending: 0 };
    cur.total += 1;
    if (h.requiresSubmission && !answered.has(h.id)) cur.pending += 1;
    map.set(h.subjectId, cur);
  }
  return [...map.values()].sort((a, b) => a.subject.localeCompare(b.subject, "fa"));
}

/** For the overview (student panel and parent panel): the active homework of the class, each with THIS student's state. */
export async function listForStudent(studentId: number, classId: number | null) {
  if (classId === null) return [];
  const rows = await prisma.homework.findMany({ where: { classId, isActive: true }, include: hwInclude, orderBy: { dueDate: "desc" }, take: 100 });
  if (!rows.length) return [];
  const subs = await prisma.homeworkSubmission.findMany({ where: { studentId, homeworkId: { in: rows.map((h) => h.id) } }, select: { homeworkId: true, note: true, fileName: true, submittedAt: true } });
  return rows.map((h) => presentForStudent(h, subs.find((s) => s.homeworkId === h.id) ?? null));
}
