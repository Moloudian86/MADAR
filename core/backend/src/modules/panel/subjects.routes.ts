import { Router } from "express";
import { requirePermission } from "../../middlewares/auth";
import { asyncHandler } from "../../utils/asyncHandler";
import { sendSuccess } from "../../utils/response";
import { idParam } from "../../utils/validators";
import { createSubjectSchema, updateSubjectSchema } from "./subjects.schema";
import * as service from "./subjects.service";

/**
 * /api/v1/panel/admin/subjects   (the admin router already checked "ADMIN or STAFF")
 * Changing subjects needs SUBJECTS_CREATE / SUBJECTS_EDIT. The READ list is also open to the people who must pick a subject
 * in a form (timetable = SCHEDULE_VIEW, exams = EXAMS_VIEW).
 */
export const subjectsRouter = Router();

subjectsRouter.get("/subjects", requirePermission("SUBJECTS_VIEW", "EXAMS_VIEW", "CLASSES_VIEW", "SCHEDULE_VIEW"), asyncHandler(async (_req, res) => sendSuccess(res, await service.list())));
subjectsRouter.post("/subjects", requirePermission("SUBJECTS_CREATE"), asyncHandler(async (req, res) => sendSuccess(res, await service.create(createSubjectSchema.parse(req.body)), { status: 201, message: "درس ایجاد شد" })));
subjectsRouter.patch("/subjects/:id", requirePermission("SUBJECTS_EDIT"), asyncHandler(async (req, res) => sendSuccess(res, await service.update(idParam.parse(req.params).id, updateSubjectSchema.parse(req.body)), { message: "درس ذخیره شد" })));
