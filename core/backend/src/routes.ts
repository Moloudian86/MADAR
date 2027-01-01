import { Router } from "express";
import { authRouter } from "./modules/auth/auth.routes";
import { contactRouter } from "./modules/contact/contact.routes";
import { enrollmentsRouter } from "./modules/enrollments/enrollments.routes";
import { eventsRouter } from "./modules/events/events.routes";
import { facilitiesRouter } from "./modules/facilities/facilities.routes";
import { galleryRouter } from "./modules/gallery/gallery.routes";
import { newsRouter } from "./modules/news/news.routes";
import { schoolInfoRouter } from "./modules/school-info/schoolInfo.routes";
import { brandRouter } from "./modules/school-info/brand.routes";
import { statisticsRouter } from "./modules/statistics/statistics.routes";
import { homepageRouter } from "./modules/homepage/homepage.routes";
import { asyncHandler } from "./utils/asyncHandler";
import { sendSuccess } from "./utils/response";
import { listPublic as listPublicTeachers } from "./modules/teachers/teachers.service";
import { teachersRouter } from "./modules/teachers/teachers.routes";
import { panelRouter } from "./modules/panel/panel.routes";
import { listPublic as listPublicGradeLevels } from "./modules/panel/gradeLevels.service";
import { uploadsRouter } from "./modules/uploads/uploads.routes";

/** The table of contents of the API. Every URL below starts with /api/v1 */
export const apiRouter = Router();

apiRouter.use("/auth", authRouter);
apiRouter.use("/school-info", schoolInfoRouter);
// Public: who this installation belongs to (product name + school name / logo). The website reads every displayed name from here.
apiRouter.use("/brand", brandRouter);
apiRouter.use("/statistics", statisticsRouter);
apiRouter.use("/homepage", homepageRouter);
apiRouter.use("/facilities", facilitiesRouter);
apiRouter.use("/teachers", teachersRouter);
// The public "کادر مدرسه" page: same list (only teachers with a visible profile; no account data).
apiRouter.get("/staff", asyncHandler(async (_req, res) => sendSuccess(res, await listPublicTeachers())));
apiRouter.use("/news", newsRouter);
apiRouter.use("/events", eventsRouter);
apiRouter.use("/gallery", galleryRouter);
// Public: the list of academic grades (names + order only). The enrollment form and the grade names in every panel read it.
apiRouter.get("/grade-levels", asyncHandler(async (_req, res) => sendSuccess(res, await listPublicGradeLevels())));
apiRouter.use("/enrollments", enrollmentsRouter);
apiRouter.use("/contact", contactRouter);
apiRouter.use("/uploads", uploadsRouter);

// Private areas for logged-in users (admin, teacher, student, parent): /api/v1/panel/...
apiRouter.use("/panel", panelRouter);
