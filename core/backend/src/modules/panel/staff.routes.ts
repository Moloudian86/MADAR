import { Router } from "express";
import { adminOnly, requirePermission } from "../../middlewares/auth";
import { asyncHandler } from "../../utils/asyncHandler";
import { sendSuccess } from "../../utils/response";
import { idParam } from "../../utils/validators";
import { createStaffSchema, permissionsSchema, statusSchema, teacherAccountSchema, updateStaffSchema } from "./staff.schema";
import * as service from "./staff.service";

/**
 * /api/v1/panel/admin/staff   (the admin router already checked "logged in as ADMIN or STAFF")
 * Each route needs its own STAFF_* permission. Giving permissions is the ADMIN's job only.
 */
export const staffRouter = Router();
staffRouter.get("/", requirePermission("STAFF_VIEW"), asyncHandler(async (_req, res) => sendSuccess(res, await service.list())));

staffRouter.post(
  "/",
  requirePermission("STAFF_CREATE"),
  asyncHandler(async (req, res) => {
    const result = await service.create(req.user!, createStaffSchema.parse(req.body));
    sendSuccess(res, result, { status: 201, message: "حساب کادر ایجاد شد. رمز موقت فقط همین یک بار نمایش داده می‌شود" });
  })
);

// A teacher of the public staff page that has no login yet.
staffRouter.post(
  "/teachers/:id/account",
  requirePermission("STAFF_CREATE"),
  asyncHandler(async (req, res) => {
    const { id } = idParam.parse(req.params);
    const result = await service.createTeacherAccount(id, ...((b) => [b.phone, b.nationalCode] as const)(teacherAccountSchema.parse(req.body)));
    sendSuccess(res, result, { status: 201, message: "حساب معلم ایجاد شد. رمز موقت فقط همین یک بار نمایش داده می‌شود" });
  })
);

staffRouter.patch(
  "/:id",
  requirePermission("STAFF_EDIT"),
  asyncHandler(async (req, res) => {
    const { id } = idParam.parse(req.params);
    sendSuccess(res, await service.update(req.user!, id, updateStaffSchema.parse(req.body)), { message: "اطلاعات ذخیره شد" });
  })
);

staffRouter.patch(
  "/:id/status",
  requirePermission("STAFF_EDIT"),
  asyncHandler(async (req, res) => {
    const { id } = idParam.parse(req.params);
    const { isActive } = statusSchema.parse(req.body);
    sendSuccess(res, await service.setActive(req.user!, id, isActive), { message: isActive ? "حساب فعال شد" : "حساب غیرفعال شد" });
  })
);

staffRouter.patch(
  "/:id/permissions",
  adminOnly, // only the ADMIN decides who may do what
  asyncHandler(async (req, res) => {
    const { id } = idParam.parse(req.params);
    sendSuccess(res, await service.setPermissions(req.user!, id, permissionsSchema.parse(req.body).permissions), { message: "دسترسی‌ها ذخیره شد" });
  })
);
