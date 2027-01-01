import { Router } from "express";
import { featureGuard, redactOverview } from "./featureGuard";
import { prisma } from "../../config/prisma";
import { parentOnly } from "../../middlewares/auth";
import { ApiError } from "../../utils/ApiError";
import { asyncHandler } from "../../utils/asyncHandler";
import { sendSuccess } from "../../utils/response";
import { idParam } from "../../utils/validators";
import * as examTake from "./examTake.service";
import { sendStored } from "./homework.files";
import { attachmentForStudent } from "./homework.service";
import { getStudentOverview } from "./studentOverview.service";
import * as onlineService from "../online-sessions/onlineSessions.service";
import { listOnlineSessionsQuery } from "../online-sessions/onlineSessions.schema";
import * as videoService from "../video-library/videoLibrary.service";

export const parentPanelRouter = Router();
parentPanelRouter.use(parentOnly);
parentPanelRouter.use(featureGuard("PARENT")); // a part the admin switched off for this role answers 403 here

async function myParentId(userId: number) {
  const parent = await prisma.parent.findUnique({ where: { userId }, select: { id: true } });
  if (!parent) throw ApiError.notFound("پروندهٔ والد برای این حساب ثبت نشده است");
  return parent.id;
}

parentPanelRouter.get(
  "/children",
  asyncHandler(async (req, res) => {
    const parentId = await myParentId(req.user!.id);
    const links = await prisma.parentStudent.findMany({
      where: { parentId },
      include: { student: { include: { class: { select: { name: true } } } } },
    });
    sendSuccess(
      res,
      links.map((l) => ({
        id: l.student.id,
        firstName: l.student.firstName,
        lastName: l.student.lastName,
        gradeLevel: l.student.gradeLevel,
        className: l.student.class?.name ?? null,
        relationship: l.relationship,
      }))
    );
  })
);

// The URL contains the child id, so we MUST check that this child really belongs to this parent.
parentPanelRouter.get(
  "/children/:id/overview",
  asyncHandler(async (req, res) => {
    const parentId = await myParentId(req.user!.id);
    const { id: studentId } = idParam.parse(req.params);
    const link = await prisma.parentStudent.findUnique({ where: { parentId_studentId: { parentId, studentId } } });
    if (!link) throw ApiError.forbidden("این دانش‌آموز فرزند شما نیست");
    sendSuccess(res, await redactOverview("PARENT", await getStudentOverview(studentId)));
  })
);

// A parent may download the teacher's attachment of a homework of HIS child's class (read only: parents cannot send answers).
parentPanelRouter.get(
  "/children/:id/homeworks/:homeworkId/attachment",
  asyncHandler(async (req, res) => {
    const parentId = await myParentId(req.user!.id);
    const { id: studentId } = idParam.parse(req.params);
    const { id: homeworkId } = idParam.parse({ id: req.params.homeworkId });
    const link = await prisma.parentStudent.findUnique({ where: { parentId_studentId: { parentId, studentId } } });
    if (!link) throw ApiError.forbidden("این دانش‌آموز فرزند شما نیست");
    const f = await attachmentForStudent(studentId, homeworkId);
    sendStored(res, f.stored, f.name, f.mime);
  })
);

async function ownChild(userId: number, childParam: unknown) {
  const parentId = await myParentId(userId);
  const { id: studentId } = idParam.parse({ id: childParam });
  const link = await prisma.parentStudent.findUnique({ where: { parentId_studentId: { parentId, studentId } } });
  if (!link) throw ApiError.forbidden("این دانش‌آموز فرزند شما نیست");
  return studentId;
}

// Exams of the child (read only): the exam and, after the child sent it, the result. Questions are never shown before that.
parentPanelRouter.get(
  "/children/:id/exams/:examId",
  asyncHandler(async (req, res) => {
    const studentId = await ownChild(req.user!.id, req.params.id);
    sendSuccess(res, await examTake.detailFor("parent", studentId, idParam.parse({ id: req.params.examId }).id));
  })
);

parentPanelRouter.get(
  "/children/:id/exams/:examId/file",
  asyncHandler(async (req, res) => {
    const studentId = await ownChild(req.user!.id, req.params.id);
    const f = await examTake.ownFile(studentId, idParam.parse({ id: req.params.examId }).id);
    sendStored(res, f.stored, f.name, f.mime);
  })
);

// ---------------------------------------------------------------------------
// A parent sees the online classes and the recorded videos of HIS OWN child's class (read only: a parent cannot enter a class or change anything).
// The child id is in the URL, so every request first checks that this child really belongs to this parent; the class itself is read from
// the child's row, never from the request.
// ---------------------------------------------------------------------------
async function myChild(req: { user?: { id: number }; params: unknown }) {
  const parentId = await myParentId(req.user!.id);
  const { id: studentId } = idParam.parse(req.params);
  const link = await prisma.parentStudent.findUnique({ where: { parentId_studentId: { parentId, studentId } } });
  if (!link) throw ApiError.forbidden("این دانش‌آموز فرزند شما نیست");
  const child = await prisma.student.findUnique({ where: { id: studentId }, select: { classId: true } });
  return { studentId, classId: child?.classId ?? null };
}

parentPanelRouter.get(
  "/children/:id/online-sessions/subject-categories",
  asyncHandler(async (req, res) => {
    const c = await myChild(req);
    sendSuccess(res, await onlineService.subjectCategories({ kind: "student", classId: c.classId, studentId: c.studentId }));
  })
);
parentPanelRouter.get(
  "/children/:id/online-sessions",
  asyncHandler(async (req, res) => {
    const c = await myChild(req);
    const { items, meta } = await onlineService.list({ kind: "student", classId: c.classId, studentId: c.studentId }, listOnlineSessionsQuery.parse(req.query));
    sendSuccess(res, items, { meta });
  })
);
parentPanelRouter.get(
  "/children/:id/video-library/subject-categories",
  asyncHandler(async (req, res) => {
    const c = await myChild(req);
    sendSuccess(res, await videoService.subjectCategories({ kind: "student", classId: c.classId }));
  })
);
parentPanelRouter.get(
  "/children/:id/video-library",
  asyncHandler(async (req, res) => {
    const c = await myChild(req);
    sendSuccess(res, await videoService.listForStudent(c.studentId));
  })
);
