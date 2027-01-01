import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";

export const MAX_STATS = 12;

/** Only what the PUBLIC site may show (no isActive flag, nothing internal). */
const PUBLIC_STAT = { id: true, label: true, value: true, prefix: true, suffix: true, icon: true, sortOrder: true } as const;

export async function publicHomepage() {
  const [info, stats] = await Promise.all([
    prisma.schoolInfo.findFirst({ orderBy: { id: "asc" }, select: { heroImageUrl: true } }),
    prisma.schoolStatistic.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }], select: PUBLIC_STAT }),
  ]);
  // heroImageUrl = null means "use the website's default picture".
  return { heroImageUrl: info?.heroImageUrl ?? null, stats };
}

export async function adminHomepage() {
  const [info, stats] = await Promise.all([
    prisma.schoolInfo.findFirst({ orderBy: { id: "asc" }, select: { heroImageUrl: true, updatedAt: true } }),
    prisma.schoolStatistic.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
  ]);
  return { heroImageUrl: info?.heroImageUrl ?? null, usesDefaultImage: !info?.heroImageUrl, maxStats: MAX_STATS, stats };
}

async function infoRow() {
  const info = await prisma.schoolInfo.findFirst({ orderBy: { id: "asc" }, select: { id: true } });
  if (!info) throw ApiError.notFound("اطلاعات مدرسه هنوز ثبت نشده است");
  return info;
}

/** url = null puts the default picture back. The old file stays on the disk (nothing is deleted). */
export async function setHeroImage(url: string | null) {
  const info = await infoRow();
  await prisma.schoolInfo.update({ where: { id: info.id }, data: { heroImageUrl: url } });
  return { heroImageUrl: url, usesDefaultImage: url === null };
}

export interface StatInput { label: string; value: number; prefix?: string | null; suffix?: string | null; icon?: string | null; sortOrder?: number; isActive?: boolean }

export async function createStat(input: StatInput) {
  if ((await prisma.schoolStatistic.count()) >= MAX_STATS) throw ApiError.badRequest(`حداکثر ${MAX_STATS} آمار مجاز است`);
  let sortOrder = input.sortOrder;
  if (sortOrder === undefined) {
    const all = await prisma.schoolStatistic.findMany({ orderBy: { sortOrder: "desc" }, select: { sortOrder: true }, take: 1 });
    sortOrder = (all[0]?.sortOrder ?? 0) + 1;
  }
  return prisma.schoolStatistic.create({ data: { ...input, sortOrder } });
}

export async function updateStat(id: number, input: Partial<StatInput>) {
  const row = await prisma.schoolStatistic.findUnique({ where: { id }, select: { id: true } });
  if (!row) throw ApiError.notFound("این آمار پیدا نشد");
  return prisma.schoolStatistic.update({ where: { id }, data: input });
}

export async function deleteStat(id: number) {
  const row = await prisma.schoolStatistic.findUnique({ where: { id }, select: { id: true } });
  if (!row) throw ApiError.notFound("این آمار پیدا نشد");
  await prisma.schoolStatistic.delete({ where: { id } });
}

/** ids = ALL statistics in the new order. */
export async function reorderStats(ids: number[]) {
  const existing = await prisma.schoolStatistic.findMany({ select: { id: true } });
  const have = new Set(existing.map((r) => r.id));
  if (new Set(ids).size !== ids.length || ids.length !== have.size || !ids.every((i) => have.has(i))) {
    throw ApiError.badRequest("فهرست باید دقیقاً شامل همهٔ آمارها، هرکدام یک بار باشد");
  }
  await prisma.$transaction(async (tx) => {
    for (let i = 0; i < ids.length; i++) await tx.schoolStatistic.update({ where: { id: ids[i] }, data: { sortOrder: i + 1 } });
  });
}
