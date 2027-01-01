/**
 * Pure rules of the online classes (no database, no Express), so they are easy to test.
 *
 * TIME: dates and times are typed in Tehran time (like the exam timetable) and stored in the database as UTC.
 * ACTIVE is never stored: "running now" is worked out from startsAt / endsAt (see computePhase).
 */

export const TEHRAN_TZ = "Asia/Tehran";

/** The room opens this many minutes before the start. It closes at the end time. */
export const JOIN_OPENS_BEFORE_MINUTES = 15;
export const MIN_DURATION_MINUTES = 5;
export const MAX_DURATION_MINUTES = 12 * 60;

const MINUTE = 60_000;

// ---------------------------------------------------------------------------
// Tehran <-> UTC
// ---------------------------------------------------------------------------

const tehranParts = new Intl.DateTimeFormat("en-GB", {
  timeZone: TEHRAN_TZ,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

/** The wall clock of Tehran at this moment: { date: "2026-11-09", time: "08:00" }. */
export function toTehran(d: Date): { date: string; time: string } {
  const p: Record<string, string> = {};
  for (const part of tehranParts.formatToParts(d)) p[part.type] = part.value;
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** "2026-11-09" must be a REAL calendar day (2026-02-31 is refused). */
export function isRealDate(date: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

/** Tehran wall clock ("2026-11-09", "08:00") -> the real moment (a Date, i.e. UTC inside). Does not depend on the server's own time zone. */
export function tehranToUtc(date: string, time: string): Date {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const wanted = Date.UTC(y, mo - 1, d, h, mi);
  // First guess: Tehran is UTC+03:30 now; then let Intl correct it (so a future change of the offset rule still works).
  let guess = wanted - 210 * MINUTE;
  for (let i = 0; i < 3; i++) {
    const t = toTehran(new Date(guess));
    const [ty, tmo, td] = t.date.split("-").map(Number);
    const [th, tmi] = t.time.split(":").map(Number);
    const shown = Date.UTC(ty, tmo - 1, td, th, tmi);
    if (shown === wanted) break;
    guess += wanted - shown;
  }
  return new Date(guess);
}

export const minutesBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / MINUTE);

// ---------------------------------------------------------------------------
// Link (HTTPS only)
// ---------------------------------------------------------------------------

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/**
 * Returns the cleaned link, or a Persian error message.
 * Only https; no username / password inside the link; the host must be a real domain name (no localhost, no IP address).
 */
export function checkJoinUrl(raw: string): { ok: true; url: string } | { ok: false; message: string } {
  const value = raw.trim();
  if (value.length === 0 || value.length > 1000) return { ok: false, message: "لینک ورود باید حداکثر ۱۰۰۰ نویسه باشد" };
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    return { ok: false, message: "لینک ورود نامعتبر است" };
  }
  if (u.protocol !== "https:") return { ok: false, message: "لینک ورود باید با https:// شروع شود" };
  if (u.username || u.password) return { ok: false, message: "لینک ورود نباید شامل نام کاربری یا رمز عبور باشد" };
  const host = u.hostname.toLowerCase();
  if (!host.includes(".") || host.startsWith("[") || IPV4.test(host) || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    return { ok: false, message: "آدرس لینک ورود معتبر نیست (باید نام دامنهٔ واقعی باشد)" };
  }
  return { ok: true, url: u.toString() };
}

// ---------------------------------------------------------------------------
// Phase and entry window (never stored)
// ---------------------------------------------------------------------------

export type StoredStatus = "SCHEDULED" | "CANCELLED" | "COMPLETED";
/** UPCOMING / ACTIVE / ENDED exist only for SCHEDULED sessions. ENDED = the time is over but nobody marked it COMPLETED yet. */
export type SessionPhase = "UPCOMING" | "ACTIVE" | "ENDED" | "CANCELLED" | "COMPLETED";

export function computePhase(s: { status: StoredStatus; startsAt: Date; endsAt: Date }, now: Date): SessionPhase {
  if (s.status === "CANCELLED") return "CANCELLED";
  if (s.status === "COMPLETED") return "COMPLETED";
  if (now < s.startsAt) return "UPCOMING";
  if (now < s.endsAt) return "ACTIVE";
  return "ENDED";
}

export const joinOpensAt = (startsAt: Date) => new Date(startsAt.getTime() - JOIN_OPENS_BEFORE_MINUTES * MINUTE);

export type JoinRefusal = "CANCELLED" | "COMPLETED" | "NO_TEACHER" | "NOT_YET" | "ENDED" | "NO_ROOM" | "ROOM_INACTIVE";
export type JoinDecision = { allowed: true } | { allowed: false; reason: JoinRefusal; message: string };

/**
 * May a student / teacher receive the link now? Only a SCHEDULED session with a teacher, from 15 minutes before the start
 * until the end, whose room is switched on and has a link.
 * `roomInactive`: the session's fixed room was switched off. `noLink`: there is no link at all (no room and no old own link).
 */
export function decideJoin(
  s: { status: StoredStatus; startsAt: Date; endsAt: Date; teacherId: number | null; roomInactive?: boolean; noLink?: boolean },
  now: Date
): JoinDecision {
  if (s.status === "CANCELLED") return { allowed: false, reason: "CANCELLED", message: "این جلسه لغو شده است" };
  if (s.status === "COMPLETED") return { allowed: false, reason: "COMPLETED", message: "این جلسه برگزار شده و پایان یافته است" };
  if (s.teacherId === null) return { allowed: false, reason: "NO_TEACHER", message: "برای این جلسه هنوز دبیری مشخص نشده است" };
  if (now < joinOpensAt(s.startsAt)) return { allowed: false, reason: "NOT_YET", message: `ورود به جلسه از ${JOIN_OPENS_BEFORE_MINUTES} دقیقه قبل از شروع امکان‌پذیر است` };
  if (now >= s.endsAt) return { allowed: false, reason: "ENDED", message: "زمان این جلسه به پایان رسیده است" };
  if (s.roomInactive) return { allowed: false, reason: "ROOM_INACTIVE", message: "اتاق این جلسه غیرفعال شده است؛ با مدیر مدرسه تماس بگیرید" };
  if (s.noLink) return { allowed: false, reason: "NO_ROOM", message: "برای این جلسه اتاقی ثبت نشده است؛ با مدیر مدرسه تماس بگیرید" };
  return { allowed: true };
}

// ---------------------------------------------------------------------------
// Rooms
// ---------------------------------------------------------------------------

/**
 * The value kept in OnlineRoom.uniqueActiveKey: it exists ONLY while the room is active, so the database's unique index allows one
 * active room per (class, platform) and any number of switched-off ones (NULL does not clash with NULL).
 */
export const roomKey = (classId: number, platform: string) => `${classId}:${platform}`;

// ---------------------------------------------------------------------------
// Overlap (a WARNING, never an error: parallel sessions are allowed)
// ---------------------------------------------------------------------------

export const overlaps = (a: { startsAt: Date; endsAt: Date }, b: { startsAt: Date; endsAt: Date }) => a.startsAt < b.endsAt && b.startsAt < a.endsAt;
