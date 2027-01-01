import { Weekday } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";
import { listForStudent as examsForStudent, subjectsSummary as examSubjectsOf } from "./examTake.service";
import { listForStudent as listHomeworksForStudent, pendingBySubject, subjectsSummary as homeworkSubjectsOf } from "./homework.service";
import { effectiveMode } from "./grading";

const WEEKDAY_ORDER: Weekday[] = ["SATURDAY", "SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY"];
const teacherName = { select: { firstName: true, lastName: true } };

const average = (values: number[]) =>
  values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100 : null;

/**
 * Everything the student panel (and the parent panel, for one child) shows.
 * The caller must already have checked that the person is allowed to see this student.
 */
export async function getStudentOverview(studentId: number) {
  const student = await prisma.student.findUnique({
    where: { id: studentId },
    include: { class: { include: { homeroomTeacher: teacherName } } },
  });
  if (!student) throw ApiError.notFound("دانش‌آموز پیدا نشد");

  const classId = student.classId;

  const scheduleRows = classId
    ? await prisma.classSubject.findMany({ where: { classId }, include: { subject: true, teacher: teacherName } })
    : [];
  const schedule = scheduleRows
    .map((r) => ({
      id: r.id,
      weekday: r.weekday,
      startTime: r.startTime,
      endTime: r.endTime,
      subject: r.subject.title,
      teacher: r.teacher ? `${r.teacher.firstName} ${r.teacher.lastName}` : null,
    }))
    .sort(
      (a, b) =>
        WEEKDAY_ORDER.indexOf(a.weekday ?? "THURSDAY") - WEEKDAY_ORDER.indexOf(b.weekday ?? "THURSDAY") ||
        (a.startTime ?? "").localeCompare(b.startTime ?? "")
    );

  // Grading mode of the student's grade: OFF hides every grade; otherwise only the grades of the
  // student's current class academic year are shown (older years stay in the database, untouched).
  const gradingMode = await effectiveMode(student.gradeLevel);
  const gradeRows =
    gradingMode === "OFF"
      ? []
      : await prisma.grade.findMany({
          where: { studentId, ...(student.class ? { academicYear: student.class.academicYear } : {}) },
          include: { subject: true, exam: { select: { title: true } } },
          orderBy: { createdAt: "desc" },
        });
  const grades = gradeRows.map((g) => ({
    id: g.id,
    subjectId: g.subjectId,
    subject: g.subject.title,
    term: g.term,
    examType: g.examType,
    academicYear: g.academicYear,
    score: g.score === null ? null : Number(g.score), // null in descriptive grading (see `level`)
    level: g.level, // descriptive level; null in numeric grading
    examId: g.examId,
    title: g.exam?.title ?? null, // the title of the online exam (Exam.title); null = a hand-entered grade
    createdAt: g.createdAt,
  }));

  // The subject categories of the grades page: every lesson of the student's class (even with no grade yet: count 0) + any lesson that already has a grade.
  const gradeSubjectMap = new Map<number, { subjectId: number; subject: string; total: number }>();
  if (gradingMode !== "OFF") for (const r of scheduleRows) gradeSubjectMap.set(r.subjectId, { subjectId: r.subjectId, subject: r.subject.title, total: 0 });
  for (const g of grades) {
    const cur = gradeSubjectMap.get(g.subjectId) ?? { subjectId: g.subjectId, subject: g.subject, total: 0 };
    gradeSubjectMap.set(g.subjectId, { ...cur, total: cur.total + 1 });
  }
  const gradeSubjects = [...gradeSubjectMap.values()].sort((a, b) => a.subject.localeCompare(b.subject, "fa"));

  // Report card: average score per subject for each term. Only NUMERIC scores count:
  // a descriptive level has no number to average (its subject still appears, with null averages).
  const bySubject = new Map<number, { subject: string; t1: number[]; t2: number[] }>();
  for (const g of grades) {
    const row = bySubject.get(g.subjectId) ?? { subject: g.subject, t1: [], t2: [] };
    if (g.score !== null) (g.term === 1 ? row.t1 : row.t2).push(g.score);
    bySubject.set(g.subjectId, row);
  }
  const reportSubjects = [...bySubject.values()].map((r) => ({
    subject: r.subject,
    term1: average(r.t1),
    term2: average(r.t2),
  }));
  const reportCard = {
    subjects: reportSubjects,
    term1Average: average(reportSubjects.flatMap((r) => (r.term1 === null ? [] : [r.term1]))),
    term2Average: average(reportSubjects.flatMap((r) => (r.term2 === null ? [] : [r.term2]))),
  };

  const attendanceRows = await prisma.attendance.findMany({
    where: { studentId },
    orderBy: { date: "desc" },
    take: 120,
  });
  const attendance = {
    records: attendanceRows.map((a) => ({ id: a.id, date: a.date, status: a.status, note: a.note })),
    summary: {
      present: attendanceRows.filter((a) => a.status === "PRESENT").length,
      absent: attendanceRows.filter((a) => a.status === "ABSENT").length,
      late: attendanceRows.filter((a) => a.status === "LATE").length,
      excused: attendanceRows.filter((a) => a.status === "EXCUSED").length,
    },
  };

  const homeworks = await listHomeworksForStudent(studentId, classId);
  const homeworkPending = await pendingBySubject(studentId, classId);

  return {
    student: {
      id: student.id,
      firstName: student.firstName,
      lastName: student.lastName,
      nationalCode: student.nationalCode,
      birthDate: student.birthDate,
      gradeLevel: student.gradeLevel,
      fatherName: student.fatherName,
      class: student.class
        ? {
            id: student.class.id,
            name: student.class.name,
            academicYear: student.class.academicYear,
            homeroomTeacher: student.class.homeroomTeacher
              ? `${student.class.homeroomTeacher.firstName} ${student.class.homeroomTeacher.lastName}`
              : null,
          }
        : null,
    },
    schedule,
    exams: await examsForStudent(studentId, classId),
    gradingMode, // effective mode of this student's grade: OFF | DESCRIPTIVE | NUMERIC
    grades,
    gradeSubjects,
    reportCard,
    attendance,
    homeworks,
    homeworkPending,
    homeworkSubjects: await homeworkSubjectsOf(studentId, classId),
    examSubjects: await examSubjectsOf(studentId, classId),
  };
}
