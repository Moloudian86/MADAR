import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../config/prisma";
import { adminOnly } from "../../middlewares/auth";
import { ApiError } from "../../utils/ApiError";
import { asyncHandler } from "../../utils/asyncHandler";
import { sendSuccess } from "../../utils/response";
import { imageUrlSchema } from "../../utils/validators";
import { rejectOwnerControlledFields } from "../../middlewares/ownerControlled";
import { SCHOOL_INFO_OWNER_FIELDS } from "../../config/settingsOwnership";

export const schoolInfoRouter = Router();

/**
 * What the school's main admin may edit (day-to-day information). The identity of the school (name, short name, type, logo) belongs to the
 * product owner and is NOT here: see config/settingsOwnership.ts and modules/owner/.
 */
const updateSchema = z
  .object({
    slogan: z.string().trim().min(2).max(255),
    shortIntro: z.string().trim().min(10).max(3000),
    about: z.string().trim().min(10).max(10000),
    philosophy: z.string().trim().min(10).max(10000),
    address: z.string().trim().min(5).max(500),
    phone: z.string().trim().min(5).max(50),
    email: z.string().trim().toLowerCase().email().max(191),
    workingHours: z.string().trim().min(2).max(255),
    latitude: z.coerce.number().min(-90).max(90).nullish(),
    longitude: z.coerce.number().min(-180).max(180).nullish(),
    heroImageUrl: imageUrlSchema.nullish(),
    aboutImageUrl: imageUrlSchema.nullish(),
  })
  .partial();

// The school has exactly one "info" row.
schoolInfoRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const info = await prisma.schoolInfo.findFirst({ orderBy: { id: "asc" } });
    if (!info) throw ApiError.notFound("اطلاعات مدرسه هنوز ثبت نشده است");
    sendSuccess(res, info);
  })
);

schoolInfoRouter.put(
  "/",
  adminOnly,
  asyncHandler(async (req, res) => {
    const info = await prisma.schoolInfo.findFirst({ orderBy: { id: "asc" } });
    if (!info) throw ApiError.notFound("اطلاعات مدرسه هنوز ثبت نشده است");
    rejectOwnerControlledFields(req.body, SCHOOL_INFO_OWNER_FIELDS); // name / shortName / schoolType / logoUrl / primaryColor / accentColor: owner only (403)
    const data = updateSchema.parse(req.body);
    const updated = await prisma.schoolInfo.update({ where: { id: info.id }, data });
    sendSuccess(res, updated, { message: "اطلاعات مدرسه ویرایش شد" });
  })
);
