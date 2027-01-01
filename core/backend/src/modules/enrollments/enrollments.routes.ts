import { Router } from "express";
import { permit } from "../../middlewares/auth";
import { formLimiter } from "../../middlewares/rateLimit";
import { asyncHandler } from "../../utils/asyncHandler";
import { sendSuccess } from "../../utils/response";
import { idParam } from "../../utils/validators";
import { createEnrollmentSchema, listEnrollmentsQuery, updateStatusSchema } from "./enrollments.schema";
import { approveEnrollment } from "./enrollments.approval.service";
import * as service from "./enrollments.service";

export const enrollmentsRouter = Router();

// Public: parents send the enrollment form.
enrollmentsRouter.post(
  "/",
  formLimiter,
  asyncHandler(async (req, res) => {
    // Honeypot: real people never see/fill the hidden "website" field, bots do. We silently ignore them.
    if (req.body?.website) return sendSuccess(res, { id: 0, status: "PENDING" }, { status: 201 });

    const receipt = await service.create(createEnrollmentSchema.parse(req.body));
    sendSuccess(res, receipt, { status: 201, message: "درخواست ثبت‌نام شما با موفقیت ثبت شد" });
  })
);

// Admin only
enrollmentsRouter.get(
  "/",
  permit("ENROLLMENTS_VIEW"),
  asyncHandler(async (req, res) => {
    const { items, meta } = await service.adminList(listEnrollmentsQuery.parse(req.query));
    sendSuccess(res, items, { meta });
  })
);

enrollmentsRouter.get(
  "/:id",
  permit("ENROLLMENTS_VIEW"),
  asyncHandler(async (req, res) => sendSuccess(res, await service.adminGet(idParam.parse(req.params).id)))
);

enrollmentsRouter.patch(
  "/:id/status",
  permit("ENROLLMENTS_REVIEW"),
  asyncHandler(async (req, res) => {
    const { id } = idParam.parse(req.params);
    const { status, adminNote, classId, entryYear } = updateStatusSchema.parse(req.body);
    const result = await service.updateStatus(id, status, adminNote, { classId, entryYear });

    if (status === "APPROVED") {
      const { approval } = result as Awaited<ReturnType<typeof approveEnrollment>>;
      const message = approval.alreadyApproved
        ? "این درخواست قبلاً تأیید شده بود؛ تغییری انجام نشد"
        : "درخواست ثبت‌نام تأیید شد و حساب دانش‌آموز ایجاد شد";
      // enrollment fields stay at the top level (as before); `approval` is the new part.
      return sendSuccess(res, { ...(result as { enrollment: object }).enrollment, approval }, { message });
    }
    sendSuccess(res, result, { message: "وضعیت درخواست تغییر کرد" });
  })
);
