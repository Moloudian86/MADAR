import { z } from "zod";

const id = z.number({ invalid_type_error: "شناسه نامعتبر است" }).int().positive();
const date = z
  .string({ required_error: "تاریخ آزمون را وارد کنید" })
  .regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ باید به شکل 2026-10-21 باشد")
  .refine((v) => { const d = new Date(`${v}T00:00:00.000Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v; }, "تاریخ نامعتبر است");
const time = z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "ساعت باید به صورت 08:30 باشد");
const kind = z.enum(["MULTIPLE_CHOICE", "DESCRIPTIVE"], { errorMap: () => ({ message: "نوع آزمون نامعتبر است" }) });
const title = z.string({ required_error: "عنوان آزمون را وارد کنید" }).trim().min(3, "عنوان باید حداقل ۳ حرف باشد").max(200);
const description = z.string().trim().max(500, "توضیح بیش از حد طولانی است").nullish();

export const teacherCreateExamSchema = z
  .object({ classId: id, subjectId: id, title, kind, examDate: date, startTime: time, endTime: time, description })
  .strict();

/** class and subject cannot be moved: delete the exam and create a new one. */
export const teacherUpdateExamSchema = z
  .object({ title: title.optional(), kind: kind.optional(), examDate: date.optional(), startTime: time.optional(), endTime: time.optional(), description })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "هیچ تغییری ارسال نشده است" });

const optionText = z.string({ invalid_type_error: "متن گزینه نامعتبر است" }).trim().min(1, "متن گزینه نمی‌تواند خالی باشد").max(500);
const questionText = z.string({ required_error: "متن سؤال را وارد کنید" }).trim().min(1, "متن سؤال را وارد کنید").max(1000, "متن سؤال بیش از حد طولانی است");
const options = z.array(optionText, { invalid_type_error: "گزینه‌ها نامعتبر است" }).min(2, "هر سؤال حداقل ۲ گزینه لازم دارد").max(6, "حداکثر ۶ گزینه مجاز است");
const correctIndex = z.number({ invalid_type_error: "گزینهٔ صحیح نامعتبر است" }).int("گزینهٔ صحیح نامعتبر است").min(0, "گزینهٔ صحیح نامعتبر است");

/**
 * One question. MULTIPLE_CHOICE: text + 2..6 options + correctIndex (position 0, 1, 2 ... of the correct option inside `options`).
 * DESCRIPTIVE: only the text. Which of the two is required depends on the KIND OF THE EXAM, so examManage.service.ts checks that.
 */
export const createQuestionSchema = z
  .object({ text: questionText, options: options.optional(), correctIndex: correctIndex.optional() })
  .strict()
  .refine((v) => v.options === undefined || v.correctIndex === undefined || v.correctIndex < v.options.length, { message: "گزینهٔ صحیح باید یکی از گزینه‌ها باشد", path: ["correctIndex"] });

export const updateQuestionSchema = z
  .object({ text: questionText.optional(), options: options.optional(), correctIndex: correctIndex.optional() })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "هیچ تغییری ارسال نشده است" })
  .refine((v) => v.options === undefined || v.correctIndex !== undefined, { message: "با تغییر گزینه‌ها، گزینهٔ صحیح را هم مشخص کنید", path: ["correctIndex"] })
  .refine((v) => v.options === undefined || v.correctIndex === undefined || v.correctIndex < v.options.length, { message: "گزینهٔ صحیح باید یکی از گزینه‌ها باشد", path: ["correctIndex"] });

export const reorderSchema = z.object({ ids: z.array(id).min(1).max(200) }).strict();

export const submitAnswersSchema = z
  .object({ answers: z.array(z.object({ questionId: id, optionId: id.nullable() }).strict(), { required_error: "پاسخ‌ها را ارسال کنید" }).max(200) })
  .strict();

const num = z.coerce.number().int().positive();
export const examQuestionParams = z.object({ id: num, qid: num });
export const examStudentParams = z.object({ id: num, studentId: num });
