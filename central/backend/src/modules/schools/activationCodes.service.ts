import { z } from "zod";
import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";
import { codeStatus, generateActivationCode, hashActivationCode } from "../../utils/activationCode";
import { logActivity } from "../activity/activity.service";
import { findSchoolOr404 } from "./schools.service";

type Owner = { id: number; displayName: string };
export const DEFAULT_EXPIRY_DAYS = 14;
const MAX_EXPIRY_DAYS = 365;

export const createCodeSchema = z
  .object({ expiresInDays: z.number().int().min(1).max(MAX_EXPIRY_DAYS).optional(), expiresAt: z.string().datetime().optional() })
  .strict()
  .refine((v) => !(v.expiresInDays && v.expiresAt), "فقط یکی از expiresInDays یا expiresAt را بفرستید");

type CodeRow = { id: number; hint: string; expiresAt: Date; usedAt: Date | null; revokedAt: Date | null; createdAt: Date; createdBy: { displayName: string } | null };
/** The public shape of a code: NEVER includes the code itself or its hash. */
const codeDto = (c: CodeRow, now: Date = new Date()) => ({
  id: c.id, hint: c.hint, status: codeStatus(c, now), expiresAt: c.expiresAt, usedAt: c.usedAt, revokedAt: c.revokedAt, createdAt: c.createdAt, createdBy: c.createdBy?.displayName ?? null,
});

export async function listCodes(schoolId: number) {
  await findSchoolOr404(schoolId);
  const rows = await prisma.activationCode.findMany({ where: { schoolId }, include: { createdBy: { select: { displayName: true } } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
  return rows.map((r) => codeDto(r));
}

/**
 * Makes a new activation code for ONE school. The raw code is returned here and nowhere else (only its hash is stored).
 * A school can have only one usable code at a time: revoke the old one first.
 */
export async function createCode(owner: Owner, schoolId: number, input: unknown, now: Date = new Date()) {
  const v = createCodeSchema.parse(input ?? {});
  const school = await findSchoolOr404(schoolId);
  if (school.status === "INACTIVE") throw ApiError.conflict("برای مدرسهٔ غیرفعال نمی‌توان کد فعال‌سازی ساخت", "SCHOOL_INACTIVE");
  const expiresAt = v.expiresAt ? new Date(v.expiresAt) : new Date(now.getTime() + (v.expiresInDays ?? DEFAULT_EXPIRY_DAYS) * 86_400_000);
  if (expiresAt <= now) throw ApiError.badRequest("تاریخ انقضا باید در آینده باشد");
  if (expiresAt.getTime() - now.getTime() > MAX_EXPIRY_DAYS * 86_400_000) throw ApiError.badRequest(`تاریخ انقضا حداکثر ${MAX_EXPIRY_DAYS} روز بعد می‌تواند باشد`);

  const { code, hint } = generateActivationCode();
  const row = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM schools WHERE id = ${schoolId} FOR UPDATE`; // two owners clicking at once cannot both create a code
    const open = await tx.activationCode.findMany({ where: { schoolId, usedAt: null, revokedAt: null, expiresAt: { gt: now } }, select: { id: true } });
    if (open.length) throw ApiError.conflict("این مدرسه یک کد فعال‌سازی معتبر دارد. ابتدا آن را لغو کنید", "ACTIVE_CODE_EXISTS");
    const created = await tx.activationCode.create({ data: { schoolId, codeHash: hashActivationCode(code), hint, expiresAt, createdById: owner.id }, include: { createdBy: { select: { displayName: true } } } });
    await logActivity(tx, { owner, action: "ACTIVATION_CODE_CREATED", schoolId, summary: `کد فعال‌سازی برای مدرسهٔ «${school.name}» ساخته شد (…${hint})`, details: { codeId: created.id, hint, expiresAt } });
    return created;
  });
  return { code, ...codeDto(row, now) }; // `code` is shown ONCE, here
}

export async function revokeCode(owner: Owner, codeId: number, now: Date = new Date()) {
  const c = await prisma.activationCode.findUnique({ where: { id: codeId }, include: { school: true, createdBy: { select: { displayName: true } } } });
  if (!c) throw ApiError.notFound("کد فعال‌سازی پیدا نشد");
  if (c.usedAt) throw ApiError.conflict("این کد قبلاً استفاده شده و قابل لغو نیست", "CODE_USED");
  if (c.revokedAt) throw ApiError.conflict("این کد قبلاً لغو شده است", "CODE_REVOKED");
  return prisma.$transaction(async (tx) => {
    const r = await tx.activationCode.update({ where: { id: codeId }, data: { revokedAt: now }, include: { createdBy: { select: { displayName: true } } } });
    await logActivity(tx, { owner, action: "ACTIVATION_CODE_REVOKED", schoolId: c.schoolId, summary: `کد فعال‌سازی مدرسهٔ «${c.school.name}» لغو شد (…${c.hint})`, details: { codeId, hint: c.hint } });
    return codeDto(r, now);
  });
}
