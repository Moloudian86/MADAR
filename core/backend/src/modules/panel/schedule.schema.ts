import { z } from "zod";

export const WEEKDAYS = ["SATURDAY", "SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY"] as const;

/** "08:00" ... "23:59" (24 hour clock, two digits each, so plain text comparison orders times correctly). */
const time = z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "ساعت باید به صورت 08:30 باشد");

export const createSessionSchema = z
  .object({
    weekday: z.enum(WEEKDAYS, { errorMap: () => ({ message: "روز هفته نامعتبر است" }) }),
    startTime: time,
    endTime: time,
    subjectId: z.number({ required_error: "درس را انتخاب کنید", invalid_type_error: "درس نامعتبر است" }).int().positive(),
    teacherId: z.number().int().positive().nullable().optional(),
  })
  .strict();

export const updateSessionSchema = z
  .object({
    weekday: z.enum(WEEKDAYS).optional(),
    startTime: time.optional(),
    endTime: time.optional(),
    subjectId: z.number().int().positive().optional(),
    teacherId: z.number().int().positive().nullable().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "هیچ تغییری ارسال نشده است" });
