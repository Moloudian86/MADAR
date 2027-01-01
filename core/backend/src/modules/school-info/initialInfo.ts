/**
 * The FIRST school_info row of a brand-new installation (pure logic, no database, so it is easy to test).
 * Owner-given fields are stored as given; texts the owner did not give get sensible generic
 * Persian defaults (using the school name) so a fresh site never looks empty/broken.
 * The owner edits them later in MADAR Central and they sync here. No invented phone/address/email.
 */
import type { GradingMode } from "@prisma/client";

export interface InitialInfoInput {
  name?: string | null; shortName?: string | null; schoolType?: string | null; logoUrl?: string | null;
  primaryColor?: string | null; accentColor?: string | null;
  slogan?: string; shortIntro?: string; about?: string; philosophy?: string; storyText?: string | null;
  address?: string; phone?: string; email?: string; workingHours?: string; principalName?: string | null;
  experienceYears?: number | null;
  gradingMode?: GradingMode; descriptiveMaxGrade?: number;
}
export interface InitialInfoData {
  name: string; slogan: string; shortIntro: string; about: string; philosophy: string; address: string;
  phone: string; email: string; workingHours: string; heroImageUrl: string; aboutImageUrl: string;
  shortName?: string | null; schoolType?: string | null; logoUrl?: string | null;
  primaryColor?: string | null; accentColor?: string | null; storyText?: string | null; principalName?: string | null;
  gradingMode?: GradingMode; descriptiveMaxGrade?: number;
}
export type InitialInfoResult = { ok: true; data: InitialInfoData } | { ok: false; message: string };
export const NAME_REQUIRED_MESSAGE = "این نصب هنوز اطلاعات مدرسه ندارد؛ برای ساخت آن نام مدرسه الزامی است (--name)";

/** Generic website texts for a school whose owner has not written its own yet (shared by Core init and Central sync). */
export function defaultSchoolTexts(name: string) {
  return {
    slogan: `آغاز یک مسیر روشن در ${name}`,
    shortIntro: `${name} با محیطی امن و پرنشاط، آموزش باکیفیت و پرورش شخصیت دانش‌آموزان را کنار هم دنبال می‌کند.`,
    about: `${name} محیطی امن و صمیمی برای یادگیری و رشد دانش‌آموزان است.\n\nما با برنامهٔ آموزشی منظم، معلمان دلسوز و توجه به استعداد هر دانش‌آموز، مسیر موفقیت او را هموار می‌کنیم.`,
    philosophy: "یادگیری باید همراه با کنجکاوی، تجربهٔ عملی و احترام به شخصیت دانش‌آموز باشد.",
    storyText: [
      `یادگیری، آغاز یک مسیر است. | هر روز در ${name} با کنجکاوی کودک شروع می‌شود؛ ما کنارش می‌ایستیم تا نخستین قدم‌ها مطمئن باشد.`,
      "استعدادها کشف می‌شوند. | با مشاهده، گفتگو و فرصت‌های متنوع، علاقه و توانایی هر دانش‌آموز دیده می‌شود.",
      "خلاقیت رشد می‌کند. | پرسیدن، ساختن و امتحان‌کردن را تمرین می‌کنیم تا ایده‌ها به کار واقعی تبدیل شوند.",
      "شخصیت شکل می‌گیرد. | صداقت، مسئولیت و احترام در رفتار روزمره ساخته می‌شود.",
      "آینده ساخته می‌شود. | پایه‌ای که امروز می‌گذاریم، فردای دانش‌آموز را می‌سازد؛ فردایی با اعتمادبه‌نفس و مهارت.",
    ].join("\n"),
    workingHours: "شنبه تا چهارشنبه، ۷:۳۰ تا ۱۴:۰۰",
  };
}

export function initialSchoolInfoData(input: InitialInfoInput): InitialInfoResult {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name) return { ok: false, message: NAME_REQUIRED_MESSAGE };
  const d = defaultSchoolTexts(name);
  const data: InitialInfoData = {
    name,
    slogan: input.slogan?.trim() || d.slogan,
    shortIntro: input.shortIntro?.trim() || d.shortIntro,
    about: input.about?.trim() || d.about,
    philosophy: input.philosophy?.trim() || d.philosophy,
    address: input.address?.trim() || "",
    phone: input.phone?.trim() || "",
    email: input.email?.trim() || "",
    workingHours: input.workingHours?.trim() || d.workingHours,
    heroImageUrl: "/uploads/school.jpg",
    aboutImageUrl: "/uploads/classroom.jpg",
    storyText: input.storyText?.trim() || d.storyText,
  };
  for (const key of ["shortName", "schoolType", "logoUrl", "primaryColor", "accentColor", "principalName"] as const) {
    if (input[key] !== undefined) (data as unknown as Record<string, string | null>)[key] = input[key] ?? null;
  }
  if (input.gradingMode !== undefined) data.gradingMode = input.gradingMode;
  if (input.descriptiveMaxGrade !== undefined) data.descriptiveMaxGrade = input.descriptiveMaxGrade;
  return { ok: true, data };
}
