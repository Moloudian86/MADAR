import { z } from "zod";

const className = z.string().trim().min(2, "نام کلاس را وارد کنید (مثل «ششم الف»)").max(100, "نام کلاس خیلی طولانی است");
const gradeLevel = z.coerce.number({ invalid_type_error: "پایه نامعتبر است" }).int("پایه نامعتبر است").min(1, "پایه نامعتبر است"); // must exist in the grade list: checked by the service
/** "1405-1406": two years in a row, like the seed data and the enrollment approval use. */
const academicYear = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{4}$/, "سال تحصیلی را مثل 1405-1406 وارد کنید")
  .refine((v) => Number(v.slice(5)) === Number(v.slice(0, 4)) + 1, "سال دوم باید یک سال بعد از سال اول باشد");
const teacherId = z.coerce.number().int().positive().nullable();

export const createClassSchema = z
  .object({ name: className, gradeLevel, academicYear, homeroomTeacherId: teacherId.optional() })
  .strict();

export const updateClassSchema = z
  .object({ name: className.optional(), gradeLevel: gradeLevel.optional(), academicYear: academicYear.optional(), homeroomTeacherId: teacherId.optional() })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "هیچ تغییری ارسال نشده است");

/** classId = null takes the student out of his class. */
export const moveStudentSchema = z.object({ classId: z.coerce.number().int().positive().nullable() }).strict();

export const classListQuery = z.object({ gradeLevel: z.coerce.number().int().min(1).optional(), academicYear: z.string().trim().max(20).optional() });

/**
 * The teachers of one class, subject by subject: teacherId = null removes the assignment of that subject.
 * Only the subjects listed are touched; a subject that is not listed keeps its current teacher.
 */
export const classTeachersSchema = z
  .object({
    assignments: z
      .array(z.object({ subjectId: z.coerce.number().int().positive(), teacherId }).strict())
      .max(200, "تعداد درس‌ها بیش از حد مجاز است"),
  })
  .strict();
