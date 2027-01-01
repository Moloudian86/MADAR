import { Prisma } from "@prisma/client";
import { MAX_SCORE, termOf } from "./exams.rules";

/**
 * The link between an online multiple-choice exam and the EXISTING grade table (Grade): ONE row per (exam, student).
 * Called inside the transaction that saves the answer sheet: the sheet and the grade exist together or not at all.
 * Saving again changes the same row (Grade.examId + studentId is unique); it never adds a second one.
 * The hand-entered grades (آزمونک, میان‌ترم ...) have examId = NULL and are never touched by this.
 */
export async function recordExamGrade(
  tx: Prisma.TransactionClient,
  exam: { id: number; subjectId: number; examDate: Date },
  studentId: number,
  score: number,
  recordedById: number | null
) {
  if (!(score >= 0 && score <= MAX_SCORE)) throw new Error("score out of range");
  const existing = await tx.grade.findFirst({ where: { examId: exam.id, studentId }, select: { id: true } });
  if (existing) await tx.grade.update({ where: { id: existing.id }, data: { score, recordedById } });
  else await tx.grade.create({ data: { studentId, subjectId: exam.subjectId, term: termOf(exam.examDate), examType: "QUIZ", score, recordedById, examId: exam.id } });
}
