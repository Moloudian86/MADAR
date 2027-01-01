import type { Role } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";
import { FEATURE_MODULES, FEATURE_ROLES, FeatureRole, moduleByKey } from "../../utils/featureModules";

export const FEATURE_DISABLED = "FEATURE_DISABLED";

export interface RoleFeatures { hidden: string[]; disabled: string[] }

/** What is hidden / switched off for one role. No row = fully available. A disabled part is also hidden from the menu. */
export async function featuresOfRole(role: Role | FeatureRole): Promise<RoleFeatures> {
  const rows = await prisma.featureSetting.findMany({ where: { role: role as Role } });
  const disabled = rows.filter((r) => r.disabled).map((r) => r.moduleKey);
  const hidden = rows.filter((r) => r.hiddenFromMenu || r.disabled).map((r) => r.moduleKey);
  return { hidden, disabled };
}

export function disabledError(label?: string) {
  return ApiError.forbidden(label ? `بخش «${label}» برای شما غیرفعال شده است` : "این بخش برای شما غیرفعال شده است", FEATURE_DISABLED);
}

/** The admin's screen: every part, the roles it exists for, and the choice made for each (default = nothing hidden, nothing disabled). */
export async function adminView() {
  const rows = await prisma.featureSetting.findMany();
  return {
    roles: FEATURE_ROLES,
    modules: FEATURE_MODULES.map((m) => ({
      key: m.key,
      label: m.label,
      roles: m.roles.map((role) => {
        const r = rows.find((x) => x.moduleKey === m.key && x.role === role);
        return { role, hiddenFromMenu: r?.hiddenFromMenu ?? false, disabled: r?.disabled ?? false };
      }),
    })),
  };
}

/** Saves the choice for ONE part and ONE role. Both off = back to the default (the row is removed; it holds no user data). */
export async function saveSetting(input: { moduleKey: string; role: FeatureRole; hiddenFromMenu: boolean; disabled: boolean }) {
  const m = moduleByKey(input.moduleKey);
  if (!m) throw ApiError.badRequest("این بخش وجود ندارد");
  if (!m.roles.includes(input.role)) throw ApiError.badRequest("این بخش برای این نقش وجود ندارد");
  const hiddenFromMenu = input.disabled ? true : input.hiddenFromMenu; // switched off = never in the menu
  if (!hiddenFromMenu && !input.disabled) {
    await prisma.featureSetting.deleteMany({ where: { moduleKey: input.moduleKey, role: input.role as Role } });
  } else {
    await prisma.featureSetting.upsert({
      where: { moduleKey_role: { moduleKey: input.moduleKey, role: input.role as Role } },
      create: { moduleKey: input.moduleKey, role: input.role as Role, hiddenFromMenu, disabled: input.disabled },
      update: { hiddenFromMenu, disabled: input.disabled },
    });
  }
  return { moduleKey: input.moduleKey, role: input.role, hiddenFromMenu, disabled: input.disabled };
}
