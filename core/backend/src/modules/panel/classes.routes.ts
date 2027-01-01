import { Router } from "express";
import { requirePermission } from "../../middlewares/auth";
import { asyncHandler } from "../../utils/asyncHandler";
import { sendSuccess } from "../../utils/response";
import { idParam } from "../../utils/validators";
import { classListQuery, createClassSchema, moveStudentSchema, updateClassSchema } from "./classes.schema";
import * as service from "./classes.service";

/**
 * /api/v1/panel/admin/classes  and  /api/v1/panel/admin/students/:id/class
 * (the admin router already checked "logged in as ADMIN or STAFF").
 * Permissions: CLASSES_*. The list is also open to ENROLLMENTS_VIEW, because the enrollment approval needs
 * the classes for its "choose a class" box, and to EXAMS_VIEW (the exam form needs the classes).
 */
export const classesRouter = Router();

classesRouter.get(
  "/classes",
  requirePermission("CLASSES_VIEW", "STUDENTS_VIEW", "ENROLLMENTS_VIEW", "EXAMS_VIEW", "SCHEDULE_VIEW"),
  asyncHandler(async (req, res) => sendSuccess(res, await service.list(classListQuery.parse(req.query))))
);

classesRouter.get("/classes/teachers", requirePermission("CLASSES_CREATE", "CLASSES_EDIT"), asyncHandler(async (_req, res) => sendSuccess(res, await service.teacherOptions())));

classesRouter.post(
  "/classes",
  requirePermission("CLASSES_CREATE"),
  asyncHandler(async (req, res) => sendSuccess(res, await service.create(createClassSchema.parse(req.body)), { status: 201, message: "کلاس ایجاد شد" }))
);

classesRouter.get(
  "/classes/:id",
  requirePermission("CLASSES_VIEW"),
  asyncHandler(async (req, res) => sendSuccess(res, await service.getWithStudents(idParam.parse(req.params).id)))
);

classesRouter.patch(
  "/classes/:id",
  requirePermission("CLASSES_EDIT"),
  asyncHandler(async (req, res) => sendSuccess(res, await service.update(idParam.parse(req.params).id, updateClassSchema.parse(req.body)), { message: "کلاس ذخیره شد" }))
);

classesRouter.delete(
  "/classes/:id",
  requirePermission("CLASSES_DELETE"),
  asyncHandler(async (req, res) => {
    await service.remove(idParam.parse(req.params).id);
    sendSuccess(res, null, { message: "کلاس حذف شد" });
  })
);

classesRouter.patch(
  "/students/:id/class",
  requirePermission("CLASSES_EDIT"),
  asyncHandler(async (req, res) => {
    const { classId } = moveStudentSchema.parse(req.body);
    const student = await service.moveStudent(idParam.parse(req.params).id, classId);
    sendSuccess(res, student, { message: classId === null ? "دانش‌آموز از کلاس خارج شد" : "کلاس دانش‌آموز ثبت شد" });
  })
);
