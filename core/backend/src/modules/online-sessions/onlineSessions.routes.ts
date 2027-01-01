import { Router } from "express";
import { prisma } from "../../config/prisma";
import { requirePermission } from "../../middlewares/auth";
import { ApiError } from "../../utils/ApiError";
import { asyncHandler } from "../../utils/asyncHandler";
import { hasPermission, Permission } from "../../utils/permissions";
import { sendSuccess } from "../../utils/response";
import { idParam } from "../../utils/validators";
import { createOnlineRoomSchema, deactivateOnlineRoomSchema, listOnlineRoomsQuery, updateOnlineRoomSchema } from "./onlineRooms.schema";
import * as rooms from "./onlineRooms.service";
import { cancelOnlineSessionSchema, createOnlineSessionSchema, listOnlineSessionsQuery, sessionFormOptionsQuery, categoriesQuery, updateOnlineSessionSchema } from "./onlineSessions.schema";
import * as service from "./onlineSessions.service";
import { skyroom, SkyroomError } from "./skyroom.client";

/**
 * Online classes (sessions) and their fixed rooms. Three routers, each mounted INSIDE a panel router that already did "logged in + right role":
 *   admin   -> /api/v1/panel/admin/...    (ADMIN, or STAFF with the permission; checked again on every route)
 *   teacher -> /api/v1/panel/teacher/...  (only his own sessions)
 *   student -> /api/v1/panel/student/...  (only the sessions of his own class)
 * There is NO router for parents in this version.
 * The teacher / student row always comes from the login (`who`), never from the URL or the body.
 *
 * Lists and plain details never contain the link or the room password. They come from GET .../:id/join (teacher / student,
 * only inside the entry window) or from the admin details of ADMIN / STAFF with ONLINE_SESSIONS_EDIT.
 */

// ---------------------------------------------------------------------------
// Admin area:  ONLINE_SESSIONS_VIEW / _CREATE / _EDIT
// ---------------------------------------------------------------------------

export const adminOnlineSessionsRouter = Router();
const view = requirePermission("ONLINE_SESSIONS_VIEW");
const create = requirePermission("ONLINE_SESSIONS_CREATE");
const edit = requirePermission("ONLINE_SESSIONS_EDIT");
const admin: service.Scope = { kind: "admin" };
/** ADMIN (has every permission) and STAFF with EDIT may receive the link and the room password of a session; STAFF with only VIEW / CREATE get public data. */
const withPrivate = (req: { user?: { permissions: readonly Permission[] } }) => hasPermission(req.user?.permissions ?? [], "ONLINE_SESSIONS_EDIT");

adminOnlineSessionsRouter.get(
  "/online-sessions",
  view,
  asyncHandler(async (req, res) => {
    const { items, meta } = await service.list(admin, listOnlineSessionsQuery.parse(req.query));
    sendSuccess(res, items, { meta });
  })
);

adminOnlineSessionsRouter.post(
  "/online-sessions",
  create,
  asyncHandler(async (req, res) => {
    const result = await service.create(req.user!.id, createOnlineSessionSchema.parse(req.body), withPrivate(req));
    const message = result.warnings.length ? "جلسه ثبت شد؛ با جلسه‌های دیگر هم‌پوشانی زمانی دارد" : "جلسهٔ آنلاین ثبت شد";
    sendSuccess(res, result, { status: 201, message });
  })
);

// Subject categories (one per real subject, with counts). Same permission as the list; registered BEFORE "/:id".
adminOnlineSessionsRouter.get(
  "/online-sessions/subject-categories",
  view,
  asyncHandler(async (req, res) => sendSuccess(res, await service.subjectCategories({ kind: "admin" }, categoriesQuery.parse(req.query).classId)))
);
adminOnlineSessionsRouter.get(
  "/online-sessions/:id",
  view,
  asyncHandler(async (req, res) => sendSuccess(res, await service.getOneForAdmin(idParam.parse(req.params).id, withPrivate(req))))
);

adminOnlineSessionsRouter.patch(
  "/online-sessions/:id",
  edit,
  asyncHandler(async (req, res) => {
    const result = await service.update(req.user!.id, idParam.parse(req.params).id, updateOnlineSessionSchema.parse(req.body), withPrivate(req));
    sendSuccess(res, result, { message: result.warnings.length ? "جلسه ذخیره شد؛ با جلسه‌های دیگر هم‌پوشانی زمانی دارد" : "جلسه ذخیره شد" });
  })
);

