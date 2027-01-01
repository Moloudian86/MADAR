/**
 * Permissions of school STAFF accounts.
 *
 * - ADMIN may do everything (his list is ignored).
 * - STAFF may do only what is in his list (stored as a JSON array in User.permissions).
 * - TEACHER / STUDENT / PARENT have no admin permissions at all.
 * The backend checks them on every request (middlewares/auth.ts -> requirePermission / permit).
 *
 * Naming: AREA_ACTION   (VIEW = see, CREATE = add, EDIT = change, DELETE = remove, plus a few special actions).
 * "See" never includes "change": every action is its own permission.
 * Giving any action of an area automatically gives that area's VIEW too (you cannot edit what you cannot open).
 *
 * This file is the ONE place where the list lives. The website's permission screen reads it from the API (GET /panel/admin/permissions).
 * No imports on purpose, so it is easy to test.
 */

export interface PermissionDef { key: string; label: string }
export interface PermissionGroup { key: string; label: string; items: PermissionDef[] }

const p = <K extends string>(key: K, label: string) => ({ key, label }) as const;

export const PERMISSION_GROUPS = [
  { key: "enrollments", label: "ثبت‌نام‌ها", items: [p("ENROLLMENTS_VIEW", "مشاهدهٔ درخواست‌های ثبت‌نام"), p("ENROLLMENTS_REVIEW", "بررسی، تأیید و رد درخواست")] },
  { key: "people", label: "دانش‌آموزان و والدین", items: [p("STUDENTS_VIEW", "مشاهدهٔ فهرست دانش‌آموزان"), p("PARENTS_VIEW", "مشاهدهٔ فهرست والدین")] },
  { key: "classes", label: "کلاس‌ها", items: [p("CLASSES_VIEW", "مشاهدهٔ کلاس‌ها"), p("CLASSES_CREATE", "ایجاد کلاس"), p("CLASSES_EDIT", "ویرایش کلاس و تغییر / اختصاص کلاس دانش‌آموز"), p("CLASSES_DELETE", "حذف کلاس")] },
  { key: "schedule", label: "برنامهٔ هفتگی کلاس‌ها", items: [p("SCHEDULE_VIEW", "مشاهدهٔ برنامه"), p("SCHEDULE_EDIT", "افزودن و ویرایش جلسه"), p("SCHEDULE_DELETE", "حذف جلسه")] },
  { key: "subjects", label: "درس‌ها", items: [p("SUBJECTS_VIEW", "مشاهدهٔ درس‌ها"), p("SUBJECTS_CREATE", "ایجاد درس"), p("SUBJECTS_EDIT", "ویرایش و فعال / غیرفعال کردن درس")] },
  { key: "exams", label: "برنامهٔ امتحانات", items: [p("EXAMS_VIEW", "مشاهدهٔ برنامهٔ امتحانات"), p("EXAMS_CREATE", "ثبت امتحان"), p("EXAMS_EDIT", "ویرایش امتحان"), p("EXAMS_DELETE", "حذف امتحان")] },
  { key: "onlineSessions", label: "کلاس‌های آنلاین", items: [p("ONLINE_SESSIONS_VIEW", "مشاهدهٔ جلسات کلاس آنلاین"), p("ONLINE_SESSIONS_CREATE", "زمان‌بندی جلسهٔ آنلاین"), p("ONLINE_SESSIONS_EDIT", "ویرایش، لغو و تکمیل جلسهٔ آنلاین")] },
  { key: "videoLibrary", label: "کتابخانهٔ فیلم‌های آموزشی", items: [p("VIDEO_LIBRARY_VIEW", "مشاهدهٔ فیلم‌های آموزشی"), p("VIDEO_LIBRARY_CREATE", "ثبت فیلم آموزشی"), p("VIDEO_LIBRARY_EDIT", "ویرایش و انتشار / پنهان کردن فیلم"), p("VIDEO_LIBRARY_DELETE", "حذف فیلم از کتابخانه")] },
  { key: "staff", label: "کادر مدرسه و معلمان", items: [p("STAFF_VIEW", "مشاهدهٔ کادر و معلمان"), p("STAFF_CREATE", "ایجاد حساب و پروفایل"), p("STAFF_EDIT", "ویرایش اطلاعات و فعال / غیرفعال کردن حساب"), p("STAFF_DELETE", "حذف پروفایل معلم")] },
  { key: "news", label: "اخبار", items: [p("NEWS_VIEW", "مشاهدهٔ فهرست اخبار (از جمله پیش‌نویس‌ها)"), p("NEWS_CREATE", "ایجاد خبر"), p("NEWS_EDIT", "ویرایش و انتشار / پیش‌نویس کردن خبر"), p("NEWS_DELETE", "حذف خبر")] },
  { key: "events", label: "رویدادها", items: [p("EVENTS_CREATE", "ایجاد رویداد"), p("EVENTS_EDIT", "ویرایش رویداد"), p("EVENTS_DELETE", "حذف رویداد")] },
  { key: "gallery", label: "گالری تصاویر", items: [p("GALLERY_CREATE", "افزودن تصویر"), p("GALLERY_EDIT", "ویرایش تصویر"), p("GALLERY_DELETE", "حذف تصویر")] },
  { key: "facilities", label: "امکانات مدرسه", items: [p("FACILITIES_VIEW", "مشاهدهٔ فهرست امکانات"), p("FACILITIES_CREATE", "افزودن امکان"), p("FACILITIES_EDIT", "ویرایش امکان"), p("FACILITIES_DELETE", "حذف امکان")] },
  { key: "homepage", label: "مدیریت صفحه اصلی سایت", items: [p("HOMEPAGE_VIEW", "مشاهدهٔ تنظیمات صفحه اصلی"), p("HOMEPAGE_IMAGE_EDIT", "تغییر تصویر اصلی"), p("HOMEPAGE_STATS_EDIT", "مدیریت آمار صفحه اصلی"), p("HOMEPAGE_EDIT", "دسترسی کامل به مدیریت صفحه اصلی (تصویر و آمار)")] },
  { key: "messages", label: "پیام‌های تماس", items: [p("MESSAGES_VIEW", "خواندن پیام‌ها"), p("MESSAGES_MANAGE", "علامت خوانده / نخوانده")] },
] as const;

