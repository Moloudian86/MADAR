import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";
import { removeStored } from "./homework.files";
import { present, rowSelect, toDate, validate } from "./exams.service";
import { createQuestionSchema, teacherCreateExamSchema, teacherUpdateExamSchema, updateQuestionSchema } from "./examManage.schema";
import { assertTeachesSubject } from "./teacher.service";
import { resultOf } from "./examTake.service";

/**
 * Exams made by TEACHERS: the exam itself, its questions (MULTIPLE_CHOICE) and the students' answer sheets.
 * A teacher manages an exam only when he teaches that subject in that class (a lesson of the timetable with his name).
 * Not his -> 404 (like homework), creating one for a lesson he does not teach -> 403.
 */

type Tx = Prisma.TransactionClient;

async function taughtPairs(teacherId: number) {
  const lessons = await prisma.classSubject.findMany({ where: { teacherId }, select: { classId: true, subjectId: true } });
  return new Set(lessons.map((l) => `${l.classId}:${l.subjectId}`));
}

async function owned(teacherId: number, id: number) {
  const exam = await prisma.exam.findUnique({ where: { id }, select: rowSelect });
  const ok = exam && (await prisma.classSubject.findFirst({ where: { classId: exam.classId, subjectId: exam.subjectId, teacherId }, select: { id: true } }));
  if (!exam || !ok) throw ApiError.notFound("آزمون پیدا نشد");
  return exam;
}

/**
 * The exams a teacher sees: all exams of his homeroom classes (read only) plus the exams of the subjects he teaches (canManage).
 * Each row also has the numbers for the management page.
 */
export async function listForTeacher(teacherId: number) {
  const [homeroom, taught] = await Promise.all([prisma.schoolClass.findMany({ where: { homeroomTeacherId: teacherId }, select: { id: true } }), taughtPairs(teacherId)]);
  const homeroomIds = new Set(homeroom.map((c) => c.id));
  const classIds = [...new Set([...homeroomIds, ...[...taught].map((k) => Number(k.split(":")[0]))])];
  if (!classIds.length) return [];
  const rows = (await prisma.exam.findMany({ where: { classId: { in: classIds } }, select: rowSelect, orderBy: [{ examDate: "asc" }, { startTime: "asc" }, { id: "asc" }] })).filter((e) => homeroomIds.has(e.classId) || taught.has(`${e.classId}:${e.subjectId}`));
  if (!rows.length) return [];
  const ids = rows.map((e) => e.id);
  const [questions, subs, students] = await Promise.all([
    prisma.examQuestion.findMany({ where: { examId: { in: ids } }, select: { examId: true } }),
    prisma.examSubmission.findMany({ where: { examId: { in: ids } }, select: { examId: true } }),
    prisma.student.findMany({ where: { classId: { in: [...new Set(rows.map((e) => e.classId))] }, isActive: true }, select: { classId: true } }),
  ]);
  return rows.map((e) => ({
    ...present(e),
    canManage: taught.has(`${e.classId}:${e.subjectId}`),
    questionCount: questions.filter((q) => q.examId === e.id).length,
    submittedCount: subs.filter((s) => s.examId === e.id).length,
    studentCount: students.filter((s) => s.classId === e.classId).length,
  }));
}

export async function create(teacherId: number, input: z.infer<typeof teacherCreateExamSchema>) {
  await assertTeachesSubject(teacherId, input.classId, input.subjectId);
  const { classId, title, kind, description, ...slot } = input;
  return prisma.$transaction(async (tx) => {
    await validate(tx, classId, slot);
    const row = await tx.exam.create({
      data: { classId, subjectId: slot.subjectId, teacherId, title, kind, examDate: toDate(slot.examDate), startTime: slot.startTime, endTime: slot.endTime, description: description || null },
      select: rowSelect,
    });
    return present(row);
  });
}

export async function update(teacherId: number, id: number, patch: z.infer<typeof teacherUpdateExamSchema>) {
  const cur = await owned(teacherId, id);
  if (patch.kind !== undefined && patch.kind !== cur.kind) {
    const [q, s] = await Promise.all([prisma.examQuestion.count({ where: { examId: id } }), prisma.examSubmission.count({ where: { examId: id } })]);
    if (q > 0 || s > 0) throw ApiError.conflict("نوع آزمون وقتی سؤال یا پاسخی دارد قابل تغییر نیست");
  }
  return prisma.$transaction(async (tx) => {
    const slot = { subjectId: cur.subjectId, examDate: patch.examDate ?? cur.examDate.toISOString().slice(0, 10), startTime: patch.startTime ?? cur.startTime, endTime: patch.endTime ?? cur.endTime };
    await validate(tx, cur.classId, slot, id, false);
    const row = await tx.exam.update({
      where: { id },
      data: {
        examDate: toDate(slot.examDate), startTime: slot.startTime, endTime: slot.endTime,
        ...(patch.title === undefined ? {} : { title: patch.title }),
        ...(patch.kind === undefined ? {} : { kind: patch.kind }),
        ...(patch.description === undefined ? {} : { description: patch.description || null }),
      },
      select: rowSelect,
    });
    return present(row);
  });
}

