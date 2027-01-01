import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";
import { present, rowSelect } from "./exams.service";
import { removeStored, StoredFile } from "./homework.files";
import { recordExamGrade } from "./examGrade";
import { MAX_SCORE, phaseOf, scoreOfPercent } from "./exams.rules";

/**
 * Taking exams (student) and reading the result (student, parent: read only).
 *   - a student sees only the exams of HIS class (another class -> 404);
 *   - questions are sent only while the exam is OPEN (and never with the correct option); after sending, the result shows the correct ones;
 *   - MULTIPLE_CHOICE: the answer sheet is sent ONCE and is final; the server marks it at once;
 *   - DESCRIPTIVE: the student uploads a PDF / picture (private file); he may replace it while the exam is still open;
 *   - the time window is decided by the SERVER clock (exams.rules.ts).
 */

const percentOf = (correct: number, total: number) => (total ? Math.round((correct / total) * 10000) / 100 : 0);

async function visible(studentId: number, examId: number) {
  const st = await prisma.student.findUnique({ where: { id: studentId }, select: { classId: true } });
  if (!st || st.classId === null) throw ApiError.notFound("آزمون پیدا نشد");
  const exam = await prisma.exam.findFirst({ where: { id: examId, classId: st.classId }, select: rowSelect });
  if (!exam) throw ApiError.notFound("آزمون پیدا نشد");
  return exam;
}

const subSelect = { id: true, submittedAt: true, totalCount: true, correctCount: true, wrongCount: true, blankCount: true, percent: true, fileName: true, storedFile: true, fileMime: true } satisfies Prisma.ExamSubmissionSelect;

export type ExamStatus = "NOT_TAKEN" | "PENDING_GRADING" | "GRADED" | "NOT_ONLINE";

/**
 * What the student sees: not taken / sent and waiting for the teacher / marked.
 * A multiple-choice sheet is marked by the server at once (GRADED); a descriptive one waits for the teacher (marking comes in a later step).
 * An old timetable-only exam has no online part.
 */
export const statusOf = (kind: string | null, sub: object | null): ExamStatus => (kind === null ? "NOT_ONLINE" : !sub ? "NOT_TAKEN" : kind === "MULTIPLE_CHOICE" ? "GRADED" : "PENDING_GRADING");

type SubLike = { submittedAt: Date; totalCount: number | null; correctCount: number | null; wrongCount: number | null; blankCount: number | null; percent: number | null; fileName: string | null };
export const presentSubmission = (s: SubLike | null) =>
  s ? { submittedAt: s.submittedAt, totalCount: s.totalCount, correctCount: s.correctCount, wrongCount: s.wrongCount, blankCount: s.blankCount, percent: s.percent, hasFile: !!s.fileName, fileName: s.fileName, score: s.percent === null ? null : scoreOfPercent(s.percent), maxScore: MAX_SCORE } : null;

/** The exams of the class with THIS student's state (overview of the student panel and of the parent panel). */
export async function listForStudent(studentId: number, classId: number | null) {
  if (classId === null) return [];
  const rows = await prisma.exam.findMany({ where: { classId }, select: rowSelect, orderBy: [{ examDate: "asc" }, { startTime: "asc" }, { id: "asc" }] });
  if (!rows.length) return [];
  const subs = await prisma.examSubmission.findMany({ where: { studentId, examId: { in: rows.map((e) => e.id) } }, select: { examId: true, ...subSelect } });
  return rows.map((e) => {
    const sub = subs.find((s) => s.examId === e.id) ?? null;
    return { ...present(e), status: statusOf(e.kind, sub), submission: presentSubmission(sub) };
  });
}

/** The "subject cards" of the exams page: for each subject, how many exams and in which state (counts of THIS student). */
export async function subjectsSummary(studentId: number, classId: number | null) {
  const list = await listForStudent(studentId, classId);
  const map = new Map<number, { subjectId: number; subject: string; total: number; notTaken: number; pendingGrading: number; graded: number }>();
  for (const e of list) {
    const cur = map.get(e.subjectId) ?? { subjectId: e.subjectId, subject: e.subject, total: 0, notTaken: 0, pendingGrading: 0, graded: 0 };
    cur.total += 1;
    if (e.status === "NOT_TAKEN" && e.phase !== "CLOSED") cur.notTaken += 1; // an exam he can still take
    if (e.status === "PENDING_GRADING") cur.pendingGrading += 1;
    if (e.status === "GRADED") cur.graded += 1;
    map.set(e.subjectId, cur);
  }
  return [...map.values()].sort((a, b) => a.subject.localeCompare(b.subject, "fa"));
}

