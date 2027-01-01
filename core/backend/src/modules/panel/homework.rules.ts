/**
 * Homework time rules (pure code, easy to test).
 * Homework.dueDate holds only a DATE. The whole due day counts as "on time": the deadline is the END of that day
 * in Iran time (UTC+03:30, no daylight saving), i.e. 23:59:59 Tehran.
 */
export type SubmissionStatus = "NOT_SUBMITTED" | "SUBMITTED" | "LATE";

const DAY = 24 * 60 * 60 * 1000;
const TEHRAN_OFFSET = (3 * 60 + 30) * 60 * 1000;

export const deadlineOf = (dueDate: Date) => new Date(dueDate.getTime() + DAY - TEHRAN_OFFSET);

export function statusOf(dueDate: Date, submittedAt: Date | null | undefined): SubmissionStatus {
  if (!submittedAt) return "NOT_SUBMITTED";
  return submittedAt.getTime() > deadlineOf(dueDate).getTime() ? "LATE" : "SUBMITTED";
}

export const isPastDeadline = (dueDate: Date, now = new Date()) => now.getTime() > deadlineOf(dueDate).getTime();
