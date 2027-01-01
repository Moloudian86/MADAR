/**
 * Jalali (Persian) year of a date, e.g. 23 Oct 2026 -> 1405.
 * Needed because a student code starts with the Jalali ENTRY YEAR (see identifiers.ts).
 * Same conversion algorithm the frontend uses (lib/jalali.ts). Uses the date's own calendar day in UTC.
 */
export function jalaliYear(date: Date = new Date()): number {
  const gy = date.getUTCFullYear();
  const gm = date.getUTCMonth() + 1;
  const gd = date.getUTCDate();
  const gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  const gy2 = gm > 2 ? gy + 1 : gy;
  let days = 355666 + 365 * gy + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100) + Math.floor((gy2 + 399) / 400) + gd + gdm[gm - 1];
  let jy = -1595 + 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) jy += Math.floor((days - 1) / 365);
  return jy;
}
