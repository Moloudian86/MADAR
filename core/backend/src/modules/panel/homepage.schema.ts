import { z } from "zod";
import { imageUrlSchema } from "../../utils/validators";

// "" or null means "none". The text is a short label such as "+" so it stays small.
const shortText = z.union([z.string().trim().max(10), z.null()]).transform((v) => (v ? v : null));

const statFields = {
  label: z.string().trim().min(1, "عنوان را وارد کنید").max(100),
  value: z.coerce.number().int("مقدار باید عدد صحیح باشد").min(0).max(1_000_000_000),
  prefix: shortText,
  suffix: shortText,
  icon: z.union([z.string().trim().regex(/^[a-z0-9-]{1,50}$/, "نام آیکون نامعتبر است"), z.null()]).transform((v) => v || null),
  sortOrder: z.coerce.number().int().min(0).max(10000),
  isActive: z.boolean(),
};

export const createStatSchema = z.object({ label: statFields.label, value: statFields.value }).extend({
  prefix: statFields.prefix.optional(),
  suffix: statFields.suffix.optional(),
  icon: statFields.icon.optional(),
  sortOrder: statFields.sortOrder.optional(),
  isActive: statFields.isActive.optional(),
}).strict();

export const updateStatSchema = z.object(statFields).partial().strict().refine((v) => Object.keys(v).length > 0, "هیچ تغییری ارسال نشد");

export const reorderSchema = z.object({ ids: z.array(z.coerce.number().int().positive()).min(1).max(50) }).strict();

export const heroImageSchema = z.object({ imageUrl: imageUrlSchema }).strict();
