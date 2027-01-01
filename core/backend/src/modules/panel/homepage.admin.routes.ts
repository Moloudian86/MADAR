import { Router } from "express";
import { requirePermission } from "../../middlewares/auth";
import { asyncHandler } from "../../utils/asyncHandler";
import { sendSuccess } from "../../utils/response";
import { idParam } from "../../utils/validators";
import * as service from "../homepage/homepage.service";
import { createStatSchema, heroImageSchema, reorderSchema, updateStatSchema } from "./homepage.schema";

/**
 * /api/v1/panel/admin/homepage   (the admin router already checked "logged in as ADMIN or STAFF")
 * Picture and statistics have SEPARATE permissions; HOMEPAGE_EDIT opens both. ADMIN always passes.
 * Giving any HOMEPAGE_* action also gives HOMEPAGE_VIEW (utils/permissions.ts -> withImplied).
 */
export const homepageAdminRouter = Router();

const canEditImage = requirePermission("HOMEPAGE_IMAGE_EDIT", "HOMEPAGE_EDIT");
const canEditStats = requirePermission("HOMEPAGE_STATS_EDIT", "HOMEPAGE_EDIT");

homepageAdminRouter.get(
  "/",
  requirePermission("HOMEPAGE_VIEW"),
  asyncHandler(async (req, res) => {
    const granted = req.user!.permissions;
    const any = (...p: string[]) => p.some((x) => (granted as string[]).includes(x));
    sendSuccess(res, {
      ...(await service.adminHomepage()),
      can: { editImage: any("HOMEPAGE_IMAGE_EDIT", "HOMEPAGE_EDIT"), editStats: any("HOMEPAGE_STATS_EDIT", "HOMEPAGE_EDIT") },
    });
  })
);

// ----- hero picture -----
// 1) upload the file with POST /uploads (field "image") 2) send the returned address here.
homepageAdminRouter.put(
  "/image",
  canEditImage,
  asyncHandler(async (req, res) => {
    sendSuccess(res, await service.setHeroImage(heroImageSchema.parse(req.body).imageUrl), { message: "تصویر صفحه اصلی تغییر کرد" });
  })
);
homepageAdminRouter.delete(
  "/image",
  canEditImage,
  asyncHandler(async (_req, res) => {
    sendSuccess(res, await service.setHeroImage(null), { message: "تصویر پیش‌فرض بازگردانده شد" });
  })
);

// ----- statistics -----
homepageAdminRouter.put(
  "/stats/order",
  canEditStats,
  asyncHandler(async (req, res) => {
    await service.reorderStats(reorderSchema.parse(req.body).ids);
    sendSuccess(res, (await service.adminHomepage()).stats, { message: "ترتیب آمارها ذخیره شد" });
  })
);
homepageAdminRouter.post(
  "/stats",
  canEditStats,
  asyncHandler(async (req, res) => sendSuccess(res, await service.createStat(createStatSchema.parse(req.body)), { status: 201, message: "آمار اضافه شد" }))
);
homepageAdminRouter.patch(
  "/stats/:id",
  canEditStats,
  asyncHandler(async (req, res) => {
    const { id } = idParam.parse(req.params);
    sendSuccess(res, await service.updateStat(id, updateStatSchema.parse(req.body)), { message: "آمار ذخیره شد" });
  })
);
homepageAdminRouter.delete(
  "/stats/:id",
  canEditStats,
  asyncHandler(async (req, res) => {
    const { id } = idParam.parse(req.params);
    await service.deleteStat(id);
    sendSuccess(res, null, { message: "آمار حذف شد" });
  })
);
