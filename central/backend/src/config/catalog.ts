/**
 * The catalogue of the switchable parts ("modules") of MADAR School and the roles each one exists for.
 *
 * These are the REAL keys of MADAR School (backend/src/utils/featureModules.ts there): MADAR Central must never invent its own keys,
 * because later the contract of a school is sent to that school and applied with exactly these keys.
 * This is a copy on purpose (Central is an independent program and imports nothing from a school).
 * `npm run catalog:check` compares this file with the School project when both folders are present; run it after every School release.
 */
export type FeatureRole = "ADMIN" | "STAFF" | "TEACHER" | "STUDENT" | "PARENT";
export const FEATURE_ROLES: readonly FeatureRole[] = ["ADMIN", "STAFF", "TEACHER", "STUDENT", "PARENT"];

export interface CatalogModule {
  key: string;
  label: string;
  /** the roles for which this part exists (only these roles can be switched) */
  roles: FeatureRole[];
}

export const MODULE_CATALOG: readonly CatalogModule[] = [
  { key: "enrollments", label: "ثبت‌نام‌ها", roles: ["ADMIN", "STAFF"] },
  { key: "people", label: "دانش‌آموزان و والدین", roles: ["ADMIN", "STAFF"] },
  { key: "classes", label: "کلاس‌ها", roles: ["ADMIN", "STAFF"] },
  { key: "schedule", label: "برنامهٔ هفتگی کلاس‌ها", roles: ["ADMIN", "STAFF", "TEACHER", "STUDENT", "PARENT"] },
  { key: "subjects", label: "درس‌ها", roles: ["ADMIN", "STAFF"] },
  { key: "exams", label: "برنامهٔ امتحانات", roles: ["ADMIN", "STAFF", "TEACHER", "STUDENT", "PARENT"] },
  { key: "onlineSessions", label: "کلاس‌های آنلاین", roles: ["ADMIN", "STAFF", "TEACHER", "STUDENT", "PARENT"] },
  { key: "videoLibrary", label: "کتابخانهٔ فیلم‌های آموزشی", roles: ["ADMIN", "STAFF", "TEACHER", "STUDENT", "PARENT"] },
  { key: "staff", label: "کادر مدرسه و معلمان", roles: ["ADMIN", "STAFF"] },
  { key: "news", label: "اخبار", roles: ["ADMIN", "STAFF"] },
  { key: "events", label: "رویدادها", roles: ["ADMIN", "STAFF"] },
  { key: "gallery", label: "گالری تصاویر", roles: ["ADMIN", "STAFF"] },
  { key: "facilities", label: "امکانات مدرسه", roles: ["ADMIN", "STAFF"] },
  { key: "homepage", label: "مدیریت صفحه اصلی سایت", roles: ["ADMIN", "STAFF"] },
  { key: "messages", label: "پیام‌های تماس", roles: ["ADMIN", "STAFF"] },
  { key: "grades", label: "نمرات", roles: ["TEACHER", "STUDENT", "PARENT"] },
  { key: "reportCard", label: "کارنامه", roles: ["STUDENT", "PARENT"] },
  { key: "homework", label: "تکالیف", roles: ["TEACHER", "STUDENT", "PARENT"] },
  { key: "attendance", label: "حضور و غیاب", roles: ["TEACHER", "STUDENT", "PARENT"] },
  { key: "announcements", label: "اطلاعیه‌ها", roles: ["STUDENT", "PARENT"] },
];

export const moduleByKey = (key: string) => MODULE_CATALOG.find((m) => m.key === key);
/** Number of (module, role) pairs that exist: the denominator of "x of y features enabled". */
export const TOTAL_FEATURE_PAIRS = MODULE_CATALOG.reduce((n, m) => n + m.roles.length, 0);
