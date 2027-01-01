import {
  Award, BookOpen, Briefcase, Building2, CalendarDays, CalendarHeart, ClipboardCheck, ClipboardList, FileText, FolderOpen, GraduationCap, Globe, Images,
  KeyRound, Layers, LayoutDashboard, LucideIcon, Mail, Megaphone, Newspaper, NotebookPen, School, Settings, ShieldCheck, User, UserCheck, UserCircle, Users, Video, Film, Wallet,
} from "lucide-react";
import { AuthUser, FeatureFlags, Permission, Role } from "../../panelTypes";

/** `permission`: the item shows for anybody who has ANY of the listed permissions. `group`: the heading it sits under in the sidebar. */
export interface NavItem { to: string; label: string; end?: boolean; permission?: Permission | readonly Permission[]; adminOnly?: boolean; group?: string; module?: string; /** shown faded; a click only explains that it is off */ locked?: boolean }

// Student and parent pages. The order is the one of the menu (profile first, then the daily work, then the schedule and notices).
// The internal "messages" page is gone for all non-admin roles; the parent no longer gets "tuition" (the admin «پیام‌ها» is the public-site inbox, a different thing).
const studentMenu = (base: string, extra: NavItem[]): NavItem[] => [
  { to: base, label: "پروفایل", end: true },
  ...extra,
  { to: `${base}/homework`, label: "تکالیف", module: "homework" },
  { to: `${base}/exams`, label: "آزمون‌ها", module: "exams" },
  { to: `${base}/attendance`, label: "حضور و غیاب", module: "attendance" },
  { to: `${base}/report-card`, label: "کارنامه", module: "reportCard" },
  { to: `${base}/grades`, label: "نمرات", module: "grades" },
  { to: `${base}/schedule`, label: "برنامه هفتگی", module: "schedule" },
  { to: `${base}/announcements`, label: "اطلاعیه‌ها", module: "announcements" },
];

const G_OVERVIEW = "نمای کلی";
const G_TEACHING = "مدیریت آموزشی و کلاس‌ها";
const G_PEOPLE = "مدیریت کاربران";
const G_PUBLIC_MESSAGES = "مدیریت پیام‌های صفحه عمومی";
const G_ADMIN = "امور اجرایی و گزارش‌ها";
const G_SYSTEM = "تنظیمات و دسترسی‌ها";

/** The admin area is shared by ADMIN and STAFF. Each item shows only for people who have its permission. */
const ADMIN_AREA: NavItem[] = [
  { to: "/panel/admin", label: "داشبورد", end: true, group: G_OVERVIEW },
  { to: "/panel/admin/grade-levels", label: "مدیریت پایه‌های تحصیلی", module: "classes", permission: "CLASSES_VIEW", group: G_TEACHING },
  { to: "/panel/admin/classes", label: "کلاس‌ها", module: "classes", permission: "CLASSES_VIEW", group: G_TEACHING },
  { to: "/panel/admin/schedule", label: "برنامهٔ هفتگی کلاس‌ها", module: "schedule", permission: "SCHEDULE_VIEW", group: G_TEACHING },
  { to: "/panel/admin/subjects", label: "درس‌ها", module: "subjects", permission: "SUBJECTS_VIEW", group: G_TEACHING },
  { to: "/panel/admin/exams", label: "برنامهٔ امتحانات", module: "exams", permission: "EXAMS_VIEW", group: G_TEACHING },
  { to: "/panel/admin/online-classes", label: "کلاس‌های آنلاین", module: "onlineSessions", permission: "ONLINE_SESSIONS_VIEW", group: G_TEACHING },
  { to: "/panel/admin/video-library", label: "کتابخانه فیلم‌ها", module: "videoLibrary", permission: "VIDEO_LIBRARY_VIEW", group: G_TEACHING },
  { to: "/panel/admin/enrollments", label: "ثبت‌نام‌ها", module: "enrollments", permission: "ENROLLMENTS_VIEW", group: G_PEOPLE },
  { to: "/panel/admin/students", label: "دانش‌آموزان", module: "people", permission: "STUDENTS_VIEW", group: G_PEOPLE },
  { to: "/panel/admin/parents", label: "والدین", module: "people", permission: "PARENTS_VIEW", group: G_PEOPLE },
  { to: "/panel/admin/staff", label: "کادر مدرسه و معلمان", module: "staff", permission: "STAFF_VIEW", group: G_PEOPLE },
  // the messages that visitors send from the PUBLIC website (contact form) - not an internal chat between users
  { to: "/panel/admin/messages", label: "پیام‌های صفحه عمومی", module: "messages", permission: "MESSAGES_VIEW", group: G_PUBLIC_MESSAGES },
  { to: "/panel/admin/news", label: "اخبار", module: "news", permission: "NEWS_VIEW", group: G_ADMIN },
  { to: "/panel/admin/events", label: "رویدادها", module: "events", permission: ["EVENTS_CREATE", "EVENTS_EDIT", "EVENTS_DELETE"], group: G_ADMIN },
  { to: "/panel/admin/gallery", label: "گالری", module: "gallery", permission: ["GALLERY_CREATE", "GALLERY_EDIT", "GALLERY_DELETE"], group: G_ADMIN },
  { to: "/panel/admin/facilities", label: "امکانات مدرسه", module: "facilities", permission: "FACILITIES_VIEW", group: G_ADMIN },
  { to: "/panel/admin/homepage", label: "مدیریت صفحه اصلی سایت", module: "homepage", permission: "HOMEPAGE_VIEW", group: G_SYSTEM },
  { to: "/panel/admin/permissions", label: "مدیریت دسترسی‌ها", adminOnly: true, group: G_SYSTEM },
];

