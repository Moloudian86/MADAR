import { Router } from "express";
import { requirePermission } from "../../middlewares/auth";
import { asyncHandler } from "../../utils/asyncHandler";
import { sendSuccess } from "../../utils/response";
import { idParam } from "../../utils/validators";
import { adminListQuery, categoriesQuery, createVideoSchema, teacherListQuery, updateVideoSchema } from "./videoLibrary.schema";
import * as service from "./videoLibrary.service";

/**
 * Video library. Three routers, each mounted INSIDE a panel router that already did "logged in + right role":
 *   admin   -> /api/v1/panel/admin/video-library     (ADMIN, or STAFF with VIDEO_LIBRARY_*)
 *   teacher -> /api/v1/panel/teacher/video-library   (only his own videos, only his own classes / lessons)
 *   student -> /api/v1/panel/student/video-library   (only published videos of his own class)
 */

const admin: service.Scope = { kind: "admin" };

export const adminVideoLibraryRouter = Router();
const view = requirePermission("VIDEO_LIBRARY_VIEW");
adminVideoLibraryRouter.get("/video-library/options", view, asyncHandler(async (_req, res) => sendSuccess(res, await service.adminOptions())));
adminVideoLibraryRouter.get("/video-library/subject-categories", view, asyncHandler(async (req, res) => sendSuccess(res, await service.subjectCategories(admin, categoriesQuery.parse(req.query).classId))));
adminVideoLibraryRouter.get("/video-library", view, asyncHandler(async (req, res) => sendSuccess(res, await service.listAdmin(adminListQuery.parse(req.query)))));
adminVideoLibraryRouter.post("/video-library", requirePermission("VIDEO_LIBRARY_CREATE"), asyncHandler(async (req, res) =>
  sendSuccess(res, await service.create(admin, createVideoSchema.parse(req.body)), { status: 201, message: "فیلم ثبت شد" })));
adminVideoLibraryRouter.patch("/video-library/:id", requirePermission("VIDEO_LIBRARY_EDIT"), asyncHandler(async (req, res) =>
  sendSuccess(res, await service.update(admin, idParam.parse(req.params).id, updateVideoSchema.parse(req.body)), { message: "فیلم ذخیره شد" })));
adminVideoLibraryRouter.delete("/video-library/:id", requirePermission("VIDEO_LIBRARY_DELETE"), asyncHandler(async (req, res) => {
  await service.remove(admin, idParam.parse(req.params).id);
  sendSuccess(res, null, { message: "فیلم از کتابخانه حذف شد" });
}));

export function teacherVideoLibraryRouter(who: (userId: number) => Promise<number>) {
  const r = Router();
  const scope = async (userId: number): Promise<service.Scope> => ({ kind: "teacher", teacherId: await who(userId) });
  r.get("/video-library/subject-categories", asyncHandler(async (req, res) => sendSuccess(res, await service.subjectCategories(await scope(req.user!.id), categoriesQuery.parse(req.query).classId))));
  r.get("/video-library", asyncHandler(async (req, res) => sendSuccess(res, await service.listTeacher((await scope(req.user!.id) as { teacherId: number }).teacherId, teacherListQuery.parse(req.query)))));
  r.post("/video-library", asyncHandler(async (req, res) => sendSuccess(res, await service.create(await scope(req.user!.id), createVideoSchema.parse(req.body)), { status: 201, message: "فیلم ثبت و منتشر شد" })));
  r.patch("/video-library/:id", asyncHandler(async (req, res) => sendSuccess(res, await service.update(await scope(req.user!.id), idParam.parse(req.params).id, updateVideoSchema.parse(req.body)), { message: "فیلم ذخیره شد" })));
  r.delete("/video-library/:id", asyncHandler(async (req, res) => {
    await service.remove(await scope(req.user!.id), idParam.parse(req.params).id);
    sendSuccess(res, null, { message: "فیلم حذف شد" });
  }));
  return r;
}

export function studentVideoLibraryRouter(who: (userId: number) => Promise<number>) {
  const r = Router();
  r.get("/video-library/subject-categories", asyncHandler(async (req, res) => { const studentId = await who(req.user!.id); sendSuccess(res, await service.subjectCategories({ kind: "student", classId: await service.classOfStudent(studentId) })); }));
  r.get("/video-library", asyncHandler(async (req, res) => sendSuccess(res, await service.listForStudent(await who(req.user!.id)))));
  return r;
}
