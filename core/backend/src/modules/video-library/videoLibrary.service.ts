import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";
import { assertTeachesSubject } from "../panel/teacher.service";
import { buildCategories, universeOf } from "../panel/subjectCategories";
import { aparatEmbedUrl, aparatWatchUrl, parseAparatInput } from "./videoLibrary.rules";

/**
 * Video library: only TEXT is stored (title, description, Aparat id, class, subject, who registered it, status).
 * No video file, Buffer or Base64 is ever received or saved. The player address is rebuilt from the Aparat id on every read.
 */

export type Scope = { kind: "admin" } | { kind: "teacher"; teacherId: number };

const include = {
  class: { select: { id: true, name: true } },
  subject: { select: { id: true, title: true } },
  teacher: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.LessonVideoInclude;
type Row = Prisma.LessonVideoGetPayload<{ include: typeof include }>;

function shape(v: Row) {
  return {
    id: v.id,
    title: v.title,
    description: v.description,
    aparatHash: v.aparatHash,
    embedUrl: aparatEmbedUrl(v.aparatHash),
    watchUrl: aparatWatchUrl(v.aparatHash),
    isPublished: v.isPublished,
    classId: v.classId,
    className: v.class.name,
    subjectId: v.subjectId,
    subjectTitle: v.subject.title,
    teacherId: v.teacherId,
    teacherName: v.teacher ? `${v.teacher.firstName} ${v.teacher.lastName}` : null,
    createdAt: v.createdAt,
    updatedAt: v.updatedAt,
  };
}

function hashOf(input: string): string {
  const r = parseAparatInput(input);
  if (!r.ok) throw ApiError.badRequest(r.error);
  return r.hash;
}

/** The subject must really be taught in that class. Returns the teacher of that lesson (may be null). */
async function lessonOf(classId: number, subjectId: number) {
  const cs = await prisma.classSubject.findFirst({ where: { classId, subjectId }, select: { teacherId: true } });
  if (!cs) throw ApiError.badRequest("این درس در این کلاس تعریف نشده است");
  return cs.teacherId;
}

export async function create(scope: Scope, data: { title: string; description?: string | null; classId: number; subjectId: number; aparat: string; isPublished?: boolean }) {
  const aparatHash = hashOf(data.aparat);
  let teacherId: number | null;
  if (scope.kind === "teacher") {
    await assertTeachesSubject(scope.teacherId, data.classId, data.subjectId); // 403 for a class / lesson that is not his
    teacherId = scope.teacherId;
  } else {
    teacherId = await lessonOf(data.classId, data.subjectId);
  }
  const row = await prisma.lessonVideo.create({
    data: {
      title: data.title, description: data.description || null, aparatHash,
      classId: data.classId, subjectId: data.subjectId, teacherId,
      isPublished: data.isPublished ?? true,
    },
    include,
  });
  return shape(row);
}

async function load(scope: Scope, id: number) {
  const row = await prisma.lessonVideo.findUnique({ where: { id }, include });
  // A teacher gets "not found" for the videos of others (does not reveal that they exist).
  if (!row || (scope.kind === "teacher" && row.teacherId !== scope.teacherId)) throw ApiError.notFound("فیلم پیدا نشد");
  return row;
}

export async function update(scope: Scope, id: number, data: { title?: string; description?: string | null; classId?: number; subjectId?: number; aparat?: string; isPublished?: boolean }) {
  const cur = await load(scope, id);
  const classId = data.classId ?? cur.classId;
  const subjectId = data.subjectId ?? cur.subjectId;
  const moved = classId !== cur.classId || subjectId !== cur.subjectId;
  const patch: Prisma.LessonVideoUncheckedUpdateInput = {};
  if (moved) {
    if (scope.kind === "teacher") await assertTeachesSubject(scope.teacherId, classId, subjectId);
    else patch.teacherId = await lessonOf(classId, subjectId);
    patch.classId = classId;
    patch.subjectId = subjectId;
  }
  if (data.title !== undefined) patch.title = data.title;
  if (data.description !== undefined) patch.description = data.description || null;
  if (data.aparat !== undefined) patch.aparatHash = hashOf(data.aparat);
  if (data.isPublished !== undefined) patch.isPublished = data.isPublished;
  const row = await prisma.lessonVideo.update({ where: { id }, data: patch, include });
  return shape(row);
}

export async function remove(scope: Scope, id: number) {
  await load(scope, id);
  await prisma.lessonVideo.delete({ where: { id } });
}

export async function listAdmin(f: { classId?: number; teacherId?: number; subjectId?: number; isPublished?: "true" | "false"; q?: string }) {
  const where: Prisma.LessonVideoWhereInput = {};
  if (f.classId) where.classId = f.classId;
  if (f.teacherId) where.teacherId = f.teacherId;
  if (f.subjectId) where.subjectId = f.subjectId;
  if (f.isPublished) where.isPublished = f.isPublished === "true";
  if (f.q) where.title = { contains: f.q };
  const rows = await prisma.lessonVideo.findMany({ where, include, orderBy: { createdAt: "desc" }, take: 500 });
  return rows.map(shape);
}

export async function listTeacher(teacherId: number, f: { classId?: number; subjectId?: number }) {
  const where: Prisma.LessonVideoWhereInput = { teacherId };
  if (f.classId) where.classId = f.classId;
  if (f.subjectId) where.subjectId = f.subjectId;
  const rows = await prisma.lessonVideo.findMany({ where, include, orderBy: { createdAt: "desc" }, take: 500 });
  return rows.map(shape);
}

/** A student sees ONLY published videos of HIS class (the class comes from his own student row, never from the request). */
export async function listForStudent(studentId: number) {
  const me = { classId: await classOfStudent(studentId) };
  if (!me.classId) return [];
  const rows = await prisma.lessonVideo.findMany({
    where: { classId: me.classId, isPublished: true },
    include, orderBy: [{ createdAt: "desc" }], take: 500,
  });
  // no registrar details for students
  return rows.map((r) => {
    const { teacherId: _t, teacherName: _n, isPublished: _p, ...rest } = shape(r);
    return rest;
  });
}

/**
 * Subject categories of the videos a person may see (one per real subject with its count; subjects without a video are listed with 0).
 * Admin: all videos. Teacher: only his own. Student / parent: only the published videos of the child's class. `classId` narrows admin / teacher.
 */
export async function subjectCategories(who: { kind: "admin" } | { kind: "teacher"; teacherId: number } | { kind: "student"; classId: number | null }, classId?: number) {
  const where: Prisma.LessonVideoWhereInput =
    who.kind === "admin" ? { ...(classId ? { classId } : {}) }
    : who.kind === "teacher" ? { teacherId: who.teacherId, ...(classId ? { classId } : {}) }
    : { classId: who.classId ?? -1, isPublished: true };
  const grouped = await prisma.lessonVideo.groupBy({ by: ["subjectId"], where, _count: { _all: true } });
  const universe = who.kind === "admin" ? universeOf.admin(classId) : who.kind === "teacher" ? universeOf.teacher(who.teacherId, classId) : universeOf.classOf(who.classId);
  return buildCategories(universe, grouped.map((g) => ({ subjectId: g.subjectId, count: g._count._all })));
}

/** The class a student sits in (read from the database on every request). */
export async function classOfStudent(studentId: number) {
  return (await prisma.student.findUnique({ where: { id: studentId }, select: { classId: true } }))?.classId ?? null;
}

/** For the admin form / filters: every class with the lessons taught in it (and who teaches each). Needs only VIDEO_LIBRARY_VIEW, so STAFF do not need other permissions. */
export async function adminOptions() {
  const classes = await prisma.schoolClass.findMany({
    orderBy: [{ gradeLevel: "asc" }, { name: "asc" }],
    select: { id: true, name: true, classSubjects: { select: { subject: { select: { id: true, title: true } }, teacher: { select: { id: true, firstName: true, lastName: true } } } } },
  });
  return classes.map((c) => {
    const seen = new Map<number, { id: number; title: string; teacherId: number | null; teacherName: string | null }>();
    for (const cs of c.classSubjects) {
      const cur = seen.get(cs.subject.id);
      if (!cur || (!cur.teacherId && cs.teacher)) seen.set(cs.subject.id, { id: cs.subject.id, title: cs.subject.title, teacherId: cs.teacher?.id ?? null, teacherName: cs.teacher ? `${cs.teacher.firstName} ${cs.teacher.lastName}` : null });
    }
    return { id: c.id, name: c.name, subjects: [...seen.values()].sort((a, b) => a.title.localeCompare(b.title, "fa")) };
  });
}
