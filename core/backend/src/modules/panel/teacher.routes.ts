import { teacherVideoLibraryRouter } from "../video-library/videoLibrary.routes";
import { featureGuard, redactOverview } from "./featureGuard";
import { Router } from "express";
import { teacherOnly } from "../../middlewares/auth";
import { asyncHandler } from "../../utils/asyncHandler";
import { sendSuccess } from "../../utils/response";
import { idParam } from "../../utils/validators";
import {
  attendanceQuery, classIdParam, gradesQuery, saveAttendanceSchema, saveGradeSchema, saveGradesBatchSchema,
} from "./teacher.schema";
import { listForTeacher as examsForTeacher } from "./examManage.service";
import { teacherExamRouter } from "./examPanel.routes";
import { teacherHomeworkRouter } from "./homework.routes";
import * as service from "./teacher.service";
import { teacherOnlineSessionsRouter } from "../online-sessions/onlineSessions.routes";

export const teacherPanelRouter = Router();
teacherPanelRouter.use(teacherOnly);
teacherPanelRouter.use(featureGuard("TEACHER")); // a part the admin switched off for this role answers 403 here

// Small helper: every handler needs the id of the logged-in teacher.
const me = (userId: number) => service.getMyTeacherId(userId);

teacherPanelRouter.get("/classes", asyncHandler(async (req, res) => sendSuccess(res, await service.listMyClasses(await me(req.user!.id)))));

teacherPanelRouter.get("/exams", asyncHandler(async (req, res) => sendSuccess(res, await examsForTeacher(await me(req.user!.id)))));

teacherPanelRouter.get("/schedule", asyncHandler(async (req, res) => sendSuccess(res, await service.mySchedule(await me(req.user!.id)))));

teacherPanelRouter.get(
  "/classes/:classId/students",
  asyncHandler(async (req, res) => {
    const { classId } = classIdParam.parse(req.params);
    sendSuccess(res, await service.listClassStudents(await me(req.user!.id), classId));
  })
);

teacherPanelRouter.get(
  "/classes/:classId/attendance",
  asyncHandler(async (req, res) => {
    const { classId } = classIdParam.parse(req.params);
    const { date } = attendanceQuery.parse(req.query);
    sendSuccess(res, await service.getAttendance(await me(req.user!.id), classId, date));
  })
);

teacherPanelRouter.put(
  "/classes/:classId/attendance",
  asyncHandler(async (req, res) => {
    const { classId } = classIdParam.parse(req.params);
    const input = saveAttendanceSchema.parse(req.body);
    sendSuccess(res, await service.saveAttendance(await me(req.user!.id), classId, input), { message: "حضور و غیاب ثبت شد" });
  })
);

teacherPanelRouter.get(
  "/classes/:classId/grades",
  asyncHandler(async (req, res) => {
    const { classId } = classIdParam.parse(req.params);
    const { subjectId, term } = gradesQuery.parse(req.query);
    sendSuccess(res, await service.listGrades(await me(req.user!.id), classId, subjectId, term));
  })
);

teacherPanelRouter.put(
  "/grades",
  asyncHandler(async (req, res) => {
    sendSuccess(res, await service.saveGrade(await me(req.user!.id), saveGradeSchema.parse(req.body)), { message: "نمره ثبت شد" });
  })
);

// Many scores at once (the «ثبت نمرات» button): changed values only; score null = delete a saved hand-entered score
teacherPanelRouter.put(
  "/grades/batch",
  asyncHandler(async (req, res) => {
    sendSuccess(res, await service.saveGradesBatch(await me(req.user!.id), saveGradesBatchSchema.parse(req.body)), { message: "نمره‌ها ثبت شد" });
  })
);

// Homework (create / edit / delete, the teacher's attachment, the students' answers): see homework.routes.ts
teacherPanelRouter.use(teacherHomeworkRouter(me));
teacherPanelRouter.use(teacherVideoLibraryRouter(me));

// Exams (create / edit / delete, questions, the students' answer sheets): see examPanel.routes.ts
teacherPanelRouter.use(teacherExamRouter(me));

// Online classes of this teacher (see, enter, cancel, mark finished): see modules/online-sessions/
teacherPanelRouter.use(teacherOnlineSessionsRouter(me));
