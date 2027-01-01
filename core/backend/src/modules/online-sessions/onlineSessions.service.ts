import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";
import { buildMeta, skipTake } from "../../utils/pagination";
import { canTeach, canTeachWhere } from "../panel/teacherEligibility";
import { lockRoom, Tx } from "./onlineRooms.service";
import { skyroom, SkyroomError } from "./skyroom.client";
import {
  computePhase,
  decideJoin,
  joinOpensAt,
  MAX_DURATION_MINUTES,
  MIN_DURATION_MINUTES,
  minutesBetween,
  StoredStatus,
  tehranToUtc,
  toTehran,
} from "./onlineSessions.rules";
import type { CreateOnlineSessionInput, ListOnlineSessionsQuery, SessionFormOptionsQuery, UpdateOnlineSessionInput } from "./onlineSessions.schema";
import { buildCategories, universeOf } from "../panel/subjectCategories";
import type { OnlineSessionAdminView, OnlineSessionFormOptions, OnlineSessionJoinInfo, OnlineSessionView, OverlapWarning } from "./onlineSessions.types";

/**
 * Online classes (OnlineSession). Independent from the weekly timetable (ClassSubject).
 * Who may see what is decided HERE (the "scope"), so every route is safe even if a button is visible in the website:
 *   admin   -> every session (the route already checked the ONLINE_SESSIONS_* permission)
 *   teacher -> only sessions whose teacherId is his own
 *   student -> only sessions of the class he sits in (Student.classId)
 * A session of somebody else is answered with "not found", so nobody can even learn that it exists.
 * The link and the room password are never part of lists or of the plain details; see onlineSessions.types.ts.
 * They reach only: (1) ADMIN and STAFF with ONLINE_SESSIONS_EDIT (the `withPrivate` flag below), (2) a teacher / a student through join().
 *
 * ROOMS: a session is normally attached to the FIXED ROOM of its class (OnlineRoom, see onlineRooms.service.ts). The link and the password
 * are read from the room, so editing the room changes them for every session that uses it. Two sessions in the SAME room may not overlap
 * in time (refused with 409, decided under a lock on that one room row, so two requests at the same moment cannot both win). Sessions of
 * different rooms / classes never block each other. Old sessions without a room keep their own link until they are attached to a room.
 */
export type Scope = { kind: "admin" } | { kind: "teacher"; teacherId: number } | { kind: "student"; classId: number | null; studentId?: number };

// ---------------------------------------------------------------------------
// What is read from the database
// ---------------------------------------------------------------------------

