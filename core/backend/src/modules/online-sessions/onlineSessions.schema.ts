import { z } from "zod";
import { paginationQuery } from "../../utils/pagination";
import { checkJoinUrl, isRealDate } from "./onlineSessions.rules";

/** Date of the session in Tehran, as the Gregorian day "2026-11-09" (the website converts the Jalali date, like for exams). */
const date = z
  .string({ required_error: "تاریخ جلسه را وارد کنید", invalid_type_error: "تاریخ نامعتبر است" })
  .trim()
  .refine(isRealDate, "تاریخ باید به شکل 2026-11-09 و یک روز واقعی باشد");

/** "08:00" ... "23:59" in Tehran time. */
const time = z
  .string({ required_error: "ساعت را وارد کنید", invalid_type_error: "ساعت نامعتبر است" })
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "ساعت باید به شکل 08:30 باشد");

const id = (label: string) => z.number({ required_error: `${label} را انتخاب کنید`, invalid_type_error: `${label} نامعتبر است` }).int().positive();

const title = z.string({ required_error: "عنوان جلسه را وارد کنید" }).trim().min(2, "عنوان جلسه خیلی کوتاه است").max(200, "عنوان جلسه حداکثر ۲۰۰ نویسه است");
const description = z.string().trim().max(2000, "توضیحات حداکثر ۲۰۰۰ نویسه است").nullable();
const platform = z.enum(["SKYROOM", "FANOTECH", "OTHER"], { errorMap: () => ({ message: "بستر برگزاری باید یکی از SKYROOM، FANOTECH یا OTHER باشد" }) });
const platformLabel = z.string().trim().min(2, "نام بستر خیلی کوتاه است").max(80, "نام بستر حداکثر ۸۰ نویسه است");
const accessNote = z.string().trim().max(300, "توضیح ورود / رمز اتاق حداکثر ۳۰۰ نویسه است").nullable();

const joinUrl = z
  .string({ required_error: "لینک ورود را وارد کنید", invalid_type_error: "لینک ورود نامعتبر است" })
  .transform((v, ctx) => {
    const r = checkJoinUrl(v);
    if (!r.ok) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: r.message });
      return z.NEVER;
    }
    return r.url;
  });

/**
 * Create: ONLY an admin / a STAFF member with the permission. The teacher is required.
 * The session is attached to the ACTIVE fixed room of its class: give `roomId`, or give `platform` and the class's active room of
 * that platform is used. The link and the password are NOT sent here any more: they live in the room (see onlineRooms.schema.ts).
 */
export const createOnlineSessionSchema = z
  .object({
    title,
    description: description.optional(),
    classId: id("کلاس"),
    roomId: id("اتاق").optional(),
    platform: platform.optional(),
    subjectId: id("درس").nullable().optional(),
    teacherId: id("دبیر"),
    date,
    startTime: time,
    endTime: time,
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.roomId === undefined && v.platform === undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["roomId"], message: "اتاق یا بستر برگزاری را مشخص کنید" });
  });

/**
 * Edit (partial). The class of a session cannot change (cancel it and create a new one).
 * `roomId` moves the session to another ACTIVE room of the same class (also how an old session is attached to a room).
 * `joinUrl` / `accessNote` are only for OLD sessions that still carry their own link and are not attached to a room; a session that
 * uses a room gets its link from the room (edit the room instead).
 */
export const updateOnlineSessionSchema = z
  .object({
    title: title.optional(),
    description: description.optional(),
    roomId: id("اتاق").optional(),
    subjectId: id("درس").nullable().optional(),
    teacherId: id("دبیر").optional(),
    date: date.optional(),
    startTime: time.optional(),
    endTime: time.optional(),
    joinUrl: joinUrl.optional(),
    accessNote: accessNote.optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "هیچ تغییری ارسال نشده است" });

export const cancelOnlineSessionSchema = z
  .object({ reason: z.string({ required_error: "دلیل لغو را وارد کنید" }).trim().min(3, "دلیل لغو را بنویسید").max(300, "دلیل لغو حداکثر ۳۰۰ نویسه است") })
  .strict();

const isoDay = z.string().trim().refine(isRealDate, "تاریخ باید به شکل 2026-11-09 باشد");

/** Filters of the lists. `from` / `to` are Tehran days (inclusive). */
export const listOnlineSessionsQuery = paginationQuery.extend({
  classId: z.coerce.number().int().positive().optional(),
  teacherId: z.coerce.number().int().positive().optional(),
  subjectId: z.coerce.number().int().positive().optional(),
  noSubject: z.enum(["true"]).optional(), // only the sessions that have no lesson
  roomId: z.coerce.number().int().positive().optional(),
  status: z.enum(["SCHEDULED", "CANCELLED", "COMPLETED"]).optional(),
  from: isoDay.optional(),
  to: isoDay.optional(),
  order: z.enum(["asc", "desc"]).optional(),
});
/** Data for the admin form. Without `classId` only the (light) list of classes comes back; with it also its teachers and subjects. */
export const sessionFormOptionsQuery = z.object({
  classId: z.coerce.number().int().positive().optional(),
  gradeLevel: z.coerce.number().int().min(1).max(12).optional(),
  academicYear: z.string().trim().max(20).optional(),
});
/** `classId` narrows the subject categories to one class. */
export const categoriesQuery = z.object({ classId: z.coerce.number().int().positive().optional() });
export type SessionFormOptionsQuery = z.infer<typeof sessionFormOptionsQuery>;

export type ListOnlineSessionsQuery = z.infer<typeof listOnlineSessionsQuery>;

export type CreateOnlineSessionInput = z.infer<typeof createOnlineSessionSchema>;
export type UpdateOnlineSessionInput = z.infer<typeof updateOnlineSessionSchema>;

// Shared with the room schema (onlineRooms.schema.ts) so both use the very same rules for the link, the platform and the note.
export { platform as platformSchema, platformLabel as platformLabelSchema, joinUrl as joinUrlSchema, accessNote as accessNoteSchema, id as idField };
