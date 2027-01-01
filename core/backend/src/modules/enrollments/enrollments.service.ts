import { EnrollmentStatus, Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";
import { buildMeta, skipTake } from "../../utils/pagination";
import { assertUsable } from "../panel/gradeLevels.service";
import { approveEnrollment, ApprovalOptions } from "./enrollments.approval.service";

export async function create(data: Prisma.EnrollmentUncheckedCreateInput) {
  await assertUsable(data.gradeLevel); // the grade must be in the school's own (dynamic) list and active
  try {
    const row = await prisma.enrollment.create({ data });
    // The visitor only gets a tiny receipt back, never the stored personal data.
    return { id: row.id, status: row.status, createdAt: row.createdAt };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw ApiError.conflict("برای این کد ملی قبلاً درخواست ثبت‌نام ثبت شده است");
    }
    throw err;
  }
}

/** The student that was created from each enrollment (found by the national code, which is unique in both tables). */
async function withStudents<T extends { nationalCode: string }>(rows: T[]) {
  const students = rows.length
    ? await prisma.student.findMany({
        where: { nationalCode: { in: rows.map((r) => r.nationalCode) } },
        select: { id: true, nationalCode: true, studentCode: true },
      })
    : [];
  const byCode = new Map(students.map((s) => [s.nationalCode, { id: s.id, studentCode: s.studentCode }]));
  return rows.map((r) => ({ ...r, student: byCode.get(r.nationalCode) ?? null }));
}

export async function adminList(q: { page: number; limit: number; status?: EnrollmentStatus; search?: string }) {
  const where: Prisma.EnrollmentWhereInput = {
    ...(q.status ? { status: q.status } : {}),
    ...(q.search
      ? {
          OR: [
            { firstName: { contains: q.search } },
            { lastName: { contains: q.search } },
            { nationalCode: { contains: q.search } },
          ],
        }
      : {}),
  };
  const [items, total] = await prisma.$transaction([
    prisma.enrollment.findMany({ where, orderBy: { createdAt: "desc" }, ...skipTake(q) }),
    prisma.enrollment.count({ where }),
  ]);
  return { items: await withStudents(items), meta: buildMeta(q.page, q.limit, total) };
}

export async function adminGet(id: number) {
  const row = await prisma.enrollment.findUnique({ where: { id } });
  if (!row) throw ApiError.notFound("درخواست ثبت‌نام پیدا نشد");
  return (await withStudents([row]))[0];
}

/**
 * Change the status of a request.
 *  - APPROVED  -> the real approval: creates the user + student + student code (see enrollments.approval.service.ts).
 *                 The answer is the enrollment plus an `approval` part (student, student code, temporary password once).
 *  - REJECTED / PENDING -> only the status changes. Not allowed once the student exists: an approved request whose
 *                 student already exists must not be turned back (the student would stay without a matching request).
 */
export async function updateStatus(id: number, status: EnrollmentStatus, adminNote?: string | null, options: Omit<ApprovalOptions, "adminNote"> = {}) {
  if (status === "APPROVED") return approveEnrollment(id, { ...options, adminNote });

  const row = await prisma.enrollment.findUnique({ where: { id }, select: { status: true, nationalCode: true } });
  if (!row) throw ApiError.notFound("درخواست ثبت‌نام پیدا نشد");
  if (row.status === "APPROVED" && (await prisma.student.findUnique({ where: { nationalCode: row.nationalCode }, select: { id: true } }))) {
    throw ApiError.conflict("این درخواست تأیید شده و دانش‌آموز ساخته شده است؛ وضعیت آن دیگر قابل تغییر نیست");
  }
  return prisma.enrollment.update({ where: { id }, data: { status, adminNote } });
}
