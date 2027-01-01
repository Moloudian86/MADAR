import type { CodeStatus, FeatureRole, GradingMode, SchoolStatus, SubscriptionStatus } from "./types";

const nf = new Intl.NumberFormat("fa-IR");
export const faNumber = (n: number) => nf.format(n);
const dateFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { year: "numeric", month: "long", day: "numeric" });
const dateTimeFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });
/** "2026-12-22" or an ISO time -> Persian (Jalali) date. */
export const faDate = (v: string | Date | null | undefined) => {
  if (!v) return "—";
  const d = typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T12:00:00Z`) : new Date(v);
  return Number.isNaN(d.getTime()) ? "—" : dateFmt.format(d);
};
export const faDateTime = (v: string | Date | null | undefined) => {
  const d = v ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? dateTimeFmt.format(d) : "—";
};
export const todayInput = () => new Date().toISOString().slice(0, 10);
export const addDaysInput = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

export type Tone = "gray" | "green" | "orange" | "red" | "blue" | "teal";
export const SCHOOL_STATUS: Record<SchoolStatus, { label: string; tone: Tone }> = {
  PENDING: { label: "در انتظار فعال‌سازی", tone: "orange" }, ACTIVE: { label: "فعال", tone: "green" }, SUSPENDED: { label: "تعلیق", tone: "red" }, INACTIVE: { label: "غیرفعال", tone: "gray" },
};
export const SUBSCRIPTION_STATUS: Record<SubscriptionStatus, { label: string; tone: Tone }> = {
  TRIAL: { label: "آزمایشی", tone: "blue" }, ACTIVE: { label: "فعال", tone: "green" }, EXPIRED: { label: "منقضی", tone: "red" }, CANCELLED: { label: "لغوشده", tone: "gray" },
};
export const CODE_STATUS: Record<CodeStatus, { label: string; tone: Tone }> = {
  ACTIVE: { label: "قابل استفاده", tone: "green" }, USED: { label: "استفاده‌شده", tone: "blue" }, REVOKED: { label: "لغوشده", tone: "gray" }, EXPIRED: { label: "منقضی", tone: "red" },
};
export const CONNECTION_STATE: Record<"PENDING_ACTIVATION" | "CONNECTED" | "DISCONNECTED" | "DISABLED", { label: string; tone: Tone }> = {
  PENDING_ACTIVATION: { label: "در انتظار فعال‌سازی", tone: "gray" }, CONNECTED: { label: "متصل", tone: "green" }, DISCONNECTED: { label: "قطع ارتباط", tone: "orange" }, DISABLED: { label: "غیرفعال", tone: "red" },
};
export const GRADING_MODE_LABEL: Record<GradingMode, string> = {
  AUTO: "خودکار", OFF: "خاموش", DESCRIPTIVE: "توصیفی", NUMERIC: "عددی",
};
export const ROLE_LABEL: Record<FeatureRole, string> = { ADMIN: "مدیر", STAFF: "کادر", TEACHER: "معلم", STUDENT: "دانش‌آموز", PARENT: "والدین" };
export const ACTION_LABEL: Record<string, string> = {
  SCHOOL_CREATED: "ثبت مدرسه", SCHOOL_UPDATED: "ویرایش مدرسه", SCHOOL_STATUS_CHANGED: "تغییر وضعیت", ACTIVATION_CODE_CREATED: "ساخت کد فعال‌سازی",
  ACTIVATION_CODE_REVOKED: "لغو کد فعال‌سازی", FEATURES_CHANGED: "تغییر امکانات", SUBSCRIPTION_CHANGED: "تغییر اشتراک",
  INSTALLATION_ACTIVATED: "فعال‌سازی نصب", INSTALLATION_CONNECTED: "اتصال نصب", INSTALLATION_DISCONNECTED: "قطع ارتباط نصب", INSTALLATION_DISABLED: "غیرفعال‌سازی نصب", INSTALLATION_ENABLED: "فعال‌سازی دوباره نصب", INSTALLATION_RESET: "بازنشانی اتصال نصب",
  PROVISIONING_STARTED: "شروع ساخت خودکار نصب", PROVISIONING_READY: "آماده‌شدن نصب خودکار", PROVISIONING_FAILED: "ناموفق‌بودن ساخت نصب",
};
export const daysLeftText = (n: number) => (n < 0 ? `${faNumber(-n)} روز پیش به پایان رسیده` : n === 0 ? "امروز آخرین روز است" : `${faNumber(n)} روز مانده`);