export async function remove(teacherId: number, id: number) {
  await owned(teacherId, id);
  const files = await prisma.examSubmission.findMany({ where: { examId: id }, select: { storedFile: true } });
  await prisma.exam.delete({ where: { id } }); // questions, options, answer sheets go with it (cascade)
  files.forEach((f) => removeStored(f.storedFile));
}

// ---------------------------------------------------------------- questions

const questionInclude = { options: { orderBy: { position: "asc" as const } } };

const presentQuestion = (q: { id: number; text: string; position: number; options: { id: number; text: string; position: number; isCorrect: boolean }[] }) => ({
  id: q.id,
  position: q.position,
  text: q.text,
  options: q.options.map((o) => ({ id: o.id, text: o.text, isCorrect: o.isCorrect })), // the TEACHER sees which one is correct
});

/** An exam with all its questions, for its teacher (correct options included). */
export async function detail(teacherId: number, id: number) {
  const exam = await owned(teacherId, id);
  const questions = await prisma.examQuestion.findMany({ where: { examId: id }, include: questionInclude, orderBy: [{ position: "asc" }, { id: "asc" }] });
  return { exam: present(exam), questions: questions.map(presentQuestion) };
}

async function editableQuestions(teacherId: number, id: number) {
  const exam = await owned(teacherId, id);
  if (exam.kind === null) throw ApiError.conflict("برای این امتحان نوع آزمون (تستی یا تشریحی) مشخص نشده است");
  if ((await prisma.examSubmission.count({ where: { examId: id } })) > 0) throw ApiError.conflict("بعضی دانش‌آموزان آزمون را ارسال کرده‌اند و سؤال‌ها دیگر قابل تغییر نیستند");
  return exam;
}

const optionRows = (options: string[], correctIndex: number) => options.map((text, i) => ({ text, position: i + 1, isCorrect: i === correctIndex }));

export async function addQuestion(teacherId: number, id: number, input: z.infer<typeof createQuestionSchema>) {
  const exam = await editableQuestions(teacherId, id);
  // MULTIPLE_CHOICE needs options and the correct one; DESCRIPTIVE is the text only (no options at all)
  if (exam.kind === "DESCRIPTIVE") {
    if (input.options !== undefined || input.correctIndex !== undefined) throw ApiError.badRequest("سؤال تشریحی گزینه ندارد؛ فقط متن سؤال را وارد کنید");
  } else if (input.options === undefined || input.correctIndex === undefined) {
    throw ApiError.badRequest("سؤال تستی گزینه‌ها و گزینهٔ صحیح لازم دارد");
  }
  return prisma.$transaction(async (tx) => {
    const last = await tx.examQuestion.findFirst({ where: { examId: id }, orderBy: { position: "desc" }, select: { position: true } });
    const q = await tx.examQuestion.create({ data: { examId: id, text: input.text, position: (last?.position ?? 0) + 1 }, select: { id: true } });
    if (input.options !== undefined && input.correctIndex !== undefined) await tx.examOption.createMany({ data: optionRows(input.options, input.correctIndex).map((o) => ({ ...o, questionId: q.id })) });
    return presentQuestion((await tx.examQuestion.findUnique({ where: { id: q.id }, include: questionInclude }))!);
  });
}

async function ownQuestion(tx: Tx, examId: number, qid: number) {
  const q = await tx.examQuestion.findFirst({ where: { id: qid, examId }, include: questionInclude });
  if (!q) throw ApiError.notFound("سؤال پیدا نشد");
  return q;
}

