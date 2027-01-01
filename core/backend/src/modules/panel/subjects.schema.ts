import { z } from "zod";

const title = z.string({ required_error: "نام درس را وارد کنید" }).trim().min(2, "نام درس باید حداقل ۲ حرف باشد").max(100, "نام درس بیش از حد طولانی است");
/** null = the subject is allowed in ALL grades; 1..6 = only that grade. */
const gradeLevel = z.number().int().min(1, "پایه نامعتبر است").nullable() // must exist in the grade list: checked by the service;

export const createSubjectSchema = z.object({ title, gradeLevel: gradeLevel.default(null), isActive: z.boolean().default(true) }).strict();

export const updateSubjectSchema = z
  .object({ title: title.optional(), gradeLevel: gradeLevel.optional(), isActive: z.boolean().optional() })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "هیچ تغییری ارسال نشده است" });
