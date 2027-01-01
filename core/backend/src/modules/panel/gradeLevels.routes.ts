import { Router } from "express";
import { z } from "zod";
import { requirePermission } from "../../middlewares/auth";
import { asyncHandler } from "../../utils/asyncHandler";
import { sendSuccess } from "../../utils/response";
import { idParam } from "../../utils/validators";
import * as service from "./gradeLevels.service";

const name = z.string().trim().min(1, "نام پایه را وارد کنید").max(60, "نام پایه خیلی طولانی است");
const createSchema = z.object({ name, isActive: z.boolean().default(true) }).strict();
const updateSchema = z
  .object({ name: name.optional(), sortOrder: z.number().int().min(0).max(100000).optional(), isActive: z.boolean().optional() })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "هیچ تغییری ارسال نشده است");
const orderSchema = z.object({ ids: z.array(z.number().int().positive()).min(1).max(500) }).strict();

/**
 * /api/v1/panel/admin/grade-levels  (the admin router already checked "logged in as ADMIN or STAFF").
 * Permissions follow the classes: CLASSES_CREATE / CLASSES_EDIT / CLASSES_DELETE. Reading is open to everybody who works with classes.
 */
export const gradeLevelsRouter = Router();

gradeLevelsRouter.get(
  "/grade-levels",
  requirePermission("CLASSES_VIEW", "STUDENTS_VIEW", "ENROLLMENTS_VIEW", "EXAMS_VIEW", "SCHEDULE_VIEW"),
  asyncHandler(async (_req, res) => sendSuccess(res, await service.listForAdmin()))
);
gradeLevelsRouter.post(
  "/grade-levels",
  requirePermission("CLASSES_CREATE"),
  asyncHandler(async (req, res) => sendSuccess(res, await service.create(createSchema.parse(req.body)), { status: 201, message: "پایه اضافه شد" }))
);
// registered BEFORE "/:id" so "order" is not taken for an id
gradeLevelsRouter.put(
  "/grade-levels/order",
  requirePermission("CLASSES_EDIT"),
  asyncHandler(async (req, res) => sendSuccess(res, await service.reorder(orderSchema.parse(req.body).ids), { message: "ترتیب پایه‌ها ذخیره شد" }))
);
gradeLevelsRouter.patch(
  "/grade-levels/:id",
  requirePermission("CLASSES_EDIT"),
  asyncHandler(async (req, res) => sendSuccess(res, await service.update(idParam.parse(req.params).id, updateSchema.parse(req.body)), { message: "پایه ذخیره شد" }))
);
gradeLevelsRouter.delete(
  "/grade-levels/:id",
  requirePermission("CLASSES_DELETE"),
  asyncHandler(async (req, res) => {
    await service.remove(idParam.parse(req.params).id);
    sendSuccess(res, null, { message: "پایه حذف شد" });
  })
);