const publicSelect = {
  id: true,
  title: true,
  description: true,
  classId: true,
  roomId: true,
  subjectId: true,
  teacherId: true,
  startsAt: true,
  endsAt: true,
  platform: true,
  platformLabel: true,
  status: true,
  cancelReason: true,
  cancelledAt: true,
  createdAt: true,
  updatedAt: true,
  class: { select: { name: true } },
  room: { select: { id: true, title: true, isActive: true, platformLabel: true } },
  subject: { select: { id: true, title: true } },
  teacher: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.OnlineSessionSelect;

const adminSelect = {
  ...publicSelect,
  room: { select: { id: true, title: true, isActive: true, platformLabel: true, joinUrl: true, accessNote: true } },
  joinUrl: true,
  accessNote: true,
  externalRoomId: true,
  createdBy: { select: { firstName: true, lastName: true } },
  updatedBy: { select: { firstName: true, lastName: true } },
} satisfies Prisma.OnlineSessionSelect;

type PublicRow = Prisma.OnlineSessionGetPayload<{ select: typeof publicSelect }>;
type AdminRow = Prisma.OnlineSessionGetPayload<{ select: typeof adminSelect }>;

const fullName = (p: { firstName: string; lastName: string } | null) => (p ? `${p.firstName} ${p.lastName}` : null);
const iso = (d: Date | null) => (d ? d.toISOString() : null);

export function present(r: PublicRow, now = new Date()): OnlineSessionView {
  const status = r.status as StoredStatus;
  const start = toTehran(r.startsAt);
  const end = toTehran(r.endsAt);
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    classId: r.classId,
    className: r.class.name,
    roomId: r.roomId,
    roomTitle: r.room?.title ?? null,
    roomActive: r.room ? r.room.isActive : null,
    subject: r.subject,
    teacher: r.teacher ? { id: r.teacher.id, name: fullName(r.teacher)! } : null,
    startsAt: r.startsAt.toISOString(),
    endsAt: r.endsAt.toISOString(),
    tehran: { date: start.date, startTime: start.time, endTime: end.time },
    platform: r.platform,
    platformLabel: r.room && r.platform === "OTHER" ? r.room.platformLabel : r.platformLabel,
    status,
    phase: computePhase({ status, startsAt: r.startsAt, endsAt: r.endsAt }, now),
    joinOpensAt: joinOpensAt(r.startsAt).toISOString(),
    canJoin: decideJoin({ status, startsAt: r.startsAt, endsAt: r.endsAt, teacherId: r.teacherId, roomInactive: r.room ? !r.room.isActive : false }, now).allowed,
    cancelReason: r.cancelReason,
    cancelledAt: iso(r.cancelledAt),
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

function presentAdmin(r: AdminRow, now = new Date()): OnlineSessionAdminView {
  return {
    ...present(r, now),
    // the link in use: the room's, or (old sessions only) the session's own
    joinUrl: r.room ? r.room.joinUrl : r.joinUrl,
    accessNote: r.room ? r.room.accessNote : r.accessNote,
    linkSource: r.room ? "ROOM" : r.joinUrl ? "SESSION" : "NONE",
    externalRoomId: r.externalRoomId,
    createdBy: fullName(r.createdBy),
    updatedBy: fullName(r.updatedBy),
  };
}

/**
 * Runs a WRITE. A database error here can carry the submitted data (the private link!) inside its text, and the general error
 * handler would write it to the log and, outside production, to the answer. So an unknown error is replaced by a plain one;
 * only its name / code is logged.
 */
async function guarded<T>(what: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ApiError) throw e;
    const code = (e as { code?: unknown } | null)?.code;
    if (code === "P2003") throw ApiError.badRequest("کلاس، اتاق، درس یا دبیر انتخاب‌شده دیگر وجود ندارد");
    if (code === "P2034") throw ApiError.conflict("درخواست هم‌زمان دیگری در حال انجام بود؛ دوباره تلاش کنید");
    if (code === "P2025") throw ApiError.notFound("جلسهٔ آنلاین پیدا نشد");
    console.error(`[online-sessions] ${what} failed${typeof code === "string" ? ` (${code})` : ""}; details are hidden because they may contain the private link`);
    throw new ApiError(500, "خطای داخلی سرور");
  }
}

/** The `where` that limits a query to what the scope may see. */
function scopeWhere(scope: Scope): Prisma.OnlineSessionWhereInput {
  switch (scope.kind) {
    case "admin":
      return {};
    case "teacher":
      return { teacherId: scope.teacherId };
    case "student":
      // a student without a class sees nothing (classId = -1 never exists)
      return { classId: scope.classId ?? -1 };
  }
}

