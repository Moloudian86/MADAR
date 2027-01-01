import { EnrollmentStatus } from "@prisma/client";
import { z } from "zod";
import { paginationQuery } from "../../utils/pagination";
import { nationalCodeSchema, phoneSchema } from "../../utils/validators";

export const createEnrollmentSchema = z.object({
  firstName: z.string().trim().min(2).max(100),
  lastName: z.string().trim().min(2).max(100),
  nationalCode: nationalCodeSchema,
  // Send a Gregorian date like "2018-05-10". The website converts the Persian date before sending.
  birthDate: z.coerce.date().refine((d) => {
    const years = (Date.now() - d.getTime()) / (365.25 * 24 * 3600 * 1000);
    return years >= 4 && years <= 15;
  }, "تاریخ تولد معتبر نیست (سن باید بین ۴ تا ۱۵ سال باشد)"),
  gradeLevel: z.coerce.number({ invalid_type_error: "پایه را انتخاب کنید" }).int("پایه را انتخاب کنید").min(1, "پایه را انتخاب کنید"), // must be an ACTIVE grade of the list: checked by the service
  // "نام والد": the name of ANY parent / guardian (the column keeps its old name fatherName so nothing in the database changes)
  fatherName: z.string({ required_error: "نام والد را وارد کنید" }).trim().min(2, "نام والد را وارد کنید (حداقل ۲ حرف)").max(100, "نام والد بیش از حد طولانی است"),
  parentPhone: phoneSchema,
  // the parent's own national code: his login name (and first password) when the request is approved
  parentNationalCode: nationalCodeSchema,
  address: z.string().trim().min(10).max(1000),
  previousEducation: z.string().trim().max(1000).nullish(),
  notes: z.string().trim().max(1000).nullish(),
});

export const listEnrollmentsQuery = paginationQuery.extend({
  status: z.nativeEnum(EnrollmentStatus).optional(),
  search: z.string().trim().max(100).optional(),
});

export const updateStatusSchema = z
  .object({
    status: z.nativeEnum(EnrollmentStatus),
    adminNote: z.string().trim().max(1000).nullish(),
    // Only for status APPROVED (the approval creates the student):
    classId: z.coerce.number().int().positive().nullish(),
    entryYear: z.coerce.number().int().min(1300).max(1700).nullish(),
  })
  .refine((v) => v.status === "APPROVED" || (v.classId == null && v.entryYear == null), {
    path: ["classId"],
    message: "کلاس و سال ورود فقط هنگام تأیید قابل تنظیم هستند",
  });
