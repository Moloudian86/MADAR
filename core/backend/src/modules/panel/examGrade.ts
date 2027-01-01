import { Prisma } from "@prisma/client";
import { MAX_SCORE, termOf } from "./exams.rules";
import { getGradingConfig, resolveEffectiveMode } from "./grading";

/**
 * The link between an online multiple-choice exam and the EXISTING grade table (Grade): ONE row per (exam, student).
 * Called inside the transaction that saves the answer sheet: the sheet and the grade exist together or not at all.
 * Saving again changes the same row (Grade.examId + studentId is unique); it never adds a second one.
 * The hand-entered grades (آزمونک, میان‌ترم ...) have examId = NULL and are never touched by this.
 *
 * The grade belongs to the academic year of the exam's class. When grading is OFF or DESCRIPTIVE for that
 * class grade, NO Grade row is created (a numeric score does not belong there); the exam result itself
 * (ExamSubmission: percent, correct/wrong counts) is still saved by the caller.
 * Returns true when a grade row was written.
 */
export async function recordExamGrade(
  tx: Prisma.TransactionClient,
  exam: { id: number; classId: number; subjectId: number; examDate: Date },
  studentId: number,
  score: number,
  recordedById: number | null
): Promise<boolean> {
  if (!(score >= 0 && score <= MAX_SCORE)) throw new Error("score out of range");
  const cls = await tx.schoolClass.findUnique({ where: { id: exam.classId }, select: { gradeLevel: true, academicYear: true } });
  if (!cls) throw new Error("exam class not found");
  const mode = resolveEffectiveMode(await getGradingConfig(tx as never), cls.gradeLevel);
  if (mode !== "NUMERIC") return false;
  const existing = await tx.grade.findFirst({ where: { examId: exam.id, studentId }, select: { id: true } });
  if (existing) await tx.grade.update({ where: { id: existing.id }, data: { score, level: null, academicYear: cls.academicYear, recordedById } });
  else
    await tx.grade.create({
      data: {
        studentId, subjectId: exam.subjectId, term: termOf(exam.examDate), examType: "QUIZ",
        academicYear: cls.academicYear, score, level: null, recordedById, examId: exam.id,
      },
    });
  return true;
}
