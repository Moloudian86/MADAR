import { z } from "zod";
import { optionalEmail, optionalPhone, optionalText, pageQuery, phone } from "../../utils/validators";
import { accentColorField, logoUrlField, primaryColorField } from "./branding";

export const SCHOOL_STATUSES = ["PENDING", "ACTIVE", "SUSPENDED", "INACTIVE"] as const;
export const GRADING_MODES = ["AUTO", "OFF", "DESCRIPTIVE", "NUMERIC"] as const;
export const SUBSCRIPTION_FILTERS = ["TRIAL", "ACTIVE", "EXPIRED", "CANCELLED", "NONE", "ENDING_SOON"] as const;

export const createSchoolSchema = z
  .object({
    name: z.string().trim().min(2).max(150),
    shortName: optionalText(100),
    schoolType: optionalText(100),
    phone,
    email: optionalEmail,
    address: optionalText(500),
    city: optionalText(100),
    contactName: z.string().trim().min(2).max(120),
    contactPhone: optionalPhone,
    contactEmail: optionalEmail,
    notes: optionalText(2000),
    logoUrl: logoUrlField,
    slogan: optionalText(255),
    shortIntro: optionalText(3000),
    about: optionalText(10000),
    philosophy: optionalText(10000),
    storyText: optionalText(10000),
    workingHours: optionalText(255),
    principalName: optionalText(120),
    experienceYears: z.number().int().min(0).max(200).nullish(),
    primaryColor: primaryColorField,
    accentColor: accentColorField,
    gradingMode: z.enum(GRADING_MODES).optional(),
    descriptiveMaxGrade: z.number().int().min(1).max(12).optional(),
  })
  .strict();

/** Editing never changes the status, the installation id or the reported versions (separate, controlled paths). */
export const updateSchoolSchema = createSchoolSchema.partial().strict();

export const statusSchema = z.object({ status: z.enum(SCHOOL_STATUSES), reason: optionalText(300) }).strict();

export const listQuery = pageQuery.extend({
  search: z.string().trim().max(100).optional(),
  status: z.enum(SCHOOL_STATUSES).optional(),
  subscription: z.enum(SUBSCRIPTION_FILTERS).optional(),
});

export const SCHOOL_FIELD_LABELS: Record<string, string> = {
  name: "نام مدرسه", shortName: "نام کوتاه", schoolType: "نوع مدرسه", phone: "تلفن", email: "ایمیل", address: "نشانی", city: "شهر",
  contactName: "نام مسئول", contactPhone: "تلفن مسئول", contactEmail: "ایمیل مسئول", notes: "یادداشت", logoUrl: "لوگو", primaryColor: "رنگ اصلی", accentColor: "رنگ تأکیدی",
  slogan: "شعار مدرسه", shortIntro: "متن معرفی کوتاه", about: "درباره مدرسه", philosophy: "فلسفهٔ تربیتی", storyText: "متن انیمیشن اسکرول",
  workingHours: "ساعت کاری", principalName: "نام مدیر مدرسه", experienceYears: "سابقهٔ کار (سال)",
  gradingMode: "حالت ارزشیابی", descriptiveMaxGrade: "آخرین پایهٔ توصیفی",
};
export const SCHOOL_STATUS_LABELS: Record<(typeof SCHOOL_STATUSES)[number], string> = { PENDING: "در انتظار فعال‌سازی", ACTIVE: "فعال", SUSPENDED: "تعلیق", INACTIVE: "غیرفعال" };