/** Next Tehran day of "2026-11-09" (plain calendar arithmetic). */
function nextDay(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export async function list(scope: Scope, q: ListOnlineSessionsQuery) {
  const and: Prisma.OnlineSessionWhereInput[] = [scopeWhere(scope)];
  if (q.classId) and.push({ classId: q.classId });
  if (q.teacherId) and.push({ teacherId: q.teacherId });
  if (q.subjectId) and.push({ subjectId: q.subjectId });
  if (q.noSubject) and.push({ subjectId: null }); // sessions that belong to no lesson (old data): their own category
  if (q.roomId) and.push({ roomId: q.roomId });
  if (q.status) and.push({ status: q.status });
  if (q.from) and.push({ startsAt: { gte: tehranToUtc(q.from, "00:00") } });
  if (q.to) and.push({ startsAt: { lt: tehranToUtc(nextDay(q.to), "00:00") } });
  const where: Prisma.OnlineSessionWhereInput = { AND: and };
  const dir = q.order ?? "asc";

  const [rows, total] = await Promise.all([
    prisma.onlineSession.findMany({ where, select: publicSelect, orderBy: [{ startsAt: dir }, { id: dir }], ...skipTake(q) }),
    prisma.onlineSession.count({ where }),
  ]);
  const now = new Date();
  return { items: rows.map((r) => present(r, now)), meta: buildMeta(q.page, q.limit, total) };
}

/** The subject categories of what this scope may see (optionally inside one class): one per real subject with its count, plus the sessions without a subject. */
export async function subjectCategories(scope: Scope, classId?: number) {
  const where: Prisma.OnlineSessionWhereInput = { AND: [scopeWhere(scope), ...(classId ? [{ classId }] : [])] };
  const grouped = await prisma.onlineSession.groupBy({ by: ["subjectId"], where, _count: { _all: true } });
  const universe = scope.kind === "admin" ? universeOf.admin(classId) : scope.kind === "teacher" ? universeOf.teacher(scope.teacherId, classId) : universeOf.classOf(scope.classId);
  const base = await buildCategories(universe, grouped.map((g) => ({ subjectId: g.subjectId, count: g._count._all })));
  // extra info for the cards: how many are still ahead and how many were held (same meaning as the «پیش‌رو» / «برگزارشده» lists)
  const count = async (extra: Prisma.OnlineSessionWhereInput) => {
    const g = await prisma.onlineSession.groupBy({ by: ["subjectId"], where: { AND: [where, extra] }, _count: { _all: true } });
    return new Map(g.map((x) => [x.subjectId, x._count._all]));
  };
  const upcoming = await count({ status: "SCHEDULED", endsAt: { gte: new Date() } });
  const done = await count({ status: "COMPLETED" });
  return { ...base, subjects: base.subjects.map((x) => ({ ...x, upcoming: upcoming.get(x.id) ?? 0, done: done.get(x.id) ?? 0 })) };
}

/** Plain details for a teacher / a student (no link, no password). */
export async function getOne(scope: Scope, id: number): Promise<OnlineSessionView> {
  const row = await prisma.onlineSession.findFirst({ where: { AND: [{ id }, scopeWhere(scope)] }, select: publicSelect });
  if (!row) throw ApiError.notFound("جلسهٔ آنلاین پیدا نشد");
  return present(row);
}

/**
 * Details for the admin area. `withPrivate` = ADMIN or STAFF with ONLINE_SESSIONS_EDIT: then the link and the password are included
 * (they are needed to manage the session). Everybody else with VIEW gets the public information only.
 * `privateIncluded` tells the website which of the two it got.
 */
export async function getOneForAdmin(id: number, withPrivate: boolean): Promise<(OnlineSessionAdminView | OnlineSessionView) & { privateIncluded: boolean }> {
  const row = withPrivate
    ? await prisma.onlineSession.findUnique({ where: { id }, select: adminSelect })
    : await prisma.onlineSession.findUnique({ where: { id }, select: publicSelect });
  if (!row) throw ApiError.notFound("جلسهٔ آنلاین پیدا نشد");
  return withPrivate ? { ...presentAdmin(row as AdminRow), privateIncluded: true } : { ...present(row), privateIncluded: false };
}

/** The people who may be a filter target: 404 when the class / teacher / student does not exist. */
export async function assertClassExists(classId: number) {
  if (!(await prisma.schoolClass.findUnique({ where: { id: classId }, select: { id: true } }))) throw ApiError.notFound("کلاس پیدا نشد");
}
export async function assertTeacherExists(teacherId: number) {
  if (!(await prisma.teacher.findUnique({ where: { id: teacherId }, select: { id: true } }))) throw ApiError.notFound("دبیر پیدا نشد");
}
/** The class a student sits in (for the admin "sessions of this student" view). */
export async function classOfStudent(studentId: number): Promise<number | null> {
  const s = await prisma.student.findUnique({ where: { id: studentId }, select: { classId: true } });
  if (!s) throw ApiError.notFound("دانش‌آموز پیدا نشد");
  return s.classId;
}

// ---------------------------------------------------------------------------
// Entering the room (teacher / student): the ONLY place that gives the link to non-admins
// ---------------------------------------------------------------------------

export async function join(scope: Exclude<Scope, { kind: "admin" }>, id: number): Promise<OnlineSessionJoinInfo> {
  const row = await prisma.onlineSession.findFirst({
    where: { AND: [{ id }, scopeWhere(scope)] },
    select: {
      id: true, title: true, platform: true, platformLabel: true, joinUrl: true, accessNote: true, status: true, startsAt: true, endsAt: true, teacherId: true,
      room: { select: { isActive: true, platformLabel: true, joinUrl: true, accessNote: true, skyroomRoomId: true } },
    },
  });
  if (!row) throw ApiError.notFound("جلسهٔ آنلاین پیدا نشد");
  // The link comes from the room (so a change of the room's link reaches every session at once); an old session without a room uses its own.
  const link = row.room ? row.room.joinUrl : row.joinUrl;
  const note = row.room ? row.room.accessNote : row.accessNote;
  const decision = decideJoin(
    { status: row.status as StoredStatus, startsAt: row.startsAt, endsAt: row.endsAt, teacherId: row.teacherId, roomInactive: row.room ? !row.room.isActive : false, noLink: !link },
    new Date()
  );
  if (!decision.allowed) throw ApiError.forbidden(decision.message, `JOIN_${decision.reason}`);
  // Permission and ownership are settled above (the session was found through the scope). Only now is a personal link asked for.
  const personal = row.room?.skyroomRoomId != null && row.platform === "SKYROOM" && skyroom.isConfigured() ? await personalLink(scope, row.room.skyroomRoomId, row.endsAt) : null;
  if (personal === null && row.platform === "SKYROOM") {
    // Why the shared link was used (no secret in this line): lets the admin see at once that a room is not connected / the key is not loaded.
    console.info(`[skyroom] session ${row.id}: shared link used, reason=${!row.room ? "LEGACY_SESSION_WITHOUT_ROOM" : row.room.skyroomRoomId == null ? "ROOM_NOT_CONNECTED" : "API_KEY_NOT_LOADED"}`);
  }
  return {
    sessionId: row.id,
    title: row.title,
    platform: row.platform,
    platformLabel: row.room && row.platform === "OTHER" ? row.room.platformLabel : row.platformLabel,
    joinUrl: personal ?? link!,
    accessNote: personal ? null : note, // a personal link needs no password
    personalized: personal !== null,
    closesAt: row.endsAt.toISOString(),
  };
}

/**
 * The login link of THIS user. Name and identity come from the school database (never from the request): the user id of the account is the
 * unique Skyroom user_id, a teacher enters as operator (3) and a student as a normal user (1). If Skyroom fails the user gets a clear 503 -
 * the shared guest link is NOT handed out silently, because that would drop the real identity and look like personal login still works.
 */
async function personalLink(scope: Exclude<Scope, { kind: "admin" }>, skyroomRoomId: number, endsAt: Date): Promise<string> {
  const who =
    scope.kind === "teacher"
      ? await prisma.teacher.findUnique({ where: { id: scope.teacherId }, select: { firstName: true, lastName: true, userId: true } })
      : scope.studentId
        ? await prisma.student.findUnique({ where: { id: scope.studentId }, select: { firstName: true, lastName: true, userId: true } })
        : null;
  if (!who || who.userId === null) throw ApiError.forbidden("هویت شما برای ورود به کلاس پیدا نشد");
  const secondsLeft = Math.floor((endsAt.getTime() - Date.now()) / 1000);
  try {
    return await skyroom.createLoginUrl({ skyroomRoomId, userId: who.userId, nickname: `${who.firstName} ${who.lastName}`.trim(), access: scope.kind === "teacher" ? 3 : 1, ttlSeconds: secondsLeft });
  } catch (e) {
    if (e instanceof SkyroomError) throw new ApiError(503, e.kind === "RATE_LIMITED" || e.kind === "UNREACHABLE" ? e.message : "ورود اختصاصی به کلاس فعلاً ممکن نیست؛ به مدیر مدرسه اطلاع دهید", e.kind === "RATE_LIMITED" ? "SKYROOM_BUSY" : "SKYROOM_UNAVAILABLE");
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Checks used by create / edit
// ---------------------------------------------------------------------------

/** The teacher must exist, be allowed to teach, and belong to this class (homeroom teacher, or has a lesson in its weekly timetable). */
async function assertTeacherForClass(teacherId: number, classId: number) {
  const t = await prisma.teacher.findUnique({ where: { id: teacherId }, select: { isActive: true, user: { select: { isActive: true } } } });
  if (!t) throw ApiError.badRequest("دبیر انتخاب‌شده وجود ندارد");
  if (!canTeach(t)) throw ApiError.badRequest("دبیر انتخاب‌شده غیرفعال است");
  const related = await prisma.schoolClass.findFirst({
    where: { id: classId, OR: [{ homeroomTeacherId: teacherId }, { classSubjects: { some: { teacherId } } }] },
    select: { id: true },
  });
  if (!related) throw ApiError.badRequest("این دبیر در کلاس انتخاب‌شده تدریس نمی‌کند (نه دبیر کلاس است و نه درسی در برنامهٔ هفتگی آن دارد)");
}

async function assertSubjectForClass(subjectId: number, gradeLevel: number) {
  const s = await prisma.subject.findUnique({ where: { id: subjectId }, select: { isActive: true, gradeLevel: true } });
  if (!s) throw ApiError.badRequest("درس انتخاب‌شده وجود ندارد");
  if (!s.isActive) throw ApiError.badRequest("درس انتخاب‌شده غیرفعال است");
  if (s.gradeLevel !== null && s.gradeLevel !== gradeLevel) throw ApiError.badRequest("این درس برای پایهٔ این کلاس تعریف نشده است");
}

/** Turns "2026-11-09 08:00-09:30 Tehran" into the two real moments and checks the order, the length and that it is not already over. */
function buildTimes(day: string, startTime: string, endTime: string, now: Date) {
  if (endTime <= startTime) throw ApiError.badRequest("ساعت پایان باید بعد از ساعت شروع باشد");
  const startsAt = tehranToUtc(day, startTime);
  const endsAt = tehranToUtc(day, endTime);
  const minutes = minutesBetween(startsAt, endsAt);
  if (minutes < MIN_DURATION_MINUTES) throw ApiError.badRequest(`مدت جلسه نباید کمتر از ${MIN_DURATION_MINUTES} دقیقه باشد`);
  if (minutes > MAX_DURATION_MINUTES) throw ApiError.badRequest("مدت جلسه نباید بیشتر از ۱۲ ساعت باشد");
  if (endsAt <= now) throw ApiError.badRequest("زمان این جلسه گذشته است؛ برای جلسهٔ آینده زمان‌بندی کنید");
  return { startsAt, endsAt };
}

/**
 * Two sessions in the SAME ROOM may not overlap: refused with 409 (code ROOM_OVERLAP). Call it ONLY inside a transaction that already
 * holds lockRoom(roomId), otherwise two requests at the same moment could both pass this check.
 * Cancelled and finished sessions do not block a room. Sessions of other rooms / classes are never looked at.
 */
async function assertRoomFree(tx: Tx, roomId: number, startsAt: Date, endsAt: Date, ignoreId?: number) {
  const clash = await tx.onlineSession.findFirst({
    where: { roomId, status: "SCHEDULED", startsAt: { lt: endsAt }, endsAt: { gt: startsAt }, ...(ignoreId ? { id: { not: ignoreId } } : {}) },
    select: { title: true, startsAt: true, endsAt: true },
    orderBy: { startsAt: "asc" },
  });
  if (clash) {
    const a = toTehran(clash.startsAt);
    const b = toTehran(clash.endsAt);
    throw new ApiError(409, `این اتاق در این زمان برای جلسهٔ «${clash.title}» (${a.date} از ${a.time} تا ${b.time}) رزرو شده است؛ ساعت دیگری انتخاب کنید یا آن جلسه را لغو کنید`, "ROOM_OVERLAP");
  }
}

/** The same teacher at the same time (in any class): only a WARNING for the admin, because the teacher may really be able to do both. */
async function findTeacherOverlaps(p: { teacherId: number | null; startsAt: Date; endsAt: Date; ignoreId?: number }): Promise<OverlapWarning[]> {
  if (p.teacherId === null) return [];
  const rows = await prisma.onlineSession.findMany({
    where: { teacherId: p.teacherId, status: "SCHEDULED", startsAt: { lt: p.endsAt }, endsAt: { gt: p.startsAt }, ...(p.ignoreId ? { id: { not: p.ignoreId } } : {}) },
    select: { id: true, title: true, startsAt: true, endsAt: true, class: { select: { name: true } }, teacher: { select: { firstName: true, lastName: true } } },
    orderBy: { startsAt: "asc" },
    take: 20,
  });
  return rows.map((r) => ({ type: "TEACHER_OVERLAP" as const, sessionId: r.id, title: r.title, className: r.class.name, teacherName: fullName(r.teacher), startsAt: r.startsAt.toISOString(), endsAt: r.endsAt.toISOString() }));
}

const ROOM_TX = { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted } as const;

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

export const create = (actorUserId: number, input: CreateOnlineSessionInput, withPrivate: boolean) => guarded("create", () => createImpl(actorUserId, input, withPrivate));

async function createImpl(actorUserId: number, input: CreateOnlineSessionInput, withPrivate: boolean) {
  const cls = await prisma.schoolClass.findUnique({ where: { id: input.classId }, select: { id: true, gradeLevel: true } });
  if (!cls) throw ApiError.badRequest("کلاس انتخاب‌شده وجود ندارد");
  await assertTeacherForClass(input.teacherId, cls.id);
  if (input.subjectId) await assertSubjectForClass(input.subjectId, cls.gradeLevel);
  const { startsAt, endsAt } = buildTimes(input.date, input.startTime, input.endTime, new Date());

  // Which room? Either the one named, or the ACTIVE room of this class on the asked platform.
  let roomId: number;
  if (input.roomId !== undefined) {
    const room = await prisma.onlineRoom.findUnique({ where: { id: input.roomId }, select: { id: true, classId: true, platform: true, isActive: true } });
    if (!room) throw ApiError.badRequest("اتاق انتخاب‌شده وجود ندارد");
    if (room.classId !== cls.id) throw ApiError.badRequest("این اتاق متعلق به کلاس دیگری است");
    if (!room.isActive) throw ApiError.badRequest("این اتاق غیرفعال است؛ ابتدا آن را فعال کنید");
    if (input.platform !== undefined && input.platform !== room.platform) throw ApiError.badRequest("بستر انتخاب‌شده با بستر این اتاق یکی نیست");
    roomId = room.id;
  } else {
    const room = await prisma.onlineRoom.findFirst({ where: { classId: cls.id, platform: input.platform!, isActive: true }, select: { id: true } });
    if (!room) throw ApiError.badRequest("برای این کلاس در بستر انتخاب‌شده اتاق فعالی ثبت نشده است؛ ابتدا اتاق کلاس را ثبت کنید");
    roomId = room.id;
  }

  // The whole decision "is the room free?" + the insert happen under the lock of THIS room only.
  const created = await prisma.$transaction(async (tx) => {
    const room = await lockRoom(tx, roomId);
    if (!room.isActive) throw ApiError.conflict("این اتاق هم‌اکنون غیرفعال شد؛ جلسه ثبت نشد");
    if (room.classId !== cls.id) throw ApiError.badRequest("این اتاق متعلق به کلاس دیگری است");
    await assertRoomFree(tx, room.id, startsAt, endsAt);
    return tx.onlineSession.create({
      data: {
        title: input.title,
        description: input.description || null,
        classId: cls.id,
        roomId: room.id,
        subjectId: input.subjectId ?? null,
        teacherId: input.teacherId,
        startsAt,
        endsAt,
        platform: room.platform,
        platformLabel: room.platform === "OTHER" ? room.platformLabel : null,
        // joinUrl / accessNote stay empty: the link is read from the room
        createdById: actorUserId,
        updatedById: actorUserId,
      },
      select: adminSelect,
    });
  }, ROOM_TX);

  const warnings = await findTeacherOverlaps({ teacherId: created.teacherId, startsAt, endsAt, ignoreId: created.id });
  return { session: withPrivate ? { ...presentAdmin(created), privateIncluded: true } : { ...present(created), privateIncluded: false }, warnings };
}

export const update = (actorUserId: number, id: number, input: UpdateOnlineSessionInput, withPrivate: boolean) => guarded("update", () => updateImpl(actorUserId, id, input, withPrivate));

async function updateImpl(actorUserId: number, id: number, input: UpdateOnlineSessionInput, withPrivate: boolean) {
  const cur = await prisma.onlineSession.findUnique({
    where: { id },
    select: { id: true, classId: true, roomId: true, subjectId: true, teacherId: true, startsAt: true, endsAt: true, status: true, class: { select: { gradeLevel: true } } },
  });
  if (!cur) throw ApiError.notFound("جلسهٔ آنلاین پیدا نشد");
  if (cur.status !== "SCHEDULED") throw ApiError.conflict("جلسهٔ لغوشده یا برگزارشده قابل ویرایش نیست");

  const data: Prisma.OnlineSessionUncheckedUpdateManyInput = { updatedById: actorUserId };

  let teacherId = cur.teacherId;
  if (input.teacherId !== undefined && input.teacherId !== cur.teacherId) {
    await assertTeacherForClass(input.teacherId, cur.classId);
    teacherId = input.teacherId;
    data.teacherId = input.teacherId;
  }
  if (input.subjectId !== undefined && input.subjectId !== cur.subjectId) {
    if (input.subjectId !== null) await assertSubjectForClass(input.subjectId, cur.class.gradeLevel);
    data.subjectId = input.subjectId;
  }

  let startsAt = cur.startsAt;
  let endsAt = cur.endsAt;
  const timeChanged = input.date !== undefined || input.startTime !== undefined || input.endTime !== undefined;
  if (timeChanged) {
    const oldStart = toTehran(cur.startsAt);
    const oldEnd = toTehran(cur.endsAt);
    ({ startsAt, endsAt } = buildTimes(input.date ?? oldStart.date, input.startTime ?? oldStart.time, input.endTime ?? oldEnd.time, new Date()));
    data.startsAt = startsAt;
    data.endsAt = endsAt;
  }

  const newRoomId = input.roomId !== undefined ? input.roomId : cur.roomId;
  const roomChanged = input.roomId !== undefined && input.roomId !== cur.roomId;

  // The old own link only exists for sessions WITHOUT a room.
  if ((input.joinUrl !== undefined || input.accessNote !== undefined) && newRoomId !== null) {
    throw ApiError.badRequest("لینک و رمز این جلسه از اتاق آن خوانده می‌شود؛ برای تغییر آن‌ها خودِ اتاق را ویرایش کنید");
  }
  if (input.joinUrl !== undefined) data.joinUrl = input.joinUrl;
  if (input.accessNote !== undefined) data.accessNote = input.accessNote || null;

  if (input.title !== undefined) data.title = input.title;
  if (input.description !== undefined) data.description = input.description || null;

  // Moving to a room or changing the time of a session that has a room: decided under that room's lock.
  const needsRoomCheck = newRoomId !== null && (roomChanged || timeChanged);
  const applied = await prisma.$transaction(async (tx) => {
    if (needsRoomCheck) {
      const room = await lockRoom(tx, newRoomId!);
      if (room.classId !== cur.classId) throw ApiError.badRequest("این اتاق متعلق به کلاس دیگری است");
      if (!room.isActive) throw ApiError.conflict(roomChanged ? "این اتاق غیرفعال است؛ ابتدا آن را فعال کنید" : "اتاق این جلسه غیرفعال است؛ آن را فعال کنید یا جلسه را به اتاق دیگری ببرید");
      await assertRoomFree(tx, room.id, startsAt, endsAt, id);
      if (roomChanged) {
        data.roomId = room.id;
        data.platform = room.platform;
        data.platformLabel = room.platform === "OTHER" ? room.platformLabel : null;
      }
    }
    // `status: SCHEDULED` in the filter: a session cancelled a moment ago by somebody else is not overwritten.
    return tx.onlineSession.updateMany({ where: { id, status: "SCHEDULED" }, data });
  }, ROOM_TX);
  if (applied.count === 0) throw ApiError.conflict("وضعیت جلسه تغییر کرده است؛ صفحه را دوباره باز کنید");

  const session = await getOneForAdmin(id, withPrivate);
  const warnings = await findTeacherOverlaps({ teacherId, startsAt, endsAt, ignoreId: id });
  return { session, warnings };
}

const notScheduledMessage = (status: string) => (status === "CANCELLED" ? "این جلسه قبلاً لغو شده است" : "این جلسه قبلاً به‌عنوان برگزارشده ثبت شده است");

/** Cancelling and completing belong to the admin area only (ADMIN / STAFF with ONLINE_SESSIONS_EDIT). A teacher cannot do either. */
export const cancel = (actorUserId: number, id: number, reason: string) => guarded("cancel", () => cancelImpl(actorUserId, id, reason));
export const complete = (actorUserId: number, id: number) => guarded("complete", () => completeImpl(actorUserId, id));

async function loadForChange(id: number) {
  const row = await prisma.onlineSession.findUnique({ where: { id }, select: { id: true, status: true, startsAt: true } });
  if (!row) throw ApiError.notFound("جلسهٔ آنلاین پیدا نشد");
  return row;
}

async function cancelImpl(actorUserId: number, id: number, reason: string) {
  const row = await loadForChange(id);
  if (row.status !== "SCHEDULED") throw ApiError.conflict(notScheduledMessage(row.status));
  const res = await prisma.onlineSession.updateMany({
    where: { id, status: "SCHEDULED" },
    data: { status: "CANCELLED", cancelReason: reason, cancelledAt: new Date(), updatedById: actorUserId },
  });
  if (res.count === 0) throw ApiError.conflict("وضعیت جلسه تغییر کرده است؛ صفحه را دوباره باز کنید");
  return getOneForAdmin(id, true);
}

async function completeImpl(actorUserId: number, id: number) {
  const row = await loadForChange(id);
  if (row.status !== "SCHEDULED") throw ApiError.conflict(notScheduledMessage(row.status));
  if (row.startsAt > new Date()) throw ApiError.badRequest("این جلسه هنوز شروع نشده است و نمی‌توان آن را برگزارشده ثبت کرد");
  const res = await prisma.onlineSession.updateMany({ where: { id, status: "SCHEDULED" }, data: { status: "COMPLETED", updatedById: actorUserId } });
  if (res.count === 0) throw ApiError.conflict("وضعیت جلسه تغییر کرده است؛ صفحه را دوباره باز کنید");
  return getOneForAdmin(id, true);
}

// ---------------------------------------------------------------------------
// Data for the admin form (ONE place, needs only ONLINE_SESSIONS_VIEW)
// ---------------------------------------------------------------------------

/**
 * Light lists for the form: the classes (with their ACTIVE rooms, public data only), and, once a class is chosen, the teachers who may
 * teach it and the subjects usable for its grade. It exists so a STAFF member who only has the online-class permission does not need
 * the class / schedule permissions just to fill the form. Never contains a link or a password.
 */
export async function formOptions(q: SessionFormOptionsQuery): Promise<OnlineSessionFormOptions> {
  const classRows = await prisma.schoolClass.findMany({
    where: { ...(q.gradeLevel ? { gradeLevel: q.gradeLevel } : {}), ...(q.academicYear ? { academicYear: q.academicYear } : {}) },
    select: {
      id: true, name: true, gradeLevel: true, academicYear: true,
      onlineRooms: { where: { isActive: true }, select: { id: true, platform: true, platformLabel: true, title: true }, orderBy: [{ platform: "asc" }] },
    },
    orderBy: [{ academicYear: "desc" }, { gradeLevel: "asc" }, { name: "asc" }],
  });
  const classes = classRows.map((c) => ({ id: c.id, name: c.name, gradeLevel: c.gradeLevel, academicYear: c.academicYear, rooms: c.onlineRooms }));
  if (!q.classId) return { classes, teachers: null, subjects: null };

  const cls = await prisma.schoolClass.findUnique({ where: { id: q.classId }, select: { id: true, gradeLevel: true } });
  if (!cls) throw ApiError.notFound("کلاس پیدا نشد");
  const [teachers, subjects] = await Promise.all([
    prisma.teacher.findMany({
      where: { AND: [canTeachWhere, { OR: [{ homeroomClasses: { some: { id: cls.id } } }, { classSubjects: { some: { classId: cls.id } } }] }] },
      select: { id: true, firstName: true, lastName: true },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    }),
    prisma.subject.findMany({ where: { isActive: true, OR: [{ gradeLevel: null }, { gradeLevel: cls.gradeLevel }] }, select: { id: true, title: true }, orderBy: { title: "asc" } }),
  ]);
  return { classes, teachers: teachers.map((t) => ({ id: t.id, name: `${t.firstName} ${t.lastName}` })), subjects };
}