/** For every role: "my account" and "change password". */
const ACCOUNT_NAV: NavItem[] = [
  { to: "/panel/account", label: "حساب من", end: true, group: "حساب کاربری" },
  { to: "/panel/account/password", label: "تغییر رمز عبور", group: "حساب کاربری" },
];

const has = (user: AuthUser, p: Permission | readonly Permission[]) => (typeof p === "string" ? [p] : p).some((x) => user.permissions.includes(x));

export const NAV_BY_ROLE: Record<Role, NavItem[]> = {
  ADMIN: ADMIN_AREA,
  STAFF: ADMIN_AREA,
  // Teacher: the home page of the teacher area is «کلاس‌های من» (there is no separate teacher profile / announcements page yet).
  TEACHER: [
    { to: "/panel/teacher", label: "کلاس‌های من", end: true },
    { to: "/panel/teacher/online-classes", label: "کلاس‌های آنلاین", module: "onlineSessions" },
    { to: "/panel/teacher/homework", label: "تکالیف", module: "homework" },
    { to: "/panel/teacher/exams", label: "آزمون‌ها", module: "exams" },
    { to: "/panel/teacher/video-library", label: "فیلم‌های آموزشی", module: "videoLibrary" },
    { to: "/panel/teacher/attendance", label: "حضور و غیاب", module: "attendance" },
    { to: "/panel/teacher/grades", label: "ثبت نمرات", module: "grades" },
    { to: "/panel/teacher/schedule", label: "برنامه هفتگی", module: "schedule" },
  ],
  STUDENT: studentMenu("/panel/student", [
    { to: "/panel/student/online-classes", label: "کلاس‌های آنلاین", module: "onlineSessions" },
    { to: "/panel/student/video-library", label: "فیلم‌های آموزشی", module: "videoLibrary" },
  ]),
  // Parent: read-only online classes / videos of the chosen child (they live inside the child scope of the parent routes).
  PARENT: studentMenu("/panel/parent", [
    { to: "/panel/parent/online-classes", label: "کلاس‌های آنلاین", module: "onlineSessions" },
    { to: "/panel/parent/video-library", label: "فیلم‌های آموزشی", module: "videoLibrary" },
  ]),
};

/** What this person may open (the same filter as before the redesign: permission and admin-only rules are untouched). */
export const navFor = (user: AuthUser, flags?: FeatureFlags): NavItem[] => [
  ...NAV_BY_ROLE[user.role].filter((i) => (!i.permission || has(user, i.permission)) && (!i.adminOnly || user.role === "ADMIN") && !(flags && i.module && flags.hidden.includes(i.module))),
  ...ACCOUNT_NAV.map((i) => (i.to.endsWith("/password") && user.canChangePassword === false ? { ...i, locked: true } : i)),
];

/** The part (module key) a page address belongs to, from the menu of that role (longest matching address wins); null = not a switchable page. */
export function moduleOfPath(role: Role, pathname: string): string | null {
  const hit = [...NAV_BY_ROLE[role]].filter((i) => i.module).sort((a, b) => b.to.length - a.to.length).find((i) => pathname === i.to || pathname.startsWith(i.to + "/"));
  return hit?.module ?? null;
}

export interface NavGroup { label: string | null; items: NavItem[] }

/** The menu cut into headed groups (items without a group share one unnamed group), keeping their order. */
export function navGroupsFor(user: AuthUser, flags?: FeatureFlags): NavGroup[] {
  const out: NavGroup[] = [];
  for (const item of navFor(user, flags)) {
    const label = item.group ?? null;
    const last = out[out.length - 1];
    if (last && last.label === label) last.items.push(item);
    else out.push({ label, items: [item] });
  }
  return out;
}

/** A small icon per menu item (picked from the last part of the address, so the menus above stay untouched). */
const ICONS: Record<string, LucideIcon> = {
  "grade-levels": Layers, enrollments: ClipboardList, students: GraduationCap, classes: School, schedule: CalendarDays, subjects: BookOpen, exams: ClipboardCheck, "online-classes": Video, "video-library": Film,
  parents: Users, staff: Briefcase, news: Newspaper, events: CalendarHeart, gallery: Images, facilities: Building2, messages: Mail,
  homepage: Globe, permissions: ShieldCheck, features: Settings, attendance: UserCheck, grades: Award, homework: NotebookPen, "report-card": FileText, announcements: Megaphone,
  tuition: Wallet, account: UserCircle, password: KeyRound, admin: LayoutDashboard, teacher: School, student: LayoutDashboard, parent: User, profile: UserCircle,
  resources: FolderOpen, settings: Settings,
};
export const iconFor = (to: string): LucideIcon => ICONS[to.replace(/\/+$/, "").split("/").pop() ?? ""] ?? LayoutDashboard;

/** Icon for any address, also deep ones such as /panel/teacher/exams/12 (the nearest known part wins). */
export function iconForPath(pathname: string): LucideIcon {
  const parts = pathname.split("/").filter(Boolean).reverse();
  for (const part of parts) if (ICONS[part]) return ICONS[part];
  return LayoutDashboard;
}
