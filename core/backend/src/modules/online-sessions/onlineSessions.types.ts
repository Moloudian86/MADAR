import { SessionPhase, StoredStatus } from "./onlineSessions.rules";

/**
 * What the API sends about online sessions and rooms.
 *
 * PUBLIC (lists, class / teacher / student views, and what students and teachers get from the plain "details" URL):
 *   NEVER contains joinUrl, accessNote, externalRoomId or externalMeta.
 * The link and the room password are sent only by
 *   - GET .../online-sessions/:id/join  (teacher / student, only inside the entry window), and
 *   - the admin-area answers (details, create, edit, cancel, complete of sessions and rooms) ONLY for ADMIN and STAFF with
 *     ONLINE_SESSIONS_EDIT, who need them to manage the room. STAFF with only VIEW / CREATE get the public view
 *     (`privateIncluded: false`).
 * A session normally uses the fixed room of its class: the link lives in the room. Old sessions (created before rooms existed)
 * may still carry their own link; `linkSource` tells which one is in use.
 */
export type Platform = "SKYROOM" | "FANOTECH" | "OTHER";

export interface OnlineSessionView {
  id: number;
  title: string;
  description: string | null;
  classId: number;
  className: string;
  /** the fixed room this session uses (null for an old session that is not attached to a room yet) */
  roomId: number | null;
  roomTitle: string | null;
  roomActive: boolean | null;
  subject: { id: number; title: string } | null;
  teacher: { id: number; name: string } | null;
  /** real moments, ISO 8601 in UTC */
  startsAt: string;
  endsAt: string;
  /** the same times on the Tehran clock */
  tehran: { date: string; startTime: string; endTime: string };
  platform: Platform;
  platformLabel: string | null;
  status: StoredStatus;
  /** computed from the time: UPCOMING / ACTIVE / ENDED (only for SCHEDULED) or CANCELLED / COMPLETED */
  phase: SessionPhase;
  /** the room opens at this moment (15 minutes before the start) */
  joinOpensAt: string;
  /** true only now: SCHEDULED, has a teacher, inside the entry window and its room is switched on */
  canJoin: boolean;
  cancelReason: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Admin-area details: the public view plus the private fields and who changed it. */
export interface OnlineSessionAdminView extends OnlineSessionView {
  /** the link in use: the room's link, or the old own link of a session without a room */
  joinUrl: string | null;
  accessNote: string | null;
  linkSource: "ROOM" | "SESSION" | "NONE";
  externalRoomId: string | null;
  createdBy: string | null;
  updatedBy: string | null;
}

/** Only a WARNING. (Two sessions in the SAME room at the same time are refused, not warned.) */
export interface OverlapWarning {
  type: "TEACHER_OVERLAP";
  sessionId: number;
  title: string;
  className: string;
  teacherName: string | null;
  startsAt: string;
  endsAt: string;
}

/** The answer of the "join" URL. */
export interface OnlineSessionJoinInfo {
  sessionId: number;
  title: string;
  platform: Platform;
  platformLabel: string | null;
  joinUrl: string;
  accessNote: string | null;
  /** true = joinUrl is a personal login link made for THIS user (name and role come from the school database; no password is needed) */
  personalized: boolean;
  /** the room closes at this moment */
  closesAt: string;
}

/** Public view of a room (lists and details for STAFF with VIEW / CREATE only): no link, no password. */
export interface OnlineRoomView {
  id: number;
  classId: number;
  className: string;
  platform: Platform;
  platformLabel: string | null;
  title: string;
  isActive: boolean;
  /** yes/no only: personal login links are used for this room (a Skyroom room id is registered) */
  skyroomConnected: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OnlineRoomAdminView extends OnlineRoomView {
  joinUrl: string;
  accessNote: string | null;
  /** numeric room id in the Skyroom account, or null (= the manual link is used) */
  skyroomRoomId: number | null;
  createdBy: string | null;
  updatedBy: string | null;
}

/** What the admin form needs, taken from ONE place so a STAFF member with only ONLINE_SESSIONS_VIEW can fill it. */
export interface OnlineSessionFormOptions {
  classes: {
    id: number;
    name: string;
    gradeLevel: number;
    academicYear: string;
    /** the active rooms of the class (public data only) */
    rooms: { id: number; platform: Platform; platformLabel: string | null; title: string }[];
  }[];
  /** only when a class is chosen (`classId`): the teachers who may teach it and the subjects usable for its grade */
  teachers: { id: number; name: string }[] | null;
  subjects: { id: number; title: string }[] | null;
}
