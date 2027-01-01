import { z } from "zod";

const date = z
  .string({ required_error: "تاریخ امتحان را وارد کنید" })
  .regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ باید به شکل 2026-10-21 باشد")
  // 2026-02-31 must be refused (JavaScript would silently turn it into 2026-03-03), so the date must survive a round trip
  .refine((v) => { const d = new Date(`${v}T00:00:00.000Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v; }, "تاریخ نامعتبر است");
const time = z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "ساعت باید به صورت 08:30 باشد");
const description = z.string().trim().max(500, "توضیح بیش از حد طولانی است").nullish();
const id = z.number({ invalid_type_error: "شناسه نامعتبر است" }).int().positive();

export const createExamSchema = z
  .object({ classId: id, subjectId: id, examDate: date, startTime: time, endTime: time, description })
  .strict();

/** The class of an exam cannot be moved: delete it and create a new one. */
export const updateExamSchema = z
  .object({ subjectId: id.optional(), examDate: date.optional(), startTime: time.optional(), endTime: time.optional(), description })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "هیچ تغییری ارسال نشده است" });

export const listExamsQuery = z.object({ classId: z.coerce.number().int().positive().optional() });
