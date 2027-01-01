import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";
import { z } from "zod";
import { saveAttendanceSchema, saveGradeSchema, saveGradesBatchSchema, toDate } from "./teacher.schema";
import { DescriptiveLevel, ExamType } from "@prisma/client";
import { assertGradingEnabled, validateGradeValue } from "./grading";

/** The teacher row that belongs to the logged-in user. */
export async function getMyTeacherId(userId: number) {
  const t = await prisma.teacher.findUnique({ where: { userId }, select: { id: true } });
  if (!t) throw ApiError.notFound("پروندهٔ معلم برای این حساب ثبت نشده است");
  return t.id;
}

/** A teacher may open a class if he is its homeroom teacher OR teaches any subject in it. */
async function assertClassAccess(teacherId: number, classId: number) {
  const cls = await prisma.schoolClass.findFirst({
    where: {
      id: classId,
      OR: [{ homeroomTeacherId: teacherId }, { teachingAssignments: { some: { teacherId } } }, { classSubjects: { some: { teacherId } } }],
    },
    select: { id: true },
  });
  if (!cls) throw ApiError.forbidden("شما به این کلاس دسترسی ندارید");
}

/**
 * Grades and homework are only allowed for subjects this teacher really teaches in that class:
 * he is the homeroom teacher of the class (then every subject of the class is his), OR an admin assigned
 * him to this class + subject (TeachingAssignment), OR a legacy timetable row names him for it.
 */
export async function assertTeachesSubject(teacherId: number, classId: number, subjectId: number) {
  const cls = await prisma.schoolClass.findFirst({
    where: {
      id: classId,
      OR: [
        { homeroomTeacherId: teacherId },
        { teachingAssignments: { some: { subjectId, teacherId } } },
        { classSubjects: { some: { subjectId, teacherId } } },
      ],
    },
    select: { id: true },
  });
  if (!cls) throw ApiError.forbidden("شما این درس را در این کلاس تدریس نمی‌کنید");
}

export async function listMyClasses(teacherId: number) {
  const classes = await prisma.schoolClass.findMany({
    where: {
      OR: [{ homeroomTeacherId: teacherId }, { teachingAssignments: { some: { teacherId } } }, { classSubjects: { some: { teacherId } } }],
    },
    include: {
      _count: { select: { students: true } },
      classSubjects: { where: { teacherId }, include: { subject: true } },
      teachingAssignments: { where: { teacherId }, include: { subject: true } },
    },
    orderBy: [{ gradeLevel: "asc" }, { name: "asc" }],
  });
  // The homeroom teacher teaches EVERY active subject of his class grade, even without an assignment row.
  const homeroomGrades = [...new Set(classes.filter((c) => c.homeroomTeacherId === teacherId).map((c) => c.gradeLevel))];
  const gradeSubjects = homeroomGrades.length
    ? await prisma.subject.findMany({
        where: { isActive: true, OR: [{ gradeLevel: null }, { gradeLevel: { in: homeroomGrades } }] },
        select: { id: true, title: true, gradeLevel: true },
        orderBy: [{ title: "asc" }, { id: "asc" }],
      })
    : [];
  return classes.map((c) => {
    const subjects = new Map<number, string>();
    for (const a of c.teachingAssignments) subjects.set(a.subjectId, a.subject.title);
    for (const cs of c.classSubjects) subjects.set(cs.subjectId, cs.subject.title);
    if (c.homeroomTeacherId === teacherId) {
      for (const sub of gradeSubjects) if (sub.gradeLevel === null || sub.gradeLevel === c.gradeLevel) subjects.set(sub.id, sub.title);
    }
    return {
      id: c.id,
      name: c.name,
      gradeLevel: c.gradeLevel,
      academicYear: c.academicYear,
      studentCount: c._count.students,
      isHomeroom: c.homeroomTeacherId === teacherId,
      subjects: [...subjects].map(([id, title]) => ({ id, title })),
    };
  });
}

