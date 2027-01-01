import { SubmissionStatus, AttendanceStatus, ExamKind, ExamPhase, ExamStatus, ExamType, Role, Weekday, DescriptiveLevel } from "../panelTypes";

export const ROLE_LABEL: Record<Role, string> = { ADMIN: "مدیر", TEACHER: "معلم", STUDENT: "دانش‌آموز", PARENT: "والد", STAFF: "کادر مدرسه" };

export const WEEKDAY_LABEL: Record<Weekday, string> = {
  SATURDAY: "شنبه", SUNDAY: "یکشنبه", MONDAY: "دوشنبه", TUESDAY: "سه‌شنبه", WEDNESDAY: "چهارشنبه", THURSDAY: "پنجشنبه",
};
export const WEEKDAY_ORDER: Weekday[] = ["SATURDAY", "SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY"];

export const ATTENDANCE_LABEL: Record<AttendanceStatus, string> = { PRESENT: "حاضر", ABSENT: "غایب", LATE: "تأخیر", EXCUSED: "غیبت موجه" };
export const ATTENDANCE_STYLE: Record<AttendanceStatus, string> = {
  PRESENT: "bg-ok/15 text-emerald-700", ABSENT: "bg-red-100 text-red-700", LATE: "bg-accent/20 text-accent-dark", EXCUSED: "bg-primary-tint text-primary",
};

export const EXAM_LABEL: Record<ExamType, string> = { QUIZ: "آزمونک", CLASSWORK: "فعالیت کلاسی", MIDTERM: "میان‌ترم", FINAL: "پایان‌ترم" };
export const LEVEL_LABEL: Record<DescriptiveLevel, string> = { VERY_GOOD: "خیلی خوب", GOOD: "خوب", ACCEPTABLE: "قابل قبول", NEEDS_EFFORT: "نیازمند تلاش" };
export const LEVEL_ORDER: DescriptiveLevel[] = ["VERY_GOOD", "GOOD", "ACCEPTABLE", "NEEDS_EFFORT"];
export const EXAM_ORDER: ExamType[] = ["QUIZ", "CLASSWORK", "MIDTERM", "FINAL"];


const score = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 2 });
export const formatScore = (n: number | null) => (n === null ? "—" : score.format(n));

export const SUBMISSION_LABEL: Record<SubmissionStatus, string> = { NOT_REQUIRED: "بدون نیاز به پاسخ", NOT_SUBMITTED: "پاسخ داده نشده", SUBMITTED: "پاسخ داده شده", LATE: "دیر تحویل داده شده" };
export const SUBMISSION_STYLE: Record<SubmissionStatus, string> = { NOT_REQUIRED: "bg-primary-tint text-primary", NOT_SUBMITTED: "bg-red-100 text-red-700", SUBMITTED: "bg-ok/15 text-emerald-700", LATE: "bg-accent/20 text-accent-dark" };

export const EXAM_KIND_LABEL: Record<ExamKind, string> = { MULTIPLE_CHOICE: "تستی", DESCRIPTIVE: "تشریحی" };
export const EXAM_PHASE_LABEL: Record<ExamPhase, string> = { UPCOMING: "شروع نشده", OPEN: "در حال برگزاری", CLOSED: "پایان یافته" };
export const EXAM_STATUS_LABEL: Record<ExamStatus, string> = { NOT_TAKEN: "شرکت نکرده", PENDING_GRADING: "در انتظار تصحیح", GRADED: "تصحیح شده", NOT_ONLINE: "فقط زمان‌بندی" };
export const EXAM_STATUS_STYLE: Record<ExamStatus, string> = { NOT_TAKEN: "bg-red-100 text-red-700", PENDING_GRADING: "bg-amber-100 text-amber-800", GRADED: "bg-ok/15 text-emerald-700", NOT_ONLINE: "bg-ink/10 text-ink/70" };
export const EXAM_PHASE_STYLE: Record<ExamPhase, string> = { UPCOMING: "bg-primary-tint text-primary", OPEN: "bg-ok/15 text-emerald-700", CLOSED: "bg-ink/10 text-ink/70" };
