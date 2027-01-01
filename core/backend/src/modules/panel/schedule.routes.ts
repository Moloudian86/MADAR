import { Router } from "express";
import { requirePermission } from "../../middlewares/auth";
import { asyncHandler } from "../../utils/asyncHandler";
import { sendSuccess } from "../../utils/response";
import { idParam } from "../../utils/validators";
import { createSessionSchema, updateSessionSchema } from "./schedule.schema";
import * as service from "./schedule.service";

/**
 * Weekly timetable of the classes, under /api/v1/panel/admin (the admin router already checked "ADMIN or STAFF").
 * Permissions: SCHEDULE_VIEW / SCHEDULE_EDIT / SCHEDULE_DELETE, checked here on every route.
 */
export const scheduleRouter = Router();
const view = requirePermission("SCHEDULE_VIEW");
const edit = requirePermission("SCHEDULE_EDIT");
const remove = requirePermission("SCHEDULE_DELETE");

scheduleRouter.get("/schedule/subjects", view, asyncHandler(async (_req, res) => sendSuccess(res, await service.subjects())));
scheduleRouter.get("/classes/:id/schedule", view, asyncHandler(async (req, res) => sendSuccess(res, await service.classSchedule(idParam.parse(req.params).id))));
scheduleRouter.post(
  "/classes/:id/schedule",
  edit,
  asyncHandler(async (req, res) => sendSuccess(res, await service.createSession(idParam.parse(req.params).id, createSessionSchema.parse(req.body)), { status: 201, message: "جلسه به برنامه اضافه شد" }))
);
scheduleRouter.patch(
  "/schedule/:id",
  edit,
  asyncHandler(async (req, res) => sendSuccess(res, await service.updateSession(idParam.parse(req.params).id, updateSessionSchema.parse(req.body)), { message: "جلسه ذخیره شد" }))
);
scheduleRouter.delete(
  "/schedule/:id",
  remove,
  asyncHandler(async (req, res) => {
    await service.deleteSession(idParam.parse(req.params).id);
    sendSuccess(res, null, { message: "جلسه حذف شد" });
  })
);
