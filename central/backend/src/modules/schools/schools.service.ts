import { Prisma, School, SchoolStatus, SchoolSubscription } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";
import { todayUtc } from "../../utils/dates";
import { escapeLike } from "../../utils/validators";
import { logActivity } from "../activity/activity.service";
import { SCHOOL_FIELD_LABELS, SCHOOL_STATUS_LABELS, SUBSCRIPTION_FILTERS, createSchoolSchema, listQuery, statusSchema, updateSchoolSchema } from "./schools.schema";
import { ENDING_SOON_DAYS, subscriptionView } from "./subscriptionStatus";

type Owner = { id: number; displayName: string };
type SchoolWithSub = School & { subscription: SchoolSubscription | null };

export function schoolDto(s: SchoolWithSub, now: Date = new Date()) {
  return {
    id: s.id, name: s.name, shortName: s.shortName, schoolType: s.schoolType, phone: s.phone, email: s.email, address: s.address, city: s.city,
    contactName: s.contactName, contactPhone: s.contactPhone, contactEmail: s.contactEmail, notes: s.notes, status: s.status,
    logoUrl: s.logoUrl, primaryColor: s.primaryColor, accentColor: s.accentColor,
    slogan: s.slogan, shortIntro: s.shortIntro, about: s.about, philosophy: s.philosophy, storyText: s.storyText,
    workingHours: s.workingHours, principalName: s.principalName, experienceYears: s.experienceYears,
    gradingMode: s.gradingMode, descriptiveMaxGrade: s.descriptiveMaxGrade,
    installationId: s.installationId, productVersion: s.productVersion, schemaVersion: s.schemaVersion, lastReportAt: s.lastReportAt,
    createdAt: s.createdAt, updatedAt: s.updatedAt, subscription: s.subscription ? subscriptionView(s.subscription, now) : null,
  };
}

const EDITABLE = ["name", "shortName", "schoolType", "phone", "email", "address", "city", "contactName", "contactPhone", "contactEmail", "notes", "logoUrl", "primaryColor", "accentColor", "slogan", "shortIntro", "about", "philosophy", "storyText", "workingHours", "principalName", "experienceYears", "gradingMode", "descriptiveMaxGrade"] as const;

function subscriptionWhere(filter: (typeof SUBSCRIPTION_FILTERS)[number], now: Date): Prisma.SchoolWhereInput {
  const today = todayUtc(now);
  const soon = new Date(today.getTime() + ENDING_SOON_DAYS * 86_400_000);
  switch (filter) {
    case "NONE": return { subscription: { is: null } };
    case "ENDING_SOON": return { subscription: { is: { status: { in: ["ACTIVE", "TRIAL"] }, endsAt: { gte: today, lte: soon } } } };
    case "EXPIRED": return { subscription: { is: { OR: [{ status: "EXPIRED" }, { status: { in: ["ACTIVE", "TRIAL"] }, endsAt: { lt: today } }] } } };
    case "CANCELLED": return { subscription: { is: { status: "CANCELLED" } } };
    default: return { subscription: { is: { status: filter, endsAt: { gte: today } } } };
  }
}

export async function listSchools(query: unknown, now: Date = new Date()) {
  const q = listQuery.parse(query);
  const and: Prisma.SchoolWhereInput[] = [];
  if (q.status) and.push({ status: q.status });
  if (q.subscription) and.push(subscriptionWhere(q.subscription, now));
  if (q.search) {
    const s = escapeLike(q.search);
    and.push({ OR: [{ name: { contains: s } }, { shortName: { contains: s } }, { city: { contains: s } }, { contactName: { contains: s } }, { phone: { contains: s } }, { installationId: { equals: q.search } }] });
  }
  const where: Prisma.SchoolWhereInput = and.length ? { AND: and } : {};
  const [total, rows] = await Promise.all([
    prisma.school.count({ where }),
    prisma.school.findMany({ where, include: { subscription: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (q.page - 1) * q.limit, take: q.limit }),
  ]);
  return { items: rows.map((r) => schoolDto(r, now)), page: q.page, limit: q.limit, total };
}

export async function findSchoolOr404(id: number): Promise<SchoolWithSub> {
  const s = await prisma.school.findUnique({ where: { id }, include: { subscription: true } });
  if (!s) throw ApiError.notFound("مدرسه پیدا نشد");
  return s;
}

export async function getSchool(id: number) {
  const s = await findSchoolOr404(id);
  const [disabledCount, codeCount] = await Promise.all([prisma.schoolDisabledFeature.count({ where: { schoolId: id } }), prisma.activationCode.count({ where: { schoolId: id } })]);
  return { ...schoolDto(s), disabledFeatureCount: disabledCount, activationCodeCount: codeCount };
}

export async function createSchool(owner: Owner, input: unknown) {
  const data = createSchoolSchema.parse(input);
  return prisma.$transaction(async (tx) => {
    const s = await tx.school.create({ data: { ...data, status: "PENDING" }, include: { subscription: true } });
    await logActivity(tx, { owner, action: "SCHOOL_CREATED", schoolId: s.id, summary: `مدرسهٔ «${s.name}» ثبت شد`, details: { name: s.name, schoolType: s.schoolType, city: s.city, contactName: s.contactName } });
    return schoolDto(s);
  });
}

export async function updateSchool(owner: Owner, id: number, input: unknown) {
  const patch = updateSchoolSchema.parse(input);
  const before = await findSchoolOr404(id);
  const changed: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of EDITABLE) {
    if (k in patch && (patch as Record<string, unknown>)[k] !== (before as Record<string, unknown>)[k]) changed[k] = { from: (before as Record<string, unknown>)[k], to: (patch as Record<string, unknown>)[k] };
  }
  if (!Object.keys(changed).length) return schoolDto(before);
  return prisma.$transaction(async (tx) => {
    const s = await tx.school.update({ where: { id }, data: Object.fromEntries(Object.entries(changed).map(([k, v]) => [k, v.to])), include: { subscription: true } });
    const labels = Object.keys(changed).map((k) => SCHOOL_FIELD_LABELS[k] ?? k).join("، ");
    await logActivity(tx, { owner, action: "SCHOOL_UPDATED", schoolId: id, summary: `اطلاعات مدرسهٔ «${s.name}» ویرایش شد (${labels})`, details: { changed: Object.fromEntries(Object.entries(changed).map(([k, v]) => [k, v])) } });
    return schoolDto(s);
  });
}

export async function changeStatus(owner: Owner, id: number, input: unknown) {
  const { status, reason } = statusSchema.parse(input);
  const before = await findSchoolOr404(id);
  if (before.status === status) throw ApiError.conflict(`وضعیت مدرسه از قبل «${SCHOOL_STATUS_LABELS[status]}» است`);
  return prisma.$transaction(async (tx) => {
    const s = await tx.school.update({ where: { id }, data: { status: status as SchoolStatus }, include: { subscription: true } });
    await logActivity(tx, { owner, action: "SCHOOL_STATUS_CHANGED", schoolId: id, summary: `وضعیت مدرسهٔ «${s.name}» از «${SCHOOL_STATUS_LABELS[before.status]}» به «${SCHOOL_STATUS_LABELS[status]}» تغییر کرد`, details: { from: before.status, to: status, reason } });
    return schoolDto(s);
  });
}

