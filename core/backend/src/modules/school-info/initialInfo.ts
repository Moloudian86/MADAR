/**
 * The FIRST school_info row of a brand-new installation (pure logic, no database, so it is easy to test).
 *
 * Only what the product owner gives is stored: the name (required) and, if given, short name / type / logo / theme colours.
 * The columns the database requires but the owner did not give (slogan, intro, about, philosophy, address, phone, email, working hours) are
 * created EMPTY: no sample text, no invented address or phone. The school's admin fills them in later (they are the school's own day-to-day texts).
 * Nothing here knows any school: the data comes only from the owner's input.
 */
export interface InitialInfoInput {
  name?: string | null;
  shortName?: string | null;
  schoolType?: string | null;
  logoUrl?: string | null;
  primaryColor?: string | null;
  accentColor?: string | null;
}

/** The row that is created: the required columns (empty text) plus whatever optional fields the owner gave. */
export interface InitialInfoData {
  name: string; slogan: string; shortIntro: string; about: string; philosophy: string; address: string; phone: string; email: string; workingHours: string;
  shortName?: string | null; schoolType?: string | null; logoUrl?: string | null; primaryColor?: string | null; accentColor?: string | null;
}

export type InitialInfoResult =
  | { ok: true; data: InitialInfoData }
  | { ok: false; message: string };

export const NAME_REQUIRED_MESSAGE = "این نصب هنوز اطلاعات مدرسه ندارد؛ برای ساخت آن نام مدرسه الزامی است (--name)";

export function initialSchoolInfoData(input: InitialInfoInput): InitialInfoResult {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name) return { ok: false, message: NAME_REQUIRED_MESSAGE };
  const data: InitialInfoData = {
    name,
    slogan: "",
    shortIntro: "",
    about: "",
    philosophy: "",
    address: "",
    phone: "",
    email: "",
    workingHours: "",
  };
  for (const key of ["shortName", "schoolType", "logoUrl", "primaryColor", "accentColor"] as const) {
    if (input[key] !== undefined) (data as unknown as Record<string, string | null>)[key] = input[key] ?? null;
  }
  return { ok: true, data };
}
