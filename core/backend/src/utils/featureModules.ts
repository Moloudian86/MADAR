/**
 * The ONE catalogue of the site's switchable parts ("modules") and which roles each one exists for.
 *
 * - The admin-area parts are exactly the permission groups of utils/permissions.ts (same keys, same Persian names): a request that already
 *   needs one of their permissions is checked against that part automatically (middlewares/auth.ts -> requirePermission).
 * - The academic parts of the other roles (grades, report card, homework, attendance...) are listed below with the URL patterns of their API.
 * - A part can exist for several roles: e.g. "onlineSessions" is in the admin area AND in the teacher / student / parent panels.
 * Only the admin's CHOICES are stored in the database (feature_settings); nothing here is ever written to it.
 * No imports from the app on purpose, so it is easy to test.
 */
import { PERMISSION_GROUPS } from "./permissions";

export type FeatureRole = "ADMIN" | "TEACHER" | "STUDENT" | "PARENT" | "STAFF";
export const FEATURE_ROLES: readonly FeatureRole[] = ["ADMIN", "STAFF", "TEACHER", "STUDENT", "PARENT"];

export interface FeatureModule {
  key: string;
  label: string;
  /** the roles for which this part exists (only these roles can be switched) */
  roles: FeatureRole[];
  /** API addresses of the non-admin roles (relative to /panel/<role>); a disabled part answers 403 there */
  api: Partial<Record<FeatureRole, RegExp[]>>;
  /** student / parent data that comes inside the one «overview» answer: these fields are emptied when the part is disabled */
  overviewFields: string[];
}

const ADMIN_AREA: FeatureRole[] = ["ADMIN", "STAFF"];
const ALL: FeatureRole[] = ["ADMIN", "STAFF", "TEACHER", "STUDENT", "PARENT"];
const child = (name: string) => [new RegExp(`^/children/\\d+/${name}(/|$)`)];
const own = (name: string) => [new RegExp(`^/${name}(/|$)`)];

/** What the permission groups do NOT say: the other roles of the same part, their API and overview fields. */
const EXTENSION: Record<string, Pick<FeatureModule, "roles" | "api" | "overviewFields">> = {
  schedule: { roles: [...ADMIN_AREA, "TEACHER", "STUDENT", "PARENT"], api: { TEACHER: own("schedule") }, overviewFields: ["schedule"] },
  exams: { roles: ALL, api: { TEACHER: own("exams"), STUDENT: own("exams"), PARENT: child("exams") }, overviewFields: ["exams", "examSubjects"] },
  onlineSessions: { roles: ALL, api: { TEACHER: own("online-sessions"), STUDENT: own("online-sessions"), PARENT: child("online-sessions") }, overviewFields: [] },
  videoLibrary: { roles: ALL, api: { TEACHER: own("video-library"), STUDENT: own("video-library"), PARENT: child("video-library") }, overviewFields: [] },
};

/** Parts that exist only in the teacher / student / parent panels. */
const ACADEMIC: FeatureModule[] = [
  { key: "grades", label: "نمرات", roles: ["TEACHER", "STUDENT", "PARENT"], api: { TEACHER: [/^\/grades(\/|$)/, /^\/classes\/\d+\/grades(\/|$)/] }, overviewFields: ["grades", "gradeSubjects"] },
  { key: "reportCard", label: "کارنامه", roles: ["STUDENT", "PARENT"], api: {}, overviewFields: ["reportCard"] },
  { key: "homework", label: "تکالیف", roles: ["TEACHER", "STUDENT", "PARENT"], api: { TEACHER: own("homeworks"), STUDENT: own("homeworks"), PARENT: child("homeworks") }, overviewFields: ["homeworks", "homeworkPending", "homeworkSubjects"] },
  { key: "attendance", label: "حضور و غیاب", roles: ["TEACHER", "STUDENT", "PARENT"], api: { TEACHER: [/^\/classes\/\d+\/attendance(\/|$)/] }, overviewFields: ["attendance"] },
  { key: "announcements", label: "اطلاعیه‌ها", roles: ["STUDENT", "PARENT"], api: {}, overviewFields: [] }, // shows the public news list: only the menu / page can be switched
];

export const FEATURE_MODULES: FeatureModule[] = [
  ...PERMISSION_GROUPS.map((g): FeatureModule => {
    const ext = EXTENSION[g.key];
    return { key: g.key, label: g.label, roles: ext?.roles ?? ADMIN_AREA, api: ext?.api ?? {}, overviewFields: ext?.overviewFields ?? [] };
  }),
  ...ACADEMIC,
];

export const moduleByKey = (key: string) => FEATURE_MODULES.find((m) => m.key === key);

/** The part that owns an admin-area permission (null = the permission belongs to no part, e.g. a future one). */
export function moduleOfPermission(permission: string): string | null {
  return PERMISSION_GROUPS.find((g) => (g.items as readonly { key: string }[]).some((i) => i.key === permission))?.key ?? null;
}

/** Which disabled part (if any) owns this API address for this role. `path` is relative to /panel/<role>. */
export function disabledModuleOfPath(role: FeatureRole, path: string, disabled: ReadonlySet<string>): string | null {
  for (const m of FEATURE_MODULES) {
    if (!disabled.has(m.key)) continue;
    if (m.api[role]?.some((re) => re.test(path))) return m.key;
  }
  return null;
}