export async function listClassStudents(teacherId: number, classId: number) {
  await assertClassAccess(teacherId, classId);
  return prisma.student.findMany({
    where: { classId, isActive: true },
    select: { id: true, firstName: true, lastName: true },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
}

export async function mySchedule(teacherId: number) {
  // Only timed timetable rows: an assignment without a weekday/time is not a lesson in the weekly schedule.
  const rows = await prisma.classSubject.findMany({ where: { teacherId, weekday: { not: null } }, include: { subject: true, class: true } });
  return rows.map((r) => ({
    id: r.id,
    weekday: r.weekday,
    startTime: r.startTime,
    endTime: r.endTime,
    subject: r.subject.title,
    className: r.class.name,
  }));
}

export async function getAttendance(teacherId: number, classId: number, date: string) {
  await assertClassAccess(teacherId, classId);
  return prisma.attendance.findMany({
    where: { date: toDate(date), student: { classId } },
    select: { studentId: true, status: true, note: true },
  });
}

export async function saveAttendance(teacherId: number, classId: number, input: z.infer<typeof saveAttendanceSchema>) {
  await assertClassAccess(teacherId, classId);

  // Every student in the request must really be in this class.
  const ids = [...new Set(input.records.map((r) => r.studentId))];
  const inClass = await prisma.student.count({ where: { id: { in: ids }, classId } });
  if (inClass !== ids.length) throw ApiError.badRequest("دانش‌آموزی در این کلاس نیست");

  const date = toDate(input.date);
  await prisma.$transaction(
    input.records.map((r) =>
      prisma.attendance.upsert({
        where: { studentId_date: { studentId: r.studentId, date } },
        create: { studentId: r.studentId, date, status: r.status, note: r.note ?? null },
        update: { status: r.status, note: r.note ?? null },
      })
    )
  );
  return { saved: input.records.length };
}

/**
 * Hand-entered grades of one class / subject / term, for the class's OWN academic year.
 * `mode` is the effective grading mode of the class grade (DESCRIPTIVE or NUMERIC); OFF answers 403.
 * Each student carries both maps: `scores` (numeric) and `levels` (descriptive), keyed by exam type.
 */
export async function listGrades(teacherId: number, classId: number, subjectId: number, term: number) {
  await assertClassAccess(teacherId, classId);
  await assertTeachesSubject(teacherId, classId, subjectId);
  const cls = await prisma.schoolClass.findUnique({ where: { id: classId }, select: { gradeLevel: true, academicYear: true } });
  if (!cls) throw ApiError.notFound("کلاس پیدا نشد");
  const mode = await assertGradingEnabled(cls.gradeLevel);

  const students = await prisma.student.findMany({
    where: { classId, isActive: true },
    select: {
      id: true, firstName: true, lastName: true,
      grades: { where: { subjectId, term, examId: null, academicYear: cls.academicYear } },
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
  return {
    mode,
    academicYear: cls.academicYear,
    students: students.map((st) => {
      const scores: Partial<Record<ExamType, number>> = {};
      const levels: Partial<Record<ExamType, DescriptiveLevel>> = {};
      for (const g of st.grades) {
        if (g.score !== null) scores[g.examType] = Number(g.score);
        if (g.level !== null) levels[g.examType] = g.level;
      }
      return { studentId: st.id, firstName: st.firstName, lastName: st.lastName, scores, levels };
    }),
  };
}

/** The class (grade + academic year) a grade belongs to, after checking the teacher really teaches the subject there. */
async function gradeClassOf(teacherId: number, classId: number, subjectId: number) {
  await assertTeachesSubject(teacherId, classId, subjectId);
  const cls = await prisma.schoolClass.findUnique({ where: { id: classId }, select: { gradeLevel: true, academicYear: true } });
  if (!cls) throw ApiError.notFound("کلاس پیدا نشد");
  const mode = await assertGradingEnabled(cls.gradeLevel); // OFF -> 403, nothing is saved
  return { ...cls, mode };
}

/**
 * One grade per student / subject / term / exam type / academic year: saving again simply changes it.
 * The value must match the grading mode of the class grade (score XOR level; see grading.ts).
 */
export async function saveGrade(teacherId: number, input: z.infer<typeof saveGradeSchema>) {
  const student = await prisma.student.findUnique({ where: { id: input.studentId }, select: { classId: true } });
  if (!student?.classId) throw ApiError.notFound("دانش‌آموز پیدا نشد");
  const cls = await gradeClassOf(teacherId, student.classId, input.subjectId);
  const value = validateGradeValue(cls.mode, input);

  const existing = await prisma.grade.findFirst({
    where: {
      studentId: input.studentId, subjectId: input.subjectId, term: input.term, examType: input.examType,
      academicYear: cls.academicYear, examId: null, // examId null = hand-entered (an online exam grade is never overwritten here)
    },
  });
  const row = existing
    ? await prisma.grade.update({ where: { id: existing.id }, data: { ...value, recordedById: teacherId } })
    : await prisma.grade.create({
        data: {
          studentId: input.studentId, subjectId: input.subjectId, term: input.term, examType: input.examType,
          academicYear: cls.academicYear, ...value, recordedById: teacherId,
        },
      });
  return { id: row.id, score: row.score === null ? null : Number(row.score), level: row.level, academicYear: row.academicYear };
}

/**
 * Saves / changes / deletes many hand-entered grades at once, all or nothing (one transaction). Same rules as saveGrade:
 * the teacher must teach the subject in the class, every student must sit in that class, online-exam grades (examId set) are never touched.
 * Each change is {studentId, examType, score, level}: score XOR level per the grading mode; both null = delete.
 * One grade per student / exam type: the same pair listed twice keeps the last value, and an existing row is changed (never duplicated).
 */
export async function saveGradesBatch(teacherId: number, input: z.infer<typeof saveGradesBatchSchema>) {
  await assertClassAccess(teacherId, input.classId);
  const cls = await gradeClassOf(teacherId, input.classId, input.subjectId);
  const last = new Map<string, (typeof input.changes)[number]>();
  for (const c of input.changes) last.set(`${c.studentId}:${c.examType}`, c);
  const changes = [...last.values()];
  const ids = [...new Set(changes.map((c) => c.studentId))];
  const inClass = await prisma.student.count({ where: { id: { in: ids }, classId: input.classId } });
  if (inClass !== ids.length) throw ApiError.badRequest("دانش‌آموز انتخاب‌شده در این کلاس نیست");
  // Validate every value BEFORE opening the transaction, so a bad value saves nothing.
  const prepared = changes.map((c) => ({
    studentId: c.studentId,
    examType: c.examType,
    value: c.score == null && c.level == null ? null : validateGradeValue(cls.mode, c),
  }));

  return prisma.$transaction(async (tx) => {
    let saved = 0, deleted = 0;
    for (const c of prepared) {
      const where = {
        studentId: c.studentId, subjectId: input.subjectId, term: input.term, examType: c.examType,
        academicYear: cls.academicYear, examId: null,
      };
      const existing = await tx.grade.findFirst({ where });
      if (c.value === null) {
        if (existing) { await tx.grade.delete({ where: { id: existing.id } }); deleted++; }
      } else if (existing) {
        const sameScore = (existing.score === null ? null : Number(existing.score)) === c.value.score;
        if (!sameScore || existing.level !== c.value.level) {
          await tx.grade.update({ where: { id: existing.id }, data: { ...c.value, recordedById: teacherId } });
          saved++;
        }
      } else {
        await tx.grade.create({
          data: {
            studentId: c.studentId, subjectId: input.subjectId, term: input.term, examType: c.examType,
            academicYear: cls.academicYear, ...c.value, recordedById: teacherId,
          },
        });
        saved++;
      }
    }
    return { saved, deleted };
  });
}
