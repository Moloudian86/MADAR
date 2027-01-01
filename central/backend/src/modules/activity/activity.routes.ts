import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../config/prisma";
import { asyncHandler } from "../../utils/asyncHandler";
import { pageMeta, sendSuccess } from "../../utils/response";
import { idParam, pageQuery } from "../../utils/validators";
import { ACTIVITY_ACTIONS } from "./activity.service";

export const activityRouter = Router();

const query = pageQuery.extend({ schoolId: idParam.optional(), action: z.enum(ACTIVITY_ACTIONS).optional() });

activityRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const q = query.parse(req.query);
    const where = { ...(q.schoolId ? { schoolId: q.schoolId } : {}), ...(q.action ? { action: q.action } : {}) };
    const [total, rows] = await Promise.all([
      prisma.activityLog.count({ where }),
      prisma.activityLog.findMany({ where, include: { school: { select: { id: true, name: true } } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (q.page - 1) * q.limit, take: q.limit }),
    ]);
    sendSuccess(res, rows.map((r) => ({ id: r.id, action: r.action, actorName: r.actorName, summary: r.summary, details: r.details, school: r.school, createdAt: r.createdAt })), { meta: pageMeta(q.page, q.limit, total) });
  })
);