/** The marked answer sheet: every question with the chosen option, and (only here, after sending) the correct one. */
export async function resultOf(examId: number, studentId: number) {
  const sub = await prisma.examSubmission.findUnique({ where: { examId_studentId: { examId, studentId } }, select: { ...subSelect, answers: { select: { questionId: true, optionId: true } } } });
  if (!sub) throw ApiError.notFound("این دانش‌آموز آزمون را ارسال نکرده است");
  const questions = await prisma.examQuestion.findMany({ where: { examId }, include: { options: { orderBy: { position: "asc" } } }, orderBy: [{ position: "asc" }, { id: "asc" }] });
  return {
    submission: presentSubmission(sub),
    questions: questions.map((q) => {
      const chosen = sub.answers.find((a) => a.questionId === q.id)?.optionId ?? null;
      const correct = q.options.find((o) => o.isCorrect) ?? null;
      return {
        id: q.id, position: q.position, text: q.text,
        options: q.options.map((o) => ({ id: o.id, text: o.text })),
        selectedOptionId: chosen,
        correctOptionId: correct?.id ?? null,
        isCorrect: chosen === null ? null : chosen === correct?.id, // null = left blank
      };
    }),
  };
}

/**
 * One exam for its student (viewer "student") or for the parent (viewer "parent").
 * Questions: before sending only the student gets them, only while OPEN and WITHOUT the correct option.
 * After sending: the full result (the parent sees it too).
 */
export async function detailFor(viewer: "student" | "parent", studentId: number, examId: number) {
  const exam = await visible(studentId, examId);
  const sub = await prisma.examSubmission.findUnique({ where: { examId_studentId: { examId, studentId } }, select: subSelect });
  const base = { exam: present(exam), submission: presentSubmission(sub) };
  // DESCRIPTIVE: the questions are only text (no options); they are shown to the student while the exam is open, and to anyone who sent it
  const descriptive = async () => (await prisma.examQuestion.findMany({ where: { examId }, orderBy: [{ position: "asc" }, { id: "asc" }] })).map((q) => ({ id: q.id, position: q.position, text: q.text, options: [] as { id: number; text: string }[] }));
  if (sub) return { ...base, status: statusOf(exam.kind, sub), result: exam.kind === "MULTIPLE_CHOICE" ? (await resultOf(examId, studentId)).questions : null, questions: exam.kind === "DESCRIPTIVE" ? await descriptive() : null };
  if (viewer === "student" && exam.kind === "DESCRIPTIVE" && phaseOf(exam.examDate, exam.startTime, exam.endTime) === "OPEN") return { ...base, status: statusOf(exam.kind, null), result: null, questions: await descriptive() };
  if (viewer === "student" && exam.kind === "MULTIPLE_CHOICE" && phaseOf(exam.examDate, exam.startTime, exam.endTime) === "OPEN") {
    const qs = await prisma.examQuestion.findMany({ where: { examId }, include: { options: { orderBy: { position: "asc" } } }, orderBy: [{ position: "asc" }, { id: "asc" }] });
    return { ...base, status: statusOf(exam.kind, null), result: null, questions: qs.map((q) => ({ id: q.id, position: q.position, text: q.text, options: q.options.map((o) => ({ id: o.id, text: o.text })) })) }; // NO isCorrect
  }
  return { ...base, status: statusOf(exam.kind, null), result: null, questions: null };
}

function assertOpen(exam: { examDate: Date; startTime: string; endTime: string }) {
  const phase = phaseOf(exam.examDate, exam.startTime, exam.endTime);
  if (phase === "UPCOMING") throw ApiError.conflict("زمان آزمون هنوز شروع نشده است");
  if (phase === "CLOSED") throw ApiError.conflict("زمان آزمون تمام شده است");
}

