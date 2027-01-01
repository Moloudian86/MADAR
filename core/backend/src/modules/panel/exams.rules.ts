/**
 * When can an exam be taken? (pure code, easy to test)
 * Exam.examDate is a DATE and startTime / endTime are "HH:mm" in IRAN time (UTC+03:30, no daylight saving).
 * The SERVER clock decides, never the browser's. The whole last minute (endTime) still counts as inside.
 */
export type ExamPhase = "UPCOMING" | "OPEN" | "CLOSED";

const MIN = 60 * 1000;
const TEHRAN_OFFSET = (3 * 60 + 30) * MIN;
const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

export function examWindow(examDate: Date, startTime: string, endTime: string) {
  const midnight = examDate.getTime() - TEHRAN_OFFSET; // 00:00 Tehran of that day, as a UTC instant
  return { start: new Date(midnight + minutesOf(startTime) * MIN), end: new Date(midnight + (minutesOf(endTime) + 1) * MIN) };
}

export function phaseOf(examDate: Date, startTime: string, endTime: string, now = new Date()): ExamPhase {
  const w = examWindow(examDate, startTime, endTime);
  if (now.getTime() < w.start.getTime()) return "UPCOMING";
  return now.getTime() >= w.end.getTime() ? "CLOSED" : "OPEN";
}

/** Scores of this school are out of 20 (the same limit as the hand-entered grades). */
export const MAX_SCORE = 20;
/** 70 % -> 14 out of 20 (two decimals). */
export const scoreOfPercent = (percent: number) => Math.round(((percent / 100) * MAX_SCORE) * 100) / 100;

/**
 * Grade.term of an exam, from its date: term 1 = 1 Mehr (about 23 Sep) to the end of Dey (about 20 Jan), term 2 = the rest.
 * (The school year has no other calendar table, so the date decides.)
 */
export function termOf(examDate: Date): 1 | 2 {
  const m = examDate.getUTCMonth() + 1;
  const d = examDate.getUTCDate();
  if (m >= 10) return 1;
  if (m === 9) return d >= 23 ? 1 : 2;
  if (m === 1) return d <= 20 ? 1 : 2;
  return 2;
}
