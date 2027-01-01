import { z } from "zod";
import { prisma } from "../../config/prisma";
import { DATE_RE, formatDay, parseDay } from "../../utils/dates";
import { optionalText } from "../../utils/validators";
import { logActivity } from "../activity/activity.service";
import { findSchoolOr404 } from "./schools.service";
import { SubscriptionView, subscriptionView } from "./subscriptionStatus";

type Owner = { id: number; displayName: string };

const day = z.string().regex(DATE_RE, "تاریخ باید به شکل YYYY-MM-DD باشد").refine((s) => { try { parseDay(s); return true; } catch { return false; } }, "تاریخ معتبر نیست");

export const subscriptionSchema = z
  .object({ status: z.enum(["TRIAL", "ACTIVE", "EXPIRED", "CANCELLED"]), planName: optionalText(100), startsAt: day, endsAt: day, notes: optionalText(500) })
  .strict()
  .refine((v) => v.endsAt >= v.startsAt, { message: "تاریخ پایان نباید قبل از تاریخ شروع باشد", path: ["endsAt"] });

export const SUBSCRIPTION_STATUS_LABELS = { TRIAL: "آزمایشی", ACTIVE: "فعال", EXPIRED: "منقضی", CANCELLED: "لغوشده" } as const;

export async function getSubscription(schoolId: number): Promise<SubscriptionView | null> {
  const s = await findSchoolOr404(schoolId);
  return s.subscription ? subscriptionView(s.subscription) : null;
}

export async function putSubscription(owner: Owner, schoolId: number, input: unknown): Promise<SubscriptionView> {
  const v = subscriptionSchema.parse(input);
  const school = await findSchoolOr404(schoolId);
  const before = school.subscription ? subscriptionView(school.subscription) : null;
  const data = { status: v.status, planName: v.planName, startsAt: parseDay(v.startsAt), endsAt: parseDay(v.endsAt), notes: v.notes };
  const unchanged = before && before.status === v.status && before.planName === v.planName && before.startsAt === v.startsAt && before.endsAt === v.endsAt && before.notes === v.notes;
  if (unchanged) return before;
  return prisma.$transaction(async (tx) => {
    const row = await tx.schoolSubscription.upsert({ where: { schoolId }, create: { schoolId, ...data }, update: data });
    const after = subscriptionView(row);
    await logActivity(tx, {
      owner, action: "SUBSCRIPTION_CHANGED", schoolId,
      summary: before ? `اشتراک مدرسهٔ «${school.name}» تغییر کرد (${SUBSCRIPTION_STATUS_LABELS[v.status]}، تا ${formatDay(row.endsAt)})` : `اشتراک برای مدرسهٔ «${school.name}» ثبت شد (${SUBSCRIPTION_STATUS_LABELS[v.status]}، تا ${formatDay(row.endsAt)})`,
      details: { before: before && { status: before.status, planName: before.planName, startsAt: before.startsAt, endsAt: before.endsAt }, after: { status: after.status, planName: after.planName, startsAt: after.startsAt, endsAt: after.endsAt } },
    });
    return after;
  });
}

