import { DescriptiveLevel, GradingMode } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";

/**
 * Grading mode of THIS school (owner-managed, stored on SchoolInfo, synced from MADAR Central):
 *   AUTO        descriptive (qualitative) up to `descriptiveMaxGrade`, numeric (0-20) above it
 *   DESCRIPTIVE every grade is a level (خیلی خوب / خوب / قابل قبول / نیازمند تلاش)
 *   NUMERIC     every grade is a score 0-20
 *   OFF         no grading at all: grade screens/APIs answer 403 and student/parent see no grades
 * The stored mode is never shown to teachers/students directly: they get the EFFECTIVE mode of their grade.
 */

export type EffectiveGradingMode = "OFF" | "DESCRIPTIVE" | "NUMERIC";

export interface GradingConfig {
  gradingMode: GradingMode;
  descriptiveMaxGrade: number;
}

export const DEFAULT_GRADING_CONFIG: GradingConfig = { gradingMode: "AUTO", descriptiveMaxGrade: 6 };

export const DESCRIPTIVE_LEVEL_LABELS: Record<DescriptiveLevel, string> = {
  VERY_GOOD: "خیلی خوب",
  GOOD: "خوب",
  ACCEPTABLE: "قابل قبول",
  NEEDS_EFFORT: "نیازمند تلاش",
};

export const DESCRIPTIVE_LEVELS = Object.keys(DESCRIPTIVE_LEVEL_LABELS) as DescriptiveLevel[];

/** Anything that can read school_info (the shared client, or a transaction client). */
type SchoolInfoReader = {
  schoolInfo: { findFirst: (args: object) => Promise<{ gradingMode: GradingMode; descriptiveMaxGrade: number } | null> };
};

export async function getGradingConfig(client: SchoolInfoReader = prisma as unknown as SchoolInfoReader): Promise<GradingConfig> {
  const info = await client.schoolInfo.findFirst({ orderBy: { id: "asc" }, select: { gradingMode: true, descriptiveMaxGrade: true } });
  return info ?? { ...DEFAULT_GRADING_CONFIG };
}

/** Pure rule: stored config + a grade level (پایه) -> the mode that grade really uses. */
export function resolveEffectiveMode(config: GradingConfig, gradeLevel: number): EffectiveGradingMode {
  switch (config.gradingMode) {
    case "OFF":
      return "OFF";
    case "DESCRIPTIVE":
      return "DESCRIPTIVE";
    case "NUMERIC":
      return "NUMERIC";
    case "AUTO":
    default:
      return gradeLevel <= config.descriptiveMaxGrade ? "DESCRIPTIVE" : "NUMERIC";
  }
}

export async function effectiveMode(gradeLevel: number, config?: GradingConfig): Promise<EffectiveGradingMode> {
  return resolveEffectiveMode(config ?? (await getGradingConfig()), gradeLevel);
}

/** The effective mode, or a 403 when grading is switched off for this grade. */
export async function assertGradingEnabled(gradeLevel: number, config?: GradingConfig): Promise<Exclude<EffectiveGradingMode, "OFF">> {
  const mode = await effectiveMode(gradeLevel, config);
  if (mode === "OFF") throw ApiError.forbidden("ارزشیابی برای این مدرسه غیرفعال است");
  return mode;
}

/**
 * One grade value must match the mode: DESCRIPTIVE = a level and no score, NUMERIC = a score 0-20 and no level.
 * Returns the value to store. (Deleting a grade is handled by the caller: score and level both null.)
 */
export function validateGradeValue(
  mode: Exclude<EffectiveGradingMode, "OFF">,
  value: { score?: number | null; level?: DescriptiveLevel | null }
): { score: number | null; level: DescriptiveLevel | null } {
  const score = value.score ?? null;
  const level = value.level ?? null;
  if (mode === "DESCRIPTIVE") {
    if (score !== null) throw ApiError.badRequest("در ارزشیابی توصیفی نمرهٔ عددی ثبت نمی‌شود؛ سطح توصیفی را انتخاب کنید");
    if (!level || !DESCRIPTIVE_LEVELS.includes(level)) throw ApiError.badRequest("سطح توصیفی را انتخاب کنید (خیلی خوب، خوب، قابل قبول یا نیازمند تلاش)");
    return { score: null, level };
  }
  if (level !== null) throw ApiError.badRequest("در ارزشیابی عددی سطح توصیفی ثبت نمی‌شود؛ نمره را وارد کنید");
  if (score === null || !(score >= 0 && score <= 20)) throw ApiError.badRequest("نمره باید بین ۰ تا ۲۰ باشد");
  return { score, level: null };
}
