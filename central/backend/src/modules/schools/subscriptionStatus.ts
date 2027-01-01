import { SubscriptionStatus } from "@prisma/client";
import { daysBetween, formatDay, todayUtc } from "../../utils/dates";

export const ENDING_SOON_DAYS = 30;

export interface SubscriptionView {
  status: SubscriptionStatus;
  /** what the contract really is today: an ACTIVE / TRIAL subscription whose last day has passed is EXPIRED */
  effectiveStatus: SubscriptionStatus;
  planName: string | null;
  startsAt: string;
  endsAt: string;
  notes: string | null;
  /** days from today to the last day (negative = already over) */
  daysLeft: number;
  endingSoon: boolean;
}

export function effectiveStatus(s: { status: SubscriptionStatus; endsAt: Date }, now: Date = new Date()): SubscriptionStatus {
  return (s.status === "ACTIVE" || s.status === "TRIAL") && s.endsAt < todayUtc(now) ? "EXPIRED" : s.status;
}

export function subscriptionView(s: { status: SubscriptionStatus; planName: string | null; startsAt: Date; endsAt: Date; notes: string | null }, now: Date = new Date()): SubscriptionView {
  const eff = effectiveStatus(s, now);
  const daysLeft = daysBetween(todayUtc(now), s.endsAt);
  return {
    status: s.status, effectiveStatus: eff, planName: s.planName, startsAt: formatDay(s.startsAt), endsAt: formatDay(s.endsAt), notes: s.notes,
    daysLeft, endingSoon: (eff === "ACTIVE" || eff === "TRIAL") && daysLeft >= 0 && daysLeft <= ENDING_SOON_DAYS,
  };
}
