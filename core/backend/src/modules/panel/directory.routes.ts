import { Router } from "express";
import { Prisma, Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../../config/prisma";
import { authorize, requirePermission } from "../../middlewares/auth";
import { asyncHandler } from "../../utils/asyncHandler";
import { buildMeta, paginationQuery, skipTake } from "../../utils/pagination";
import { sendSuccess } from "../../utils/response";
import { idParam, nationalCodeSchema } from "../../utils/validators";
import { setParentNationalCode } from "./parentNationalCode.service";

/** Read-only lists for the admin area: students and parents. (The router above already checked "admin or staff".) */
export const directoryRouter = Router();

const listQuery = paginationQuery.extend({
  search: z.string().trim().max(100).optional(),
  classId: z.coerce.number().int().positive().optional(), // only the students of this class
  unassigned: z.enum(["true"]).optional(), // only students without a class
});

directoryRouter.get(
  "/students",
  requirePermission("STUDENTS_VIEW"),
  asyncHandler(async (req, res) => {
    const q = listQuery.parse(req.query);
    const where: Prisma.StudentWhereInput = {
      ...(q.search ? { OR: [{ firstName: { contains: q.search } }, { lastName: { contains: q.search } }, { studentCode: { contains: q.search } }] } : {}),
      ...(q.classId ? { classId: q.classId } : {}),
      ...(q.unassigned ? { classId: null } : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.student.findMany({
        where,
        orderBy: [{ entryYear: "desc" }, { entryGrade: "asc" }, { entrySequence: "asc" }],
        select: { id: true, studentCode: true, firstName: true, lastName: true, gradeLevel: true, isActive: true, createdAt: true, class: { select: { id: true, name: true } } },
        ...skipTake(q),
      }),
      prisma.student.count({ where }),
    ]);
    sendSuccess(
      res,
      rows.map((s) => ({ id: s.id, studentCode: s.studentCode, firstName: s.firstName, lastName: s.lastName, gradeLevel: s.gradeLevel, classId: s.class?.id ?? null, className: s.class?.name ?? null, isActive: s.isActive, createdAt: s.createdAt })),
      { meta: buildMeta(q.page, q.limit, total) }
    );
  })
);

directoryRouter.get(
  "/parents",
  requirePermission("PARENTS_VIEW"),
  asyncHandler(async (req, res) => {
    const q = listQuery.parse(req.query);
    const where: Prisma.ParentWhereInput = q.search
      ? { OR: [{ firstName: { contains: q.search } }, { lastName: { contains: q.search } }, { phone: { contains: q.search } }] }
      : {};
    const [rows, total] = await Promise.all([
      prisma.parent.findMany({
        where,
        orderBy: { createdAt: "desc" },
        select: {
          id: true, firstName: true, lastName: true, phone: true, nationalCode: true, createdAt: true,
          user: { select: { isActive: true } },
          children: { select: { student: { select: { firstName: true, lastName: true, studentCode: true } } } },
        },
        ...skipTake(q),
      }),
      prisma.parent.count({ where }),
    ]);
    sendSuccess(
      res,
      rows.map((p) => ({
        id: p.id, firstName: p.firstName, lastName: p.lastName, phone: p.phone, nationalCode: p.nationalCode, createdAt: p.createdAt,
        hasAccount: p.user !== null, isActive: p.user?.isActive ?? false,
        children: p.children.map((c) => ({ name: `${c.student.firstName} ${c.student.lastName}`, studentCode: c.student.studentCode })),
      })),
      { meta: buildMeta(q.page, q.limit, total) }
    );
  })
);

/**
 * Admin only (not staff): gives a parent the national code that becomes his login name.
 * The first password follows the same rule as students and teachers; see parentNationalCode.service.ts.
 */
directoryRouter.patch(
  "/parents/:id/national-code",
  authorize(Role.ADMIN),
  asyncHandler(async (req, res) => {
    const { id } = idParam.parse(req.params);
    const body = z.object({ nationalCode: nationalCodeSchema }).strict().parse(req.body);
    sendSuccess(res, await setParentNationalCode(id, body.nationalCode), { message: "کد ملی والد ثبت شد" });
  })
);
