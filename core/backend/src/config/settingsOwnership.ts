/**
 * WHO CONTROLS WHAT (one list, used by the guards, the owner tools, the tests and the documentation).
 *
 *  OWNER   = the owner of the MADAR product. Not editable by anybody inside the school's website (not even the main admin).
 *            Today the owner changes them with the server tool `npm run owner` (see scripts/owner.ts); later MADAR Central will do it
 *            through the same service functions (modules/owner/owner.service.ts).
 *  SCHOOL  = day-to-day information the school runs itself (main admin, and staff with the matching permission).
 *  SYSTEM  = technical columns, never edited by hand.
 *
 * Every column of `school_info` MUST be listed in exactly one group (a test fails otherwise), so a column added later cannot slip through unclassified.
 */
export const OWNER_CONTROLLED_CODE = "OWNER_CONTROLLED";

export const SCHOOL_INFO_OWNER_FIELDS = [
  "name", "shortName", "schoolType", "logoUrl", "primaryColor", "accentColor",
  // Main school info + website texts: managed by the owner in MADAR Central and synced here.
  "slogan", "shortIntro", "about", "philosophy", "storyText", "address", "phone", "email", "workingHours", "principalName",
  // Grading mode (descriptive / numeric / off + the last descriptive grade): owner-managed, synced from Central.
  "gradingMode", "descriptiveMaxGrade",
] as const;
export const SCHOOL_INFO_SCHOOL_FIELDS = ["latitude", "longitude", "heroImageUrl", "aboutImageUrl"] as const;
export const SCHOOL_INFO_SYSTEM_FIELDS = ["id", "updatedAt"] as const;

export const SETTINGS_OWNERSHIP = {
  /** Identity of the school as shown on the website. */
  brand: { owner: "OWNER", where: "school_info.name / short_name / school_type / logo_url" },
  /** The two theme colours (primary + accent) of the website. The school's own admin can see them (GET /brand) but never change them. */
  theme: { owner: "OWNER", where: "school_info.primary_color / accent_color" },
  /** How grades are recorded: descriptive / numeric / off, and up to which grade descriptive applies (AUTO). */
  grading: { owner: "OWNER", where: "school_info.grading_mode / descriptive_max_grade" },
  /** Which parts of the product each role may use (hide from menu / disable). */
  featureSettings: { owner: "OWNER", where: "feature_settings table (enforced by featureGuard on every request)" },
  /** The unique id of this installation. */
  installationIdentity: { owner: "OWNER", where: "installation table (never editable, never shown on the website)" },
  /** Address, phone, texts of the website, homepage pictures ... */
  schoolInfoOperational: { owner: "SCHOOL", where: "school_info pictures/coords only; main info and texts are OWNER (Central)" },
  /** Classes, teachers, students, grades, timetable, exams, homework, news ... */
  educationalData: { owner: "SCHOOL", where: "all other tables" },
} as const;
