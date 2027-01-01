import { AttendanceStatus, DescriptiveLevel, ExamType } from "@prisma/client";
import { z } from "zod";

/** "2026-10-21" -> Date at midnight UTC (our DATE columns are stored without time). */
export const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ باید به شکل 2026-10-21 باشد")
  .refine((v) => !Number.isNaN(new Date(`${v}T00:00:00.000Z`).getTime()), "تاریخ نامعتبر است");
export const toDate = (v: string) => new Date(`${v}T00:00:00.000Z`);

const id = z.coerce.number().int().positive();

export const classIdParam = z.object({ classId: id });
export const attendanceQuery = z.object({ date: dateString });

export const saveAttendanceSchema = z.object({
  date: dateString,
  records: z
    .array(
      z.object({
        studentId: id,
        status: z.nativeEnum(AttendanceStatus),
        note: z.string().trim().max(255).nullish(),
      })
    )
    .min(1)
    .max(60),
});

export const gradesQuery = z.object({
  subjectId: id,
  term: z.coerce.number().int().min(1).max(2).default(1),
});

const scoreValue = z.coerce.number().min(0, "نمره نمی‌تواند منفی باشد").max(20, "نمره حداکثر ۲۰ است");
const levelValue = z.enum(["VERY_GOOD", "GOOD", "ACCEPTABLE", "NEEDS_EFFORT"], { errorMap: () => ({ message: "سطح توصیفی نامعتبر است" }) }) satisfies z.ZodType<DescriptiveLevel>;

/**
 * One hand-entered grade: a numeric `score` XOR a descriptive `level` (which one is required depends on the
 * school's grading mode for the class grade — checked in the service). Old numeric payloads keep working.
 */
export const saveGradeSchema = z.object({
  studentId: id,
  subjectId: id,
  term: z.coerce.number().int().min(1).max(2),
  examType: z.nativeEnum(ExamType),
  score: z.union([z.null(), scoreValue]).nullish(),
  level: levelValue.nullish(),
});

/**
 * Several grades of one class / subject / term at once. Each change is {studentId, examType, score, level}:
 * score XOR level (per the grading mode); BOTH null/absent means «delete this hand-entered grade»
 * (only sent when the teacher cleared a saved grade and pressed save).
 */
export const saveGradesBatchSchema = z.object({
  classId: id,
  subjectId: id,
  term: z.coerce.number().int().min(1).max(2),
  changes: z.array(z.object({
    studentId: id,
    examType: z.nativeEnum(ExamType),
    score: z.union([z.null(), scoreValue]).nullish(),
    level: levelValue.nullish(),
  })).min(1, "تغییری برای ثبت وجود ندارد").max(600, "تعداد تغییرات بیش از حد مجاز است"),
});

export const createHomeworkSchema = z.object({
  classId: id,
  subjectId: id,
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().max(2000).nullish(),
  dueDate: dateString,
  requiresSubmission: z.boolean().optional(), // false = the students only read it (default: true)
});
