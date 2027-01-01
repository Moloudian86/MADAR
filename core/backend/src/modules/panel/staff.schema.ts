import { z } from "zod";
import { isPermission, PERMISSIONS } from "../../utils/permissions";
import { mobileSchema, nationalCodeSchema } from "../../utils/validators";

const name = (label: string) => z.string().trim().min(2, `${label} باید حداقل ۲ حرف باشد`).max(100, `${label} خیلی طولانی است`);
const permissionList = z.array(z.string().refine(isPermission, "دسترسی نامعتبر است")).max(PERMISSIONS.length);

/** Only these two roles can be created here. ADMIN, PARENT and STUDENT accounts are never made from this form. */
export const STAFF_ROLES = ["STAFF", "TEACHER"] as const;

export const createStaffSchema = z
  .object({
    firstName: name("نام"),
    lastName: name("نام خانوادگی"),
    phone: mobileSchema,
    position: z.string().trim().min(2, "سمت را وارد کنید").max(150),
    role: z.enum(STAFF_ROLES, { errorMap: () => ({ message: "نقش نامعتبر است" }) }),
    /** only a STAFF account has permissions; only the ADMIN may give them */
    permissions: permissionList.optional(),
    /** required for a TEACHER (login name + first password); not used for STAFF */
    nationalCode: nationalCodeSchema.optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.role === "TEACHER" && !v.nationalCode) ctx.addIssue({ code: "custom", path: ["nationalCode"], message: "کد ملی معلم را وارد کنید" });
    if (v.role === "STAFF" && v.nationalCode) ctx.addIssue({ code: "custom", path: ["nationalCode"], message: "کد ملی فقط برای معلم ثبت می‌شود" });
  });

export const updateStaffSchema = z
  .object({
    firstName: name("نام").optional(),
    lastName: name("نام خانوادگی").optional(),
    phone: mobileSchema.optional(),
    position: z.string().trim().min(2).max(150).optional(),
    /** teachers only: also for OLD teachers that have none yet */
    nationalCode: nationalCodeSchema.optional(),
    /** teachers only: true = the password becomes the national code again and must be changed at the next login */
    resetPasswordToNationalCode: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "هیچ تغییری ارسال نشده است");

export const statusSchema = z.object({ isActive: z.boolean() }).strict();
export const permissionsSchema = z.object({ permissions: permissionList }).strict();
export const teacherAccountSchema = z.object({ phone: mobileSchema, nationalCode: nationalCodeSchema.optional() }).strict();
