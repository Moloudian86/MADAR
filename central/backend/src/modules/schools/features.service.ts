import { FeatureRole } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../../config/prisma";
import { FEATURE_ROLES, MODULE_CATALOG, TOTAL_FEATURE_PAIRS, moduleByKey } from "../../config/catalog";
import { ApiError } from "../../utils/ApiError";
import { logActivity } from "../activity/activity.service";
import { findSchoolOr404 } from "./schools.service";

type Owner = { id: number; displayName: string };

export const featuresSchema = z
  .object({ changes: z.array(z.object({ moduleKey: z.string().min(1).max(40), role: z.enum(FEATURE_ROLES as unknown as [string, ...string[]]), enabled: z.boolean() }).strict()).min(1).max(200) })
  .strict();

/** The contract of a school: every part of MADAR School with, per role, whether it is included. No row in the table = included. */
export async function getFeatures(schoolId: number) {
  await findSchoolOr404(schoolId);
  const rows = await prisma.schoolDisabledFeature.findMany({ where: { schoolId } });
  const off = new Set(rows.map((r) => `${r.moduleKey}:${r.role}`));
  const modules = MODULE_CATALOG.map((m) => {
    const roles = m.roles.map((role) => ({ role, enabled: !off.has(`${m.key}:${role}`) }));
    return { key: m.key, label: m.label, roles, enabledCount: roles.filter((r) => r.enabled).length, totalCount: roles.length, fullyDisabled: roles.every((r) => !r.enabled) };
  });
  const enabledPairs = modules.reduce((n, m) => n + m.enabledCount, 0);
  return {
    modules,
    summary: { enabledPairs, totalPairs: TOTAL_FEATURE_PAIRS, disabledPairs: TOTAL_FEATURE_PAIRS - enabledPairs, fullyDisabledModules: modules.filter((m) => m.fullyDisabled).map((m) => m.key) },
  };
}

export async function putFeatures(owner: Owner, schoolId: number, input: unknown) {
  const { changes } = featuresSchema.parse(input);
  const school = await findSchoolOr404(schoolId);
  const seen = new Set<string>();
  for (const c of changes) {
    const m = moduleByKey(c.moduleKey);
    if (!m) throw ApiError.badRequest(`امکان «${c.moduleKey}» در کاتالوگ MADAR وجود ندارد`, "UNKNOWN_MODULE");
    if (!m.roles.includes(c.role as FeatureRole)) throw ApiError.badRequest(`امکان «${m.label}» برای نقش ${c.role} وجود ندارد`, "ROLE_NOT_SUPPORTED");
    const k = `${c.moduleKey}:${c.role}`;
    if (seen.has(k)) throw ApiError.badRequest(`«${m.label}» برای نقش ${c.role} بیش از یک بار آمده است`);
    seen.add(k);
  }
  const applied = await prisma.$transaction(async (tx) => {
    const current = await tx.schoolDisabledFeature.findMany({ where: { schoolId } });
    const off = new Set(current.map((r) => `${r.moduleKey}:${r.role}`));
    const effective: { moduleKey: string; role: string; enabled: boolean }[] = [];
    for (const c of changes) {
      const isOff = off.has(`${c.moduleKey}:${c.role}`);
      if (c.enabled === !isOff) continue; // already like that
      if (c.enabled) await tx.schoolDisabledFeature.deleteMany({ where: { schoolId, moduleKey: c.moduleKey, role: c.role as FeatureRole } });
      else await tx.schoolDisabledFeature.create({ data: { schoolId, moduleKey: c.moduleKey, role: c.role as FeatureRole } });
      effective.push(c);
    }
    if (effective.length) {
      const on = effective.filter((c) => c.enabled).length;
      await logActivity(tx, { owner, action: "FEATURES_CHANGED", schoolId, summary: `امکانات مدرسهٔ «${school.name}» تغییر کرد (${effective.length - on} غیرفعال، ${on} فعال)`, details: { changes: effective } });
    }
    return effective.length;
  });
  return { changed: applied, ...(await getFeatures(schoolId)) };
}
