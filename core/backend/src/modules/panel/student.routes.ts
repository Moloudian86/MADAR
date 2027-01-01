import { studentVideoLibraryRouter } from "../video-library/videoLibrary.routes";
import { featureGuard, redactOverview } from "./featureGuard";
import { Router } from "express";
import { prisma } from "../../config/prisma";
import { studentOnly } from "../../middlewares/auth";
import { ApiError } from "../../utils/ApiError";
import { asyncHandler } from "../../utils/asyncHandler";
import { sendSuccess } from "../../utils/response";
import { studentExamRouter } from "./examPanel.routes";
import { studentHomeworkRouter } from "./homework.routes";
import { getStudentOverview } from "./studentOverview.service";
import { studentOnlineSessionsRouter } from "../online-sessions/onlineSessions.routes";

export const studentPanelRouter = Router();
studentPanelRouter.use(studentOnly);
studentPanelRouter.use(featureGuard("STUDENT")); // a part the admin switched off for this role answers 403 here

// A student can only ever see HIS OWN data: the student row is found from the logged-in user, never from the URL.
studentPanelRouter.get(
  "/overview",
  asyncHandler(async (req, res) => {
    const me = await prisma.student.findUnique({ where: { userId: req.user!.id }, select: { id: true } });
    if (!me) throw ApiError.notFound("پروندهٔ دانش‌آموزی برای این حساب ثبت نشده است");
    sendSuccess(res, await redactOverview("STUDENT", await getStudentOverview(me.id)));
  })
);

// Homework detail, sending the answer, downloading files. The student row comes from the login, never from the URL.
async function myStudentId(userId: number) {
  const me = await prisma.student.findUnique({ where: { userId }, select: { id: true } });
  if (!me) throw ApiError.notFound("پروندهٔ دانش‌آموزی برای این حساب ثبت نشده است");
  return me.id;
}
studentPanelRouter.use(studentHomeworkRouter(myStudentId));

// Exams: open one, send the answers (test) or the answer file (descriptive), see the own result. See examPanel.routes.ts
studentPanelRouter.use(studentExamRouter(myStudentId));

// Online classes of the student's own class (see, enter in the allowed time): see modules/online-sessions/
studentPanelRouter.use(studentOnlineSessionsRouter(myStudentId));

// Recorded lessons (Aparat) of the student's own class: see modules/video-library/
studentPanelRouter.use(studentVideoLibraryRouter(myStudentId));
