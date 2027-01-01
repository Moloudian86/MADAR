import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";
import { buildMeta, skipTake } from "../../utils/pagination";
import { roomKey } from "./onlineSessions.rules";
import type { CreateOnlineRoomInput, ListOnlineRoomsQuery, UpdateOnlineRoomInput } from "./onlineRooms.schema";
import type { OnlineRoomAdminView, OnlineRoomView } from "./onlineSessions.types";

/**
 * Fixed online rooms (OnlineRoom): one room per class and platform, many sessions use it.
 *
 * - ONE ACTIVE room per (class, platform): the database guarantees it through the unique column `uniqueActiveKey`
 *   (value "<classId>:<platform>" while active, NULL when switched off). Two requests at the same moment cannot both win:
 *   the second one fails with a unique-key error, which is turned into a clear 409 here.
 * - A room is never deleted here, only switched off, so old sessions keep their room.
 * - Switching on / off locks the room row (SELECT ... FOR UPDATE) so it cannot interleave with scheduling a session in that room
 *   (see lockRoom). Only that ONE row is locked: independent rooms / classes never wait for each other.
 * - The link and the password are private: only `withPrivate` callers (ADMIN, STAFF with ONLINE_SESSIONS_EDIT) get them.
 */

export type Tx = Prisma.TransactionClient;

const publicSelect = {
  id: true,
  classId: true,
  platform: true,
  platformLabel: true,
  title: true,
  isActive: true,
  skyroomRoomId: true, // only turned into a yes/no (skyroomConnected) for public views
  createdAt: true,
  updatedAt: true,
  class: { select: { name: true } },
} satisfies Prisma.OnlineRoomSelect;

const adminSelect = {
  ...publicSelect,
  joinUrl: true,
  accessNote: true,
  skyroomRoomId: true,
  createdBy: { select: { firstName: true, lastName: true } },
  updatedBy: { select: { firstName: true, lastName: true } },
} satisfies Prisma.OnlineRoomSelect;

type PublicRow = Prisma.OnlineRoomGetPayload<{ select: typeof publicSelect }>;
type AdminRow = Prisma.OnlineRoomGetPayload<{ select: typeof adminSelect }>;

const fullName = (p: { firstName: string; lastName: string } | null) => (p ? `${p.firstName} ${p.lastName}` : null);

export function presentRoom(r: PublicRow): OnlineRoomView {
  return {
    id: r.id,
    classId: r.classId,
    className: r.class.name,
    platform: r.platform,
    platformLabel: r.platformLabel,
    skyroomConnected: r.skyroomRoomId !== null, // only a yes/no (the id itself stays with EDIT)
    title: r.title,
    isActive: r.isActive,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

export function presentRoomAdmin(r: AdminRow): OnlineRoomAdminView {
  return { ...presentRoom(r), joinUrl: r.joinUrl, accessNote: r.accessNote, skyroomRoomId: r.skyroomRoomId, createdBy: fullName(r.createdBy), updatedBy: fullName(r.updatedBy) };
}

type RoomAnswer = (OnlineRoomView | OnlineRoomAdminView) & { privateIncluded: boolean };
const answer = (row: PublicRow | AdminRow, withPrivate: boolean): RoomAnswer =>
  withPrivate ? { ...presentRoomAdmin(row as AdminRow), privateIncluded: true } : { ...presentRoom(row), privateIncluded: false };

/** Same idea as in the session service: a database error here can carry the private link in its text, so it is replaced. */
async function guarded<T>(what: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ApiError) throw e;
    const code = (e as { code?: unknown } | null)?.code;
    if (code === "P2002") throw ApiError.conflict(DUPLICATE_ACTIVE);
    if (code === "P2003") throw ApiError.badRequest("کلاس انتخاب‌شده دیگر وجود ندارد");
    if (code === "P2025") throw ApiError.notFound("اتاق پیدا نشد");
    console.error(`[online-rooms] ${what} failed${typeof code === "string" ? ` (${code})` : ""}; details are hidden because they may contain the private link`);
    throw new ApiError(500, "خطای داخلی سرور");
  }
}

const DUPLICATE_ACTIVE = "برای این کلاس در این بستر قبلاً یک اتاق فعال ثبت شده است؛ اتاق قبلی را ویرایش یا غیرفعال کنید";

