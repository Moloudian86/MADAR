import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { sendSuccess } from "../../utils/response";
import { ApiError } from "../../utils/ApiError";
import { idParam } from "../../utils/validators";
import { receiveFile, sendStored, storedOf } from "./homework.files";
import { createQuestionSchema, examQuestionParams, examStudentParams, reorderSchema, submitAnswersSchema, teacherCreateExamSchema, teacherUpdateExamSchema, updateQuestionSchema } from "./examManage.schema";
import * as manage from "./examManage.service";
import * as take from "./examTake.service";

/**
 * Exam routes for teachers and students (admin timetable: exams.routes.ts; parents: parent.routes.ts).
 * Both routers are mounted INSIDE a panel router that already did the login + role check; `who` finds the teacher / student row
 * of the logged-in user (never from the URL).
 */

export function teacherExamRouter(who: (userId: number) => Promise<number>) {
  const r = Router();
  // GET /exams (the list) lives in teacher.routes.ts; it is built by manage.listForTeacher.
  r.post("/exams", asyncHandler(async (req, res) => sendSuccess(res, await manage.create(await who(req.user!.id), teacherCreateExamSchema.parse(req.body)), { status: 201, message: "آزمون ثبت شد" })));
  r.get("/exams/:id", asyncHandler(async (req, res) => sendSuccess(res, await manage.detail(await who(req.user!.id), idParam.parse(req.params).id))));
  r.patch("/exams/:id", asyncHandler(async (req, res) => sendSuccess(res, await manage.update(await who(req.user!.id), idParam.parse(req.params).id, teacherUpdateExamSchema.parse(req.body)), { message: "آزمون ذخیره شد" })));
  r.delete("/exams/:id", asyncHandler(async (req, res) => {
    await manage.remove(await who(req.user!.id), idParam.parse(req.params).id);
    sendSuccess(res, null, { message: "آزمون حذف شد" });
  }));
  r.post("/exams/:id/questions", asyncHandler(async (req, res) => sendSuccess(res, await manage.addQuestion(await who(req.user!.id), idParam.parse(req.params).id, createQuestionSchema.parse(req.body)), { status: 201, message: "سؤال ثبت شد" })));
  r.put("/exams/:id/questions-order", asyncHandler(async (req, res) => sendSuccess(res, await manage.reorderQuestions(await who(req.user!.id), idParam.parse(req.params).id, reorderSchema.parse(req.body).ids), { message: "ترتیب سؤال‌ها ذخیره شد" })));
  r.patch("/exams/:id/questions/:qid", asyncHandler(async (req, res) => {
    const p = examQuestionParams.parse(req.params);
    sendSuccess(res, await manage.updateQuestion(await who(req.user!.id), p.id, p.qid, updateQuestionSchema.parse(req.body)), { message: "سؤال ذخیره شد" });
  }));
  r.delete("/exams/:id/questions/:qid", asyncHandler(async (req, res) => {
    const p = examQuestionParams.parse(req.params);
    await manage.removeQuestion(await who(req.user!.id), p.id, p.qid);
    sendSuccess(res, null, { message: "سؤال حذف شد" });
  }));
  r.get("/exams/:id/submissions", asyncHandler(async (req, res) => sendSuccess(res, await manage.submissionsOf(await who(req.user!.id), idParam.parse(req.params).id))));
  r.get("/exams/:id/submissions/:studentId", asyncHandler(async (req, res) => {
    const p = examStudentParams.parse(req.params);
    sendSuccess(res, await manage.studentResult(await who(req.user!.id), p.id, p.studentId));
  }));
  r.get("/exams/:id/submissions/:studentId/file", asyncHandler(async (req, res) => {
    const p = examStudentParams.parse(req.params);
    const f = await manage.fileOfOwned(await who(req.user!.id), p.id, p.studentId);
    sendStored(res, f.stored, f.name, f.mime);
  }));
  return r;
}

export function studentExamRouter(who: (userId: number) => Promise<number>) {
  const r = Router();
  r.get("/exams/:id", asyncHandler(async (req, res) => sendSuccess(res, await take.detailFor("student", await who(req.user!.id), idParam.parse(req.params).id))));
  r.post("/exams/:id/submit", asyncHandler(async (req, res) => {
    const studentId = await who(req.user!.id);
    sendSuccess(res, await take.submitChoices(studentId, idParam.parse(req.params).id, submitAnswersSchema.parse(req.body ?? {}).answers), { message: "پاسخ‌های آزمون ثبت شد" });
  }));
  r.put("/exams/:id/file", receiveFile("file"), asyncHandler(async (req, res) => {
    const studentId = await who(req.user!.id);
    const file = storedOf(req);
    if (!file) throw ApiError.badRequest("فایل پاسخ (PDF یا تصویر) را انتخاب کنید");
    sendSuccess(res, await take.submitFile(studentId, idParam.parse(req.params).id, file), { message: "فایل پاسخ ثبت شد" });
  }));
  r.get("/exams/:id/file", asyncHandler(async (req, res) => {
    const f = await take.ownFile(await who(req.user!.id), idParam.parse(req.params).id);
    sendStored(res, f.stored, f.name, f.mime);
  }));
  return r;
}
