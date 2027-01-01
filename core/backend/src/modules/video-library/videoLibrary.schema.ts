import { z } from "zod";
import { parseAparatInput } from "./videoLibrary.rules";

/** The Aparat field: valid link / official iframe / id. The error text comes from the rules file. */
const aparatInput = z.string().trim().superRefine((v, ctx) => {
  const r = parseAparatInput(v);
  if (!r.ok) ctx.addIssue({ code: "custom", message: r.error });
});

const title = z.string().trim().min(3, "عنوان باید حداقل ۳ حرف باشد").max(200, "عنوان حداکثر ۲۰۰ حرف باشد");
const description = z.string().trim().max(2000, "توضیحات حداکثر ۲۰۰۰ حرف باشد");
const id = z.coerce.number().int().positive();

export const createVideoSchema = z.object({
  title,
  description: description.nullish(),
  classId: id,
  subjectId: id,
  aparat: aparatInput,
  isPublished: z.boolean().optional(), // default: published at once (no approval step)
}).strict();

export const updateVideoSchema = z.object({
  title: title.optional(),
  description: description.nullish(),
  classId: id.optional(),
  subjectId: id.optional(),
  aparat: aparatInput.optional(),
  isPublished: z.boolean().optional(),
}).strict().refine((v) => Object.keys(v).length > 0, { message: "هیچ تغییری ارسال نشده است" });

export const adminListQuery = z.object({
  classId: id.optional(),
  teacherId: id.optional(),
  subjectId: id.optional(),
  isPublished: z.enum(["true", "false"]).optional(),
  q: z.string().trim().max(100).optional(),
});
export const teacherListQuery = z.object({ classId: id.optional(), subjectId: id.optional() });

/** `classId` narrows the subject categories to one class. */
export const categoriesQuery = z.object({ classId: z.coerce.number().int().positive().optional() });
