import { randomUUID } from "crypto";
import { prisma } from "../../config/prisma";
import { env } from "../../config/env";
import { product } from "../../config/product";
import { PRODUCT_VERSION } from "../../config/version";
import { ApiError } from "../../utils/ApiError";
import { logoFileExists } from "../school-info/brand.logo";
import { getBrand } from "../school-info/brand.service";
import { initialSchoolInfoData } from "../school-info/initialInfo";
import { readCentralStatus } from "../central/centralStatus";
import { adminView, saveSetting } from "../panel/featureSettings.service";
import { buildInstallationReport } from "./centralReport";
import { ensureDefaultContent } from "./defaultContent";
import { OwnerBrandInput, ownerBrandSchema } from "./ownerBrand";

/**
 * THE gateway for everything that belongs to the product owner (see config/settingsOwnership.ts).
 * Nothing in the school's website calls these functions. Today they are called by the server tool (scripts/owner.ts, run by whoever installs / maintains the
 * server); later MADAR Central's connection will call the same functions, so the rules (validation, "never delete data") stay in one place.
 */

/** The id of this installation. Created once; the migration already creates it, this only covers a database that somehow has none. */
export async function getInstallationId(): Promise<string> {
  const row = await prisma.installation.findFirst({ orderBy: { id: "asc" } });
  if (row) return row.installationId;
  try {
    return (await prisma.installation.create({ data: { id: 1, installationId: randomUUID() } })).installationId;
  } catch {
    // two starters at the same moment: the other one won, read its row
    const again = await prisma.installation.findFirst({ orderBy: { id: "asc" } });
    if (again) return again.installationId;
    throw ApiError.conflict("شناسه نصب ساخته نشد");
  }
}

/**
 * Sets name / short name / type / logo / theme colours of THIS school. Only the fields given are changed; people, grades and every other record are untouched.
 * A brand-new installation has no school_info row yet: then the row is CREATED from the owner's input (the name is required; the school's own texts start empty).
 * An existing row is only updated, exactly as before. `created` tells which of the two happened.
 */
export async function setBrand(input: OwnerBrandInput) {
  const { experienceYears, ...data } = ownerBrandSchema.parse(input);
  if (!Object.keys(data).length && experienceYears === undefined) throw ApiError.badRequest("هیچ فیلدی برای تغییر داده نشده است");
  if (data.logoUrl && !logoFileExists(data.logoUrl, env.uploadsDir)) throw ApiError.badRequest("فایل لوگو در پوشهٔ uploads پیدا نشد؛ ابتدا تصویر را در آن قرار دهید");
  const info = await prisma.schoolInfo.findFirst({ orderBy: { id: "asc" } });
  if (experienceYears !== undefined && experienceYears !== null) {
    // "Years of experience" is a homepage statistic managed by the owner in Central.
    const stat = await prisma.schoolStatistic.findFirst({ where: { label: "سال تجربه" } });
    if (stat) await prisma.schoolStatistic.update({ where: { id: stat.id }, data: { value: experienceYears, isActive: true } });
    else await prisma.schoolStatistic.create({ data: { label: "سال تجربه", value: experienceYears, suffix: "+", icon: "calendar", sortOrder: 3 } });
  }
  if (!info) {
    const initial = initialSchoolInfoData(data);
    if (!initial.ok) throw ApiError.badRequest(initial.message);
    await prisma.schoolInfo.create({ data: initial.data });
    return { ...(await getBrand()), created: true as const };
  }
  if (Object.keys(data).length) await prisma.schoolInfo.update({ where: { id: info.id }, data });
  return { ...(await getBrand()), created: false as const };
}

/**
 * First-time set-up of a new installation (npm run init:school): creates the school_info row from the owner's input and makes sure the installation id exists.
 * Safe to run twice: when the school already has its row NOTHING is changed (use setBrand / npm run owner -- brand for changes).
 */
export async function initializeSchool(input: OwnerBrandInput) {
  const installationId = await getInstallationId();
  const existing = await prisma.schoolInfo.findFirst({ orderBy: { id: "asc" } });
  if (existing) {
    await ensureDefaultContent(); // categories/default photos for installs created before they existed; never overwrites
    return { created: false as const, installationId, brand: await getBrand() };
  }
  const { created, ...brand } = await setBrand(input);
  await ensureDefaultContent();
  return { created, installationId, brand };
}

/** Hides / disables one part for one role (both false = back to the default). Same rules as before; no data is ever deleted. */
export const setFeature = (input: Parameters<typeof saveSetting>[0]) => saveSetting(input);

/** Every part of the product, the roles it exists for and the owner's choice for each. */
export const listFeatures = () => adminView();

/** Name of the newest database migration that finished (read-only). null when it cannot be read. */
export async function currentSchemaVersion(): Promise<string | null> {
  try {
    const rows = await prisma.$queryRaw<{ migration_name: string }[]>`SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY finished_at DESC, migration_name DESC LIMIT 1`;
    return rows[0]?.migration_name ?? null;
  } catch {
    return null;
  }
}

/** Everything the owner needs to know about this installation, plus the exact report that Central would be allowed to receive (never sent today). */
export async function describeInstallation() {
  const [installationId, schemaVersion, brand, featureOverrides] = await Promise.all([getInstallationId(), currentSchemaVersion(), getBrand(), prisma.featureSetting.count()]);
  return {
    installationId,
    product: { name: product.name, version: PRODUCT_VERSION },
    schemaVersion,
    brand: brand.school,
    theme: brand.theme,
    featureOverrides,
    /** state of the link to MADAR Central (no key, no secret) */
    central: await readCentralStatus(),
    centralReport: buildInstallationReport({ installationId, productName: product.name, productVersion: PRODUCT_VERSION, schemaVersion, featureOverrides }),
  };
}
