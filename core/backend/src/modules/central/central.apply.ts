import { ZodError } from "zod";
import { ApiError } from "../../utils/ApiError";
import type { CoreConfig, SyncSummary } from "./central.core";
import { LogoError } from "./logoSync";

export interface ApplyIO {
  setBrand: (input: Record<string, unknown>) => Promise<unknown>;
  setFeature: (i: { moduleKey: string; role: "ADMIN" | "STAFF" | "TEACHER" | "STUDENT" | "PARENT"; hiddenFromMenu: boolean; disabled: boolean }) => Promise<unknown>;
  downloadLogo: (url: string) => Promise<string>;
  state: {
    logoSource(): Promise<string | null>; saveLogoSource(v: string | null): Promise<void>;
    managedFeatures(): Promise<string[]>; saveManagedFeatures(v: string[]): Promise<void>;
  };
}

const why = (e: unknown): string => {
  if (e instanceof ZodError) return "INVALID:" + [...new Set(e.issues.map((i) => i.path.join(".") || "value"))].join(",");
  if (e instanceof ApiError) return `REFUSED:${e.statusCode}`;
  if (e instanceof LogoError) return e.code;
  return "FAILED";
};

/**
 * Applies the settings of Central to THIS installation, part by part (a part that fails is skipped and reported; the rest still applies):
 *   brand    name, short name, type, the two colours   (through the owner service: same validation as `npm run owner -- brand`)
 *   logo     downloaded safely into uploads (logoSync.ts)
 *   features the parts of the product the contract does not include (only the ones Central itself switched off are ever switched on again)
 * Subscription facts and the school status are stored by the heartbeat. It never touches people, grades or content.
 */
export async function applyCentralConfig(cfg: CoreConfig, io: ApplyIO): Promise<SyncSummary> {
  const out: SyncSummary = { applied: [], skipped: [], retry: false };

  try {
    await io.setBrand({
      name: cfg.school.name, shortName: cfg.school.shortName, schoolType: cfg.school.schoolType,
      primaryColor: cfg.theme.primaryColor, accentColor: cfg.theme.accentColor,
      slogan: cfg.school.slogan, shortIntro: cfg.school.shortIntro, about: cfg.school.about, philosophy: cfg.school.philosophy,
      storyText: cfg.school.storyText, address: cfg.school.address, phone: cfg.school.phone, email: cfg.school.email,
      workingHours: cfg.school.workingHours, principalName: cfg.school.principalName, experienceYears: cfg.school.experienceYears,
      ...(cfg.school.gradingMode !== undefined ? { gradingMode: cfg.school.gradingMode } : {}),
      ...(cfg.school.descriptiveMaxGrade !== undefined ? { descriptiveMaxGrade: cfg.school.descriptiveMaxGrade } : {}),
      ...(cfg.grading ? { gradingMode: cfg.grading.mode, descriptiveMaxGrade: cfg.grading.descriptiveMaxGrade } : {}),
    });
    out.applied.push("brand");
  } catch (e) { out.skipped.push({ part: "brand", reason: why(e) }); }

  try {
    const source = await io.state.logoSource();
    if (cfg.school.logoUrl && cfg.school.logoUrl !== source) {
      const internal = await io.downloadLogo(cfg.school.logoUrl);
      await io.setBrand({ logoUrl: internal });
      await io.state.saveLogoSource(cfg.school.logoUrl);
      out.applied.push("logo");
    } else if (!cfg.school.logoUrl && source) {
      await io.setBrand({ logoUrl: null });
      await io.state.saveLogoSource(null);
      out.applied.push("logo");
    }
  } catch (e) {
    out.skipped.push({ part: "logo", reason: why(e) });
    if (e instanceof LogoError && e.temporary) out.retry = true;
  }

  try {
    const want = new Set(cfg.features.disabled.map((f) => `${f.moduleKey}:${f.role}`));
    const managed = new Set(await io.state.managedFeatures());
    const nowManaged = new Set<string>();
    for (const key of want) {
      const [moduleKey, role] = key.split(":");
      try { await io.setFeature({ moduleKey, role: role as "ADMIN", hiddenFromMenu: true, disabled: true }); nowManaged.add(key); }
      catch (e) { out.skipped.push({ part: `feature:${key}`, reason: why(e) }); }
    }
    for (const key of managed) {
      if (want.has(key)) continue;
      const [moduleKey, role] = key.split(":");
      try { await io.setFeature({ moduleKey, role: role as "ADMIN", hiddenFromMenu: false, disabled: false }); }
      catch (e) { out.skipped.push({ part: `feature:${key}`, reason: why(e) }); nowManaged.add(key); } // could not switch it back on: remember it
    }
    await io.state.saveManagedFeatures([...nowManaged].sort());
    out.applied.push("features");
  } catch (e) { out.skipped.push({ part: "features", reason: why(e) }); out.retry = true; }

  out.applied.push("license");
  return out;
}
