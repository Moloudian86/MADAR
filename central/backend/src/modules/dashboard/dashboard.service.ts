import { prisma } from "../../config/prisma";
import { daysBetween, todayUtc } from "../../utils/dates";
import { ENDING_SOON_DAYS } from "../schools/subscriptionStatus";

/** Real numbers from the database only. An empty database gives zeros and empty lists (the website shows empty states). */
export async function dashboard(now: Date = new Date()) {
  const today = todayUtc(now);
  const soon = new Date(today.getTime() + ENDING_SOON_DAYS * 86_400_000);
  const [grouped, ending, expiredCount, recent] = await Promise.all([
    prisma.school.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.schoolSubscription.findMany({
      where: { status: { in: ["ACTIVE", "TRIAL"] }, endsAt: { gte: today, lte: soon } },
      include: { school: { select: { id: true, name: true, status: true } } }, orderBy: [{ endsAt: "asc" }, { id: "asc" }], take: 8,
    }),
    prisma.schoolSubscription.count({ where: { OR: [{ status: "EXPIRED" }, { status: { in: ["ACTIVE", "TRIAL"] }, endsAt: { lt: today } }] } }),
    prisma.activityLog.findMany({ include: { school: { select: { id: true, name: true } } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 10 }),
  ]);
  const by = (s: string) => grouped.find((g) => g.status === s)?._count._all ?? 0;
  const counts = { total: grouped.reduce((n, g) => n + g._count._all, 0), active: by("ACTIVE"), pending: by("PENDING"), suspended: by("SUSPENDED"), inactive: by("INACTIVE") };
  const endingTotal = await prisma.schoolSubscription.count({ where: { status: { in: ["ACTIVE", "TRIAL"] }, endsAt: { gte: today, lte: soon } } });
  return {
    schools: counts,
    subscriptions: {
      endingSoonDays: ENDING_SOON_DAYS, endingSoonCount: endingTotal, expiredCount,
      endingSoon: ending.map((s) => ({ schoolId: s.school.id, schoolName: s.school.name, schoolStatus: s.school.status, endsAt: s.endsAt.toISOString().slice(0, 10), daysLeft: daysBetween(today, s.endsAt), status: s.status })),
    },
    recentActivity: recent.map((r) => ({ id: r.id, action: r.action, actorName: r.actorName, summary: r.summary, school: r.school, createdAt: r.createdAt })),
  };
}