/**
 * Locks ONE room row until the end of the surrounding transaction. Everything that decides something about "this room"
 * (schedule / move a session into it, switch it on or off) takes this lock first, so those decisions happen one after another.
 * Other rooms are not touched, so classes never wait for each other.
 * Returns the room's current state read AFTER the lock was obtained.
 */
export async function lockRoom(tx: Tx, roomId: number) {
  const rows = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM online_rooms WHERE id = ${roomId} FOR UPDATE`;
  if (rows.length === 0) throw ApiError.notFound("اتاق پیدا نشد");
  const room = await tx.onlineRoom.findUnique({ where: { id: roomId }, select: { id: true, classId: true, platform: true, platformLabel: true, isActive: true } });
  if (!room) throw ApiError.notFound("اتاق پیدا نشد");
  return room;
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/** Lists never carry the link or the password. Paged and filterable. */
export async function list(q: ListOnlineRoomsQuery) {
  const where: Prisma.OnlineRoomWhereInput = {
    ...(q.classId ? { classId: q.classId } : {}),
    ...(q.platform ? { platform: q.platform } : {}),
    ...(q.isActive !== undefined ? { isActive: q.isActive } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.onlineRoom.findMany({ where, select: publicSelect, orderBy: [{ isActive: "desc" }, { classId: "asc" }, { platform: "asc" }, { id: "desc" }], ...skipTake(q) }),
    prisma.onlineRoom.count({ where }),
  ]);
  return { items: rows.map(presentRoom), meta: buildMeta(q.page, q.limit, total) };
}

export async function getOne(id: number, withPrivate: boolean): Promise<RoomAnswer> {
  const row = withPrivate ? await prisma.onlineRoom.findUnique({ where: { id }, select: adminSelect }) : await prisma.onlineRoom.findUnique({ where: { id }, select: publicSelect });
  if (!row) throw ApiError.notFound("اتاق پیدا نشد");
  return answer(row, withPrivate);
}

/** The active room(s) of a class: at most one per platform. */
export async function activeOfClass(classId: number, withPrivate: boolean): Promise<RoomAnswer[]> {
  if (!(await prisma.schoolClass.findUnique({ where: { id: classId }, select: { id: true } }))) throw ApiError.notFound("کلاس پیدا نشد");
  const where = { classId, isActive: true };
  const orderBy = [{ platform: "asc" as const }, { id: "asc" as const }];
  const rows = withPrivate ? await prisma.onlineRoom.findMany({ where, select: adminSelect, orderBy }) : await prisma.onlineRoom.findMany({ where, select: publicSelect, orderBy });
  return rows.map((r) => answer(r, withPrivate));
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

/** Only a Skyroom room can carry a Skyroom id, and one Skyroom room is not shared by two ACTIVE school rooms (two classes could then collide in it). */
async function assertSkyroomLinkable(platform: string, skyroomRoomId: number, exceptRoomId?: number) {
  if (platform !== "SKYROOM") throw ApiError.badRequest("شناسهٔ اتاق اسکای‌روم فقط برای اتاق‌های بستر «اسکای‌روم» قابل ثبت است");
  const used = await prisma.onlineRoom.findFirst({
    where: { skyroomRoomId, isActive: true, ...(exceptRoomId ? { id: { not: exceptRoomId } } : {}) },
    select: { title: true, class: { select: { name: true } } },
  });
  if (used) throw ApiError.conflict(`این اتاق اسکای‌روم قبلاً به اتاق «${used.title}» (${used.class.name}) وصل شده است`);
}

export const create = (actorUserId: number, input: CreateOnlineRoomInput, withPrivate: boolean) => guarded("create", () => createImpl(actorUserId, input, withPrivate));

async function createImpl(actorUserId: number, input: CreateOnlineRoomInput, withPrivate: boolean) {
  if (!(await prisma.schoolClass.findUnique({ where: { id: input.classId }, select: { id: true } }))) throw ApiError.badRequest("کلاس انتخاب‌شده وجود ندارد");
  if (input.skyroomRoomId != null) await assertSkyroomLinkable(input.platform, input.skyroomRoomId);
  // No "check then insert": the unique key does the deciding, so two requests at the same moment cannot both succeed (P2002 -> 409).
  const created = await prisma.onlineRoom.create({
    data: {
      classId: input.classId,
      platform: input.platform,
      platformLabel: input.platform === "OTHER" ? input.platformLabel ?? null : null,
      title: input.title,
      joinUrl: input.joinUrl,
      accessNote: input.accessNote || null,
      skyroomRoomId: input.skyroomRoomId ?? null,
      isActive: true,
      uniqueActiveKey: roomKey(input.classId, input.platform),
      createdById: actorUserId,
      updatedById: actorUserId,
    },
    select: adminSelect,
  });
  return answer(created, withPrivate);
}

export const update = (actorUserId: number, id: number, input: UpdateOnlineRoomInput, withPrivate: boolean) => guarded("update", () => updateImpl(actorUserId, id, input, withPrivate));

async function updateImpl(actorUserId: number, id: number, input: UpdateOnlineRoomInput, withPrivate: boolean) {
  const cur = await prisma.onlineRoom.findUnique({ where: { id }, select: { id: true, platform: true, platformLabel: true } });
  if (!cur) throw ApiError.notFound("اتاق پیدا نشد");

  const data: Prisma.OnlineRoomUncheckedUpdateInput = { updatedById: actorUserId };
  if (input.title !== undefined) data.title = input.title;
  if (input.joinUrl !== undefined) data.joinUrl = input.joinUrl;
  if (input.accessNote !== undefined) data.accessNote = input.accessNote || null;
  if (input.skyroomRoomId !== undefined) {
    if (input.skyroomRoomId !== null) await assertSkyroomLinkable(cur.platform, input.skyroomRoomId, id);
    data.skyroomRoomId = input.skyroomRoomId;
  }
  if (input.platformLabel !== undefined) {
    if (cur.platform !== "OTHER") throw ApiError.badRequest("نام بستر فقط برای بستر «سایر» قابل تغییر است");
    if (!input.platformLabel) throw ApiError.badRequest("نام بستر را وارد کنید");
    data.platformLabel = input.platformLabel;
  }

  // The link / title / note are READ from the room by every session that uses it (join, details), so this one write changes them all.
  await prisma.onlineRoom.update({ where: { id }, data });
  return getOne(id, withPrivate);
}

export const deactivate = (actorUserId: number, id: number, confirmUpcoming: boolean, withPrivate: boolean) =>
  guarded("deactivate", () => deactivateImpl(actorUserId, id, confirmUpcoming, withPrivate));

async function deactivateImpl(actorUserId: number, id: number, confirmUpcoming: boolean, withPrivate: boolean) {
  await prisma.$transaction(
    async (tx) => {
      const room = await lockRoom(tx, id);
      if (!room.isActive) throw ApiError.conflict("این اتاق از قبل غیرفعال است");
      const upcoming = await tx.onlineSession.count({ where: { roomId: id, status: "SCHEDULED", endsAt: { gt: new Date() } } });
      if (upcoming > 0 && !confirmUpcoming) {
        throw new ApiError(409, `این اتاق هنوز ${upcoming} جلسهٔ برنامه‌ریزی‌شده یا در حال برگزاری دارد؛ اگر مطمئن هستید با confirmUpcoming دوباره درخواست دهید (تا فعال‌سازی دوباره یا انتقال جلسه‌ها به اتاق دیگر، ورود به آن‌ها ممکن نیست)`, "ROOM_HAS_UPCOMING");
      }
      await tx.onlineRoom.update({ where: { id }, data: { isActive: false, uniqueActiveKey: null, updatedById: actorUserId } });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted }
  );
  return getOne(id, withPrivate);
}

export const activate = (actorUserId: number, id: number, withPrivate: boolean) => guarded("activate", () => activateImpl(actorUserId, id, withPrivate));

async function activateImpl(actorUserId: number, id: number, withPrivate: boolean) {
  await prisma.$transaction(
    async (tx) => {
      const room = await lockRoom(tx, id);
      if (room.isActive) throw ApiError.conflict("این اتاق از قبل فعال است");
      // The unique key refuses a second active room of the same class + platform (P2002 -> clear 409 in `guarded`).
      await tx.onlineRoom.update({ where: { id }, data: { isActive: true, uniqueActiveKey: roomKey(room.classId, room.platform), updatedById: actorUserId } });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted }
  );
  return getOne(id, withPrivate);
}
