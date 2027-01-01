import { Router } from "express";
import { requirePermission } from "../../middlewares/auth";
import { asyncHandler } from "../../utils/asyncHandler";
import { sendSuccess } from "../../utils/response";
import { idParam } from "../../utils/validators";
import { createExamSchema, listExamsQuery, updateExamSchema } from "./exams.schema";
import * as service from "./exams.service";

/** /api/v1/panel/admin/exams  (permissions EXAMS_*, checked on every route). */
export const examsRouter = Router();
const view = requirePermission("EXAMS_VIEW");
const create = requirePermission("EXAMS_CREATE");
const edit = requirePermission("EXAMS_EDIT");
const remove = requirePermission("EXAMS_DELETE");

examsRouter.get("/exams", view, asyncHandler(async (req, res) => sendSuccess(res, await service.list(listExamsQuery.parse(req.query)))));
examsRouter.post("/exams", create, asyncHandler(async (req, res) => sendSuccess(res, await service.create(createExamSchema.parse(req.body)), { status: 201, message: "امتحان ثبت شد" })));
examsRouter.patch("/exams/:id", edit, asyncHandler(async (req, res) => sendSuccess(res, await service.update(idParam.parse(req.params).id, updateExamSchema.parse(req.body)), { message: "امتحان ذخیره شد" })));
examsRouter.delete(
  "/exams/:id",
  remove,
  asyncHandler(async (req, res) => {
    await service.remove(idParam.parse(req.params).id);
    sendSuccess(res, null, { message: "امتحان حذف شد" });
  })
);
