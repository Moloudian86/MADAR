import { z } from "zod";
import { createHomeworkSchema } from "./teacher.schema";

export { createHomeworkSchema };

export const updateHomeworkSchema = z
  .object({
    title: z.string().trim().min(3, "عنوان باید حداقل ۳ حرف باشد").max(200).optional(),
    description: z.string().trim().max(2000).nullish(),
    dueDate: createHomeworkSchema.shape.dueDate.optional(),
    isActive: z.boolean().optional(),
    requiresSubmission: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "هیچ تغییری ارسال نشده است" });

/** Text part of the student's answer (the file comes as multipart "file"). */
export const submissionFieldsSchema = z.object({ note: z.string().trim().max(1000, "توضیح حداکثر ۱۰۰۰ حرف باشد").optional() });

export const homeworkStudentParams = z.object({ id: z.coerce.number().int().positive(), studentId: z.coerce.number().int().positive() });
