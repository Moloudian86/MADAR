import { adminVideoLibraryRouter } from "../video-library/videoLibrary.routes";
import { Request, Response, Router } from "express";
import { prisma } from "../../config/prisma";
import { adminAreaOnly } from "../../middlewares/auth";
import { asyncHandler } from "../../utils/asyncHandler";
import { hasPermission, Permission, PERMISSION_GROUPS } from "../../utils/permissions";
import { sendSuccess } from "../../utils/response";
import { directoryRouter } from "./directory.routes";
import { classesRouter } from "./classes.routes";
import { gradeLevelsRouter } from "./gradeLevels.routes";
import { scheduleRouter } from "./schedule.routes";
import { subjectsRouter } from "./subjects.routes";
import { featureSettingsAdminRouter } from "./featureSettings.routes";
import { examsRouter } from "./exams.routes";
import { staffRouter } from "./staff.routes";
import { homepageAdminRouter } from "./homepage.admin.routes";
import { adminOnlineSessionsRouter } from "../online-sessions/onlineSessions.routes";

export const adminPanelRouter = Router();
// ADMIN and STAFF may enter. What each of them may do is checked again on every route below.
adminPanelRouter.use(adminAreaOnly);

/**
 * Numbers for the dashboard cards, all read from the database.
 * A number is sent only when the user may see that area; otherwise it is null (the website hides the card).
 * News and events are managed by the ADMIN only.
 */
adminPanelRouter.get(
  "/stats",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const can = (p: Permission) => hasPermission(user.permissions, p);
    const when = <T>(allowed: boolean, query: () => Promise<T>): Promise<T | null> => (allowed ? query() : Promise.resolve(null));
    const today = new Date(new Date().toISOString().slice(0, 10));

    const [pendingEnrollments, totalEnrollments, unreadMessages, students, parents, teachers, staffAccounts, publishedNews, draftNews, upcomingEvents, staffMembers] =
      await Promise.all([
        when(can("ENROLLMENTS_VIEW"), () => prisma.enrollment.count({ where: { status: "PENDING" } })),
        when(can("ENROLLMENTS_VIEW"), () => prisma.enrollment.count()),
        when(can("MESSAGES_VIEW"), () => prisma.contactMessage.count({ where: { isRead: false } })),
        when(can("STUDENTS_VIEW"), () => prisma.student.count({ where: { isActive: true } })),
        when(can("PARENTS_VIEW"), () => prisma.parent.count()),
        when(can("STAFF_VIEW"), () => prisma.teacher.count({ where: { isActive: true } })),
        when(can("STAFF_VIEW"), () => prisma.user.count({ where: { role: { in: ["STAFF", "TEACHER"] }, isActive: true } })),
        when(can("NEWS_VIEW"), () => prisma.news.count({ where: { status: "PUBLISHED" } })),
        when(can("NEWS_VIEW"), () => prisma.news.count({ where: { status: "DRAFT" } })),
        when(can("EVENTS_EDIT"), () => prisma.event.count({ where: { eventDate: { gte: today } } })),
        when(can("STAFF_VIEW"), () => prisma.user.count({ where: { role: "STAFF", isActive: true } })),
      ]);
    sendSuccess(res, { pendingEnrollments, totalEnrollments, unreadMessages, students, parents, teachers, staffAccounts, publishedNews, draftNews, upcomingEvents, staffMembers });
  })
);

// Classes (list for the enrollment approval too) and moving students between classes.
adminPanelRouter.use(classesRouter);
adminPanelRouter.use(gradeLevelsRouter); // dynamic academic grades
adminPanelRouter.use(scheduleRouter);
adminPanelRouter.use(subjectsRouter);
adminPanelRouter.use(examsRouter);
// Online classes (separate from the weekly timetable): see modules/online-sessions/. Permissions: ONLINE_SESSIONS_*
adminPanelRouter.use(adminOnlineSessionsRouter);
// Video library (recorded lessons hosted on Aparat): see modules/video-library/. Permissions: VIDEO_LIBRARY_*
adminPanelRouter.use(adminVideoLibraryRouter);
adminPanelRouter.use("/staff", staffRouter);
adminPanelRouter.use("/homepage", homepageAdminRouter);

/** The list of permissions the ADMIN can hand out (names + Persian labels, in groups). The permission screen is built from this, so a new permission appears there by itself.
 * It holds only names and labels (nothing secret), so every admin-area user may read it ("my account" shows the staff member's own permissions with these labels). Only the ADMIN can SAVE permissions. */
adminPanelRouter.get("/permissions", (_req: Request, res: Response) => sendSuccess(res, PERMISSION_GROUPS));
adminPanelRouter.use(directoryRouter);
adminPanelRouter.use(featureSettingsAdminRouter); // site features (main admin only)