/** Send the answers of a MULTIPLE_CHOICE exam (final, one time). `answers`: only the questions he answered; the others are blank. */
export async function submitChoices(studentId: number, examId: number, answers: { questionId: number; optionId: number | null }[]) {
  const exam = await visible(studentId, examId);
  if (exam.kind !== "MULTIPLE_CHOICE") throw ApiError.conflict("این آزمون تستی نیست");
  assertOpen(exam);
  if (await prisma.examSubmission.findUnique({ where: { examId_studentId: { examId, studentId } }, select: { id: true } })) throw ApiError.conflict("شما قبلاً این آزمون را ارسال کرده‌اید و پاسخ‌ها قابل تغییر نیست");

  const questions = await prisma.examQuestion.findMany({ where: { examId }, include: { options: true } });
  if (!questions.length) throw ApiError.conflict("این آزمون هنوز سؤالی ندارد");
  const seen = new Set<number>();
  for (const a of answers) {
    const q = questions.find((x) => x.id === a.questionId);
    if (!q) throw ApiError.badRequest("یکی از سؤال‌ها مربوط به این آزمون نیست");
    if (seen.has(a.questionId)) throw ApiError.badRequest("برای یک سؤال فقط یک گزینه می‌توان فرستاد");
    seen.add(a.questionId);
    if (a.optionId !== null && !q.options.some((o) => o.id === a.optionId)) throw ApiError.badRequest("گزینهٔ انتخاب‌شده مربوط به این سؤال نیست");
  }

  let correct = 0;
  let wrong = 0;
  let blank = 0;
  const rows = questions.map((q) => {
    const chosen = answers.find((a) => a.questionId === q.id)?.optionId ?? null;
    if (chosen === null) blank++;
    else if (q.options.find((o) => o.id === chosen)?.isCorrect) correct++;
    else wrong++;
    return { questionId: q.id, optionId: chosen };
  });
  const percent = percentOf(correct, questions.length);
  try {
    await prisma.$transaction(async (tx) => {
      const sub = await tx.examSubmission.create({
        data: { examId, studentId, totalCount: questions.length, correctCount: correct, wrongCount: wrong, blankCount: blank, percent },
        select: { id: true },
      });
      await tx.examAnswer.createMany({ data: rows.map((r) => ({ ...r, submissionId: sub.id })) });
      await recordExamGrade(tx, exam, studentId, scoreOfPercent(percent), exam.teacherId); // same transaction: the sheet and the grade exist together
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw ApiError.conflict("شما قبلاً این آزمون را ارسال کرده‌اید و پاسخ‌ها قابل تغییر نیست");
    throw e;
  }
  return detailFor("student", studentId, examId);
}

/** DESCRIPTIVE exam: upload (or, while the exam is still open, replace) the answer file. */
export async function submitFile(studentId: number, examId: number, file: StoredFile | undefined) {
  const cleanup = () => file && removeStored(file.storedFile);
  try {
    if (!file) throw ApiError.badRequest("فایل پاسخ (PDF یا تصویر) را انتخاب کنید");
    const exam = await visible(studentId, examId);
    if (exam.kind !== "DESCRIPTIVE") throw ApiError.conflict("این آزمون تشریحی نیست");
    assertOpen(exam);
    const key = { examId_studentId: { examId, studentId } };
    const old = await prisma.examSubmission.findUnique({ where: key, select: { storedFile: true } });
    const data = { fileName: file.fileName, storedFile: file.storedFile, fileMime: file.mime, fileSize: file.size, submittedAt: new Date() };
    try {
      if (old) await prisma.examSubmission.update({ where: key, data });
      else await prisma.examSubmission.create({ data: { examId, studentId, ...data } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw ApiError.conflict("پاسخ شما هم‌زمان ثبت شد؛ دوباره تلاش کنید");
      throw e;
    }
    removeStored(old?.storedFile);
  } catch (e) {
    cleanup();
    throw e;
  }
  return detailFor("student", studentId, examId);
}

/** The student's (or his parent's) own answer file. */
export async function ownFile(studentId: number, examId: number) {
  await visible(studentId, examId);
  const sub = await prisma.examSubmission.findUnique({ where: { examId_studentId: { examId, studentId } }, select: { storedFile: true, fileName: true, fileMime: true } });
  if (!sub || !sub.storedFile) throw ApiError.notFound("فایلی ثبت نشده است");
  return { stored: sub.storedFile, name: sub.fileName, mime: sub.fileMime };
}
