import type { NextFunction, Request, Response } from "express";
import { FEATURE_MODULES, FeatureRole, disabledModuleOfPath, moduleByKey } from "../../utils/featureModules";
import { asyncHandler } from "../../utils/asyncHandler";
import { disabledError, featuresOfRole } from "./featureSettings.service";

/**
 * Put right after the role check of the teacher / student / parent routers: a request to the API of a part that the admin has switched off
 * for this role is refused with 403 (FEATURE_DISABLED). Settings are per role, so one query on a tiny table decides.
 */
export const featureGuard = (role: FeatureRole) =>
  asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
    const { disabled } = await featuresOfRole(role);
    if (!disabled.length) return next();
    const key = disabledModuleOfPath(role, req.path, new Set(disabled));
    if (key) throw disabledError(moduleByKey(key)?.label);
    next();
  });

const EMPTY: Record<string, unknown> = {
  schedule: [], grades: [], gradeSubjects: [], homeworks: [], homeworkPending: [], homeworkSubjects: [], exams: [], examSubjects: [],
  reportCard: { subjects: [], term1Average: null, term2Average: null },
  attendance: { records: [], summary: { present: 0, absent: 0, late: 0, excused: 0 } },
};

/**
 * The student / parent «overview» answer carries many parts at once (grades, report card, attendance, schedule, homework, exams).
 * The parts switched off for this role are emptied in it, so the data cannot be read from this answer either (the data itself stays in the database).
 */
export async function redactOverview<T extends Record<string, unknown>>(role: FeatureRole, overview: T): Promise<T> {
  const { disabled } = await featuresOfRole(role);
  if (!disabled.length) return overview;
  const out: Record<string, unknown> = { ...overview };
  for (const m of FEATURE_MODULES) {
    if (!disabled.includes(m.key) || !m.roles.includes(role)) continue;
    for (const f of m.overviewFields) if (f in EMPTY) out[f] = structuredClone(EMPTY[f]);
  }
  return out as T;
}
