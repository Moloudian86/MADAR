/** Whole-day dates travel as "YYYY-MM-DD" text and are stored in DATE columns (UTC midnight). */
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parseDay(s: string): Date {
  const d = new Date(`${s}T00:00:00.000Z`);
  if (!DATE_RE.test(s) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) throw new Error("invalid date");
  return d;
}
export const formatDay = (d: Date): string => d.toISOString().slice(0, 10);
export const todayUtc = (now: Date = new Date()): Date => new Date(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`);
export const daysBetween = (from: Date, to: Date): number => Math.round((to.getTime() - from.getTime()) / 86_400_000);