adminOnlineSessionsRouter.post(
  "/online-sessions/:id/cancel",
  edit,
  asyncHandler(async (req, res) =>
    sendSuccess(res, await service.cancel(req.user!.id, idParam.parse(req.params).id, cancelOnlineSessionSchema.parse(req.body).reason), { message: "جلسه لغو شد" })
  )
);

adminOnlineSessionsRouter.post(
  "/online-sessions/:id/complete",
  edit,
  asyncHandler(async (req, res) => sendSuccess(res, await service.complete(req.user!.id, idParam.parse(req.params).id), { message: "جلسه به‌عنوان برگزارشده ثبت شد" }))
);

// ---- Fixed rooms (one active room per class and platform). Same three permissions as the sessions. ----
// Lists never carry the link / password; details, create, edit, switch on / off answer with them only for ADMIN / STAFF with EDIT.

adminOnlineSessionsRouter.get(
  "/online-rooms",
  view,
  asyncHandler(async (req, res) => {
    const { items, meta } = await rooms.list(listOnlineRoomsQuery.parse(req.query));
    sendSuccess(res, items, { meta });
  })
);

adminOnlineSessionsRouter.post(
  "/online-rooms",
  create,
  asyncHandler(async (req, res) => sendSuccess(res, await rooms.create(req.user!.id, createOnlineRoomSchema.parse(req.body), withPrivate(req)), { status: 201, message: "اتاق آنلاین ثبت شد" }))
);

adminOnlineSessionsRouter.get(
  "/online-rooms/:id",
  view,
  asyncHandler(async (req, res) => sendSuccess(res, await rooms.getOne(idParam.parse(req.params).id, withPrivate(req))))
);

adminOnlineSessionsRouter.patch(
  "/online-rooms/:id",
  edit,
  asyncHandler(async (req, res) =>
    sendSuccess(res, await rooms.update(req.user!.id, idParam.parse(req.params).id, updateOnlineRoomSchema.parse(req.body), withPrivate(req)), { message: "اتاق ذخیره شد" })
  )
);

adminOnlineSessionsRouter.post(
  "/online-rooms/:id/deactivate",
  edit,
  asyncHandler(async (req, res) =>
    sendSuccess(res, await rooms.deactivate(req.user!.id, idParam.parse(req.params).id, deactivateOnlineRoomSchema.parse(req.body ?? {}).confirmUpcoming === true, withPrivate(req)), { message: "اتاق غیرفعال شد" })
  )
);

adminOnlineSessionsRouter.post(
  "/online-rooms/:id/activate",
  edit,
  asyncHandler(async (req, res) => sendSuccess(res, await rooms.activate(req.user!.id, idParam.parse(req.params).id, withPrivate(req)), { message: "اتاق فعال شد" }))
);

adminOnlineSessionsRouter.get(
  "/classes/:id/online-rooms/active",
  view,
  asyncHandler(async (req, res) => sendSuccess(res, await rooms.activeOfClass(idParam.parse(req.params).id, withPrivate(req))))
);

// Lists for the form (classes with their active rooms; with ?classId= also the teachers and subjects of that class). Needs only VIEW.
adminOnlineSessionsRouter.get(
  "/online-session-options",
  view,
  asyncHandler(async (req, res) => sendSuccess(res, await service.formOptions(sessionFormOptionsQuery.parse(req.query))))
);

// Sessions of one class / one teacher / one student (same list as above, with that filter fixed).
adminOnlineSessionsRouter.get(
  "/classes/:id/online-sessions",
  view,
  asyncHandler(async (req, res) => {
    const classId = idParam.parse(req.params).id;
    await service.assertClassExists(classId);
    const { items, meta } = await service.list(admin, { ...listOnlineSessionsQuery.parse(req.query), classId });
    sendSuccess(res, items, { meta });
  })
);

// ---------------------------------------------------------------------------
// Skyroom connection (admin / STAFF with ONLINE_SESSIONS_EDIT). The key never leaves the server; errors are shown as received (cleaned of key and links).
// ---------------------------------------------------------------------------

adminOnlineSessionsRouter.get(
  "/skyroom/status",
  edit,
  asyncHandler(async (_req, res) => sendSuccess(res, await skyroom.status()))
);