export async function updateQuestion(teacherId: number, id: number, qid: number, input: z.infer<typeof updateQuestionSchema>) {
  const exam = await editableQuestions(teacherId, id);
  if (exam.kind === "DESCRIPTIVE" && (input.options !== undefined || input.correctIndex !== undefined)) throw ApiError.badRequest("سؤال تشریحی گزینه ندارد؛ فقط متن سؤال قابل ویرایش است");
  return prisma.$transaction(async (tx) => {
    const q = await ownQuestion(tx, id, qid);
    if (input.text !== undefined) await tx.examQuestion.update({ where: { id: qid }, data: { text: input.text } });
    if (input.options !== undefined) {
      await tx.examOption.deleteMany({ where: { questionId: qid } });
      await tx.examOption.createMany({ data: optionRows(input.options, input.correctIndex!).map((o) => ({ ...o, questionId: qid })) });
    } else if (input.correctIndex !== undefined) {
      if (input.correctIndex >= q.options.length) throw ApiError.badRequest("گزینهٔ صحیح باید یکی از گزینه‌ها باشد");
      for (const [i, o] of q.options.entries()) await tx.examOption.update({ where: { id: o.id }, data: { isCorrect: i === input.correctIndex } });
    }
    return presentQuestion((await tx.examQuestion.findUnique({ where: { id: qid }, include: questionInclude }))!);
  });
}

export async function removeQuestion(teacherId: number, id: number, qid: number) {
  await editableQuestions(teacherId, id);
  await prisma.$transaction(async (tx) => {
    await ownQuestion(tx, id, qid);
    await tx.examQuestion.delete({ where: { id: qid } });
    const rest = await tx.examQuestion.findMany({ where: { examId: id }, orderBy: [{ position: "asc" }, { id: "asc" }], select: { id: true } });
    for (const [i, r] of rest.entries()) await tx.examQuestion.update({ where: { id: r.id }, data: { position: i + 1 } });
  });
}

/** `ids` must be exactly the questions of this exam, in the new order. */
export async function reorderQuestions(teacherId: number, id: number, ids: number[]) {
  await editableQuestions(teacherId, id);
  await prisma.$transaction(async (tx) => {
    const cur = await tx.examQuestion.findMany({ where: { examId: id }, select: { id: true } });
    if (ids.length !== cur.length || new Set(ids).size !== ids.length || !ids.every((x) => cur.some((c) => c.id === x))) throw ApiError.badRequest("فهرست سؤال‌ها با سؤال‌های این آزمون یکی نیست");
    for (const [i, qid] of ids.entries()) await tx.examQuestion.update({ where: { id: qid }, data: { position: i + 1 } });
  });
  return detail(teacherId, id);
}

// ---------------------------------------------------------------- the students' answer sheets

/** Every active student of the class with his state (so the teacher also sees who has NOT sent anything). */
export async function submissionsOf(teacherId: number, id: number) {
  const exam = await owned(teacherId, id);
  const [students, subs] = await Promise.all([
    prisma.student.findMany({ where: { classId: exam.classId, isActive: true }, select: { id: true, studentCode: true, firstName: true, lastName: true }, orderBy: [{ lastName: "asc" }, { firstName: "asc" }] }),
    prisma.examSubmission.findMany({ where: { examId: id }, select: { studentId: true, submittedAt: true, totalCount: true, correctCount: true, wrongCount: true, blankCount: true, percent: true, fileName: true } }),
  ]);
  return {
    exam: present(exam),
    students: students.map((s) => {
      const sub = subs.find((x) => x.studentId === s.id) ?? null;
      return {
        studentId: s.id, studentCode: s.studentCode, firstName: s.firstName, lastName: s.lastName,
        submitted: !!sub, submittedAt: sub?.submittedAt ?? null,
        correctCount: sub?.correctCount ?? null, wrongCount: sub?.wrongCount ?? null, blankCount: sub?.blankCount ?? null, percent: sub?.percent ?? null,
        hasFile: !!sub?.fileName, fileName: sub?.fileName ?? null,
      };
    }),
  };
}

/** The detailed result (question by question) of one student of the class, for the teacher. */
export async function studentResult(teacherId: number, id: number, studentId: number) {
  const exam = await owned(teacherId, id);
  const st = await prisma.student.findFirst({ where: { id: studentId, classId: exam.classId }, select: { id: true } });
  if (!st) throw ApiError.notFound("دانش‌آموز در این کلاس پیدا نشد");
  return resultOf(exam.id, studentId);
}

export async function fileOfOwned(teacherId: number, id: number, studentId: number) {
  await owned(teacherId, id);
  const sub = await prisma.examSubmission.findUnique({ where: { examId_studentId: { examId: id, studentId } }, select: { storedFile: true, fileName: true, fileMime: true } });
  if (!sub || !sub.storedFile) throw ApiError.notFound("فایلی ثبت نشده است");
  return { stored: sub.storedFile, name: sub.fileName, mime: sub.fileMime };
}