type Item = (typeof PERMISSION_GROUPS)[number]["items"][number];
export type Permission = Item["key"];

export const PERMISSIONS = PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i.key)) as Permission[];

export const isPermission = (value: unknown): value is Permission => typeof value === "string" && (PERMISSIONS as readonly string[]).includes(value);

/**
 * The OLD, coarse names that may still be stored in the database for existing staff.
 * They are never written again; when read they turn into exactly the new permissions that cover the same powers,
 * so nobody gains or loses anything by this update.
 */
const LEGACY: Record<string, Permission[]> = {
  MANAGE_ENROLLMENTS: ["ENROLLMENTS_VIEW", "ENROLLMENTS_REVIEW"],
  MANAGE_STUDENTS: ["STUDENTS_VIEW", "CLASSES_VIEW", "CLASSES_CREATE", "CLASSES_EDIT", "CLASSES_DELETE", "SCHEDULE_VIEW", "SCHEDULE_EDIT", "SCHEDULE_DELETE"],
  MANAGE_PARENTS: ["PARENTS_VIEW"],
  MANAGE_STAFF: ["STAFF_VIEW", "STAFF_CREATE", "STAFF_EDIT", "STAFF_DELETE"],
  MANAGE_NEWS: ["NEWS_VIEW", "NEWS_CREATE", "NEWS_EDIT", "NEWS_DELETE"],
  MANAGE_EVENTS: ["EVENTS_CREATE", "EVENTS_EDIT", "EVENTS_DELETE"],
  MANAGE_SUBJECTS: ["SUBJECTS_VIEW", "SUBJECTS_CREATE", "SUBJECTS_EDIT"],
  MANAGE_EXAMS: ["EXAMS_VIEW", "EXAMS_CREATE", "EXAMS_EDIT", "EXAMS_DELETE"],
  VIEW_MESSAGES: ["MESSAGES_VIEW"],
  MANAGE_MESSAGES: ["MESSAGES_VIEW", "MESSAGES_MANAGE"],
};

/** Any action of an area brings that area's VIEW with it (only for areas that have exactly one *_VIEW). */
export function withImplied(list: readonly Permission[]): Permission[] {
  const set = new Set<Permission>(list);
  for (const g of PERMISSION_GROUPS) {
    const views = g.items.filter((i) => i.key.endsWith("_VIEW"));
    if (views.length !== 1) continue;
    if (g.items.some((i) => set.has(i.key as Permission))) set.add(views[0].key as Permission);
  }
  return PERMISSIONS.filter((x) => set.has(x)); // always in catalogue order
}

/** What is stored in the database -> a clean list (old names expanded, unknown names dropped, duplicates removed). */
export function parsePermissions(stored: unknown): Permission[] {
  if (!Array.isArray(stored)) return [];
  const out: Permission[] = [];
  for (const v of stored) {
    if (isPermission(v)) out.push(v);
    else if (typeof v === "string" && LEGACY[v]) out.push(...LEGACY[v]);
  }
  return withImplied(out);
}

/** The permissions that really count for a user: ADMIN = all, STAFF = his list, anybody else = none. */
export function effectivePermissions(role: string, stored: unknown): Permission[] {
  if (role === "ADMIN") return [...PERMISSIONS];
  if (role === "STAFF") return parsePermissions(stored);
  return [];
}

export function hasPermission(granted: readonly Permission[], needed: Permission): boolean {
  return granted.includes(needed);
}