/** The rooms of the Skyroom account (id + name) so the admin can pick the one that belongs to a school room; `linkedRoomId` = the school room already using it. */
adminOnlineSessionsRouter.get(
  "/skyroom/rooms",
  edit,
  asyncHandler(async (_req, res) => {
    if (!skyroom.isConfigured()) throw ApiError.badRequest("کلید API اسکای‌روم در تنظیمات سرور وارد نشده است");
    let list;
    try {
      list = await skyroom.getRooms();
    } catch (e) {
      if (e instanceof SkyroomError) throw new ApiError(502, `${e.message}${e.detail?.message ? ` (${e.detail.message})` : ""}`, "SKYROOM_ERROR");
      throw e;
    }
    const linked = await prisma.onlineRoom.findMany({ where: { skyroomRoomId: { not: null }, isActive: true }, select: { id: true, skyroomRoomId: true } });
    const byId = new Map(linked.map((r) => [r.skyroomRoomId!, r.id]));
    sendSuccess(res, list.map((r) => ({ ...r, linkedRoomId: byId.get(r.id) ?? null })));
  })
);

adminOnlineSessionsRouter.get(
  "/teachers/:id/online-sessions",
  view,
  asyncHandler(async (req, res) => {
    const teacherId = idParam.parse(req.params).id;
    await service.assertTeacherExists(teacherId);
    const { items, meta } = await service.list(admin, { ...listOnlineSessionsQuery.parse(req.query), teacherId });
    sendSuccess(res, items, { meta });
  })
);

adminOnlineSessionsRouter.get(
  "/students/:id/online-sessions",
  view,
  asyncHandler(async (req, res) => {
    const classId = await service.classOfStudent(idParam.parse(req.params).id);
    const { items, meta } = await service.list({ kind: "student", classId }, listOnlineSessionsQuery.parse(req.query));
    sendSuccess(res, items, { meta });
  })
);

// ---------------------------------------------------------------------------
// Teacher panel: only his own sessions. He may SEE and ENTER them. He cannot schedule, edit, cancel or mark them finished (admin area only, for now).
// ---------------------------------------------------------------------------

export function teacherOnlineSessionsRouter(who: (userId: number) => Promise<number>) {
  const r = Router();
  const scope = async (userId: number): Promise<service.Scope> => ({ kind: "teacher", teacherId: await who(userId) });

  r.get(
    "/online-sessions",
    asyncHandler(async (req, res) => {
      const { items, meta } = await service.list(await scope(req.user!.id), listOnlineSessionsQuery.parse(req.query));
      sendSuccess(res, items, { meta });
    })
  );
  r.get("/online-sessions/subject-categories", asyncHandler(async (req, res) => sendSuccess(res, await service.subjectCategories(await scope(req.user!.id), categoriesQuery.parse(req.query).classId))));
  r.get("/online-sessions/:id", asyncHandler(async (req, res) => sendSuccess(res, await service.getOne(await scope(req.user!.id), idParam.parse(req.params).id))));
  r.get(
    "/online-sessions/:id/join",
    asyncHandler(async (req, res) => sendSuccess(res, await service.join((await scope(req.user!.id)) as Exclude<service.Scope, { kind: "admin" }>, idParam.parse(req.params).id)))
  );
  return r;
}

// ---------------------------------------------------------------------------
// Student panel: only the sessions of the class he sits in. Read and enter only.
// ---------------------------------------------------------------------------

export function studentOnlineSessionsRouter(who: (userId: number) => Promise<number>) {
  const r = Router();
  // The class is read from the database on every request, so a student who was moved to another class loses the old sessions at once.
  const scope = async (userId: number): Promise<Exclude<service.Scope, { kind: "admin" }>> => {
    const studentId = await who(userId);
    const me = await prisma.student.findUnique({ where: { id: studentId }, select: { classId: true } });
    return { kind: "student", classId: me?.classId ?? null, studentId };
  };

  r.get(
    "/online-sessions",
    asyncHandler(async (req, res) => {
      const { items, meta } = await service.list(await scope(req.user!.id), listOnlineSessionsQuery.parse(req.query));
      sendSuccess(res, items, { meta });
    })
  );
  r.get("/online-sessions/subject-categories", asyncHandler(async (req, res) => sendSuccess(res, await service.subjectCategories(await scope(req.user!.id)))));
  r.get("/online-sessions/:id", asyncHandler(async (req, res) => sendSuccess(res, await service.getOne(await scope(req.user!.id), idParam.parse(req.params).id))));
  r.get("/online-sessions/:id/join", asyncHandler(async (req, res) => sendSuccess(res, await service.join(await scope(req.user!.id), idParam.parse(req.params).id))));
  return r;
}
