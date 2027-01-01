import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { sendSuccess } from "../../utils/response";
import { ApiError } from "../../utils/ApiError";
import { idParam } from "../../utils/validators";
import { receiveFile, sendStored, storedOf } from "./homework.files";
import { createHomeworkSchema, homeworkStudentParams, submissionFieldsSchema, updateHomeworkSchema } from "./homework.schema";
import * as service from "./homework.service";

/**
 * Homework routes. Three routers; each is mounted INSIDE a panel router that already did the login + role check
 * (teacherOnly / studentOnly / parentOnly), so strangers never reach the file receiving code.
 * `who` finds the teacher / student row of the logged-in user (never from the URL).
 */

export function teacherHomeworkRouter(who: (userId: number) => Promise<number>) {
  const r = Router();
  r.get("/homeworks", asyncHandler(async (req, res) => sendSuccess(res, await service.listForTeacher(await who(req.user!.id)))));
  r.post("/homeworks", asyncHandler(async (req, res) => sendSuccess(res, await service.create(await who(req.user!.id), createHomeworkSchema.parse(req.body)), { status: 201, message: "تکلیف ثبت شد" })));
  r.patch("/homeworks/:id", asyncHandler(async (req, res) => sendSuccess(res, await service.update(await who(req.user!.id), idParam.parse(req.params).id, updateHomeworkSchema.parse(req.body)), { message: "تکلیف ذخیره شد" })));
  r.delete("/homeworks/:id", asyncHandler(async (req, res) => {
    await service.remove(await who(req.user!.id), idParam.parse(req.params).id);
    sendSuccess(res, null, { message: "تکلیف حذف شد" });
  }));
  // attachment of the teacher: upload (multipart field "file"), remove, download
  r.put("/homeworks/:id/attachment", receiveFile("file"), asyncHandler(async (req, res) => {
    const file = storedOf(req);
    if (!file) throw ApiError.badRequest("فایلی ارسال نشد");
    sendSuccess(res, await service.setAttachment(await who(req.user!.id), idParam.parse(req.params).id, file), { message: "فایل پیوست ذخیره شد" });
  }));
  r.delete("/homeworks/:id/attachment", asyncHandler(async (req, res) => {
    await service.clearAttachment(await who(req.user!.id), idParam.parse(req.params).id);
    sendSuccess(res, null, { message: "فایل پیوست حذف شد" });
  }));
  r.get("/homeworks/:id/attachment", asyncHandler(async (req, res) => {
    const f = await service.attachmentOfOwned(await who(req.user!.id), idParam.parse(req.params).id);
    sendStored(res, f.stored, f.name, f.mime);
  }));
  r.get("/homeworks/:id/submissions", asyncHandler(async (req, res) => sendSuccess(res, await service.submissionsOf(await who(req.user!.id), idParam.parse(req.params).id))));
  r.get("/homeworks/:id/submissions/:studentId/file", asyncHandler(async (req, res) => {
    const p = homeworkStudentParams.parse(req.params);
    const f = await service.submissionFileOfOwned(await who(req.user!.id), p.id, p.studentId);
    sendStored(res, f.stored, f.name, f.mime);
  }));
  return r;
}

export function studentHomeworkRouter(who: (userId: number) => Promise<number>) {
  const r = Router();
  r.get("/homeworks/:id", asyncHandler(async (req, res) => sendSuccess(res, await service.detailForStudent(await who(req.user!.id), idParam.parse(req.params).id))));
  r.put("/homeworks/:id/submission", receiveFile("file"), asyncHandler(async (req, res) => {
    const studentId = await who(req.user!.id);
    sendSuccess(res, await service.submit(studentId, idParam.parse(req.params).id, submissionFieldsSchema.parse(req.body ?? {}), storedOf(req)), { message: "پاسخ ثبت شد" });
  }));
  r.delete("/homeworks/:id/submission", asyncHandler(async (req, res) => {
    await service.removeSubmission(await who(req.user!.id), idParam.parse(req.params).id);
    sendSuccess(res, null, { message: "پاسخ حذف شد" });
  }));
  r.get("/homeworks/:id/attachment", asyncHandler(async (req, res) => {
    const f = await service.attachmentForStudent(await who(req.user!.id), idParam.parse(req.params).id);
    sendStored(res, f.stored, f.name, f.mime);
  }));
  r.get("/homeworks/:id/submission/file", asyncHandler(async (req, res) => {
    const f = await service.ownSubmissionFile(await who(req.user!.id), idParam.parse(req.params).id);
    sendStored(res, f.stored, f.name, f.mime);
  }));
  return r;
}
