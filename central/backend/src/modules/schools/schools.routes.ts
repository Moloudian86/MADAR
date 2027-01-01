import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { pageMeta, sendSuccess } from "../../utils/response";
import { parseId } from "../../utils/validators";
import { createCode, listCodes, revokeCode } from "./activationCodes.service";
import { getFeatures, putFeatures } from "./features.service";
import { disableInstallation, enableInstallation, getInstallation, resetInstallation } from "./installation.service";
import { getProvisioning, provisionSchool } from "../provisioning/provisioning.service";
import { changeStatus, createSchool, getSchool, listSchools, updateSchool } from "./schools.service";
import { getSubscription, putSubscription } from "./subscription.service";

export const schoolsRouter = Router();
export const activationCodesRouter = Router();

schoolsRouter.get("/", asyncHandler(async (req, res) => { const r = await listSchools(req.query); sendSuccess(res, r.items, { meta: pageMeta(r.page, r.limit, r.total) }); }));
schoolsRouter.post("/", asyncHandler(async (req, res) => sendSuccess(res, await createSchool(req.owner!, req.body), { status: 201, message: "مدرسه ثبت شد" })));
schoolsRouter.get("/:id", asyncHandler(async (req, res) => sendSuccess(res, await getSchool(parseId(req.params.id)))));
schoolsRouter.put("/:id", asyncHandler(async (req, res) => sendSuccess(res, await updateSchool(req.owner!, parseId(req.params.id), req.body), { message: "اطلاعات ذخیره شد" })));
schoolsRouter.patch("/:id/status", asyncHandler(async (req, res) => sendSuccess(res, await changeStatus(req.owner!, parseId(req.params.id), req.body), { message: "وضعیت مدرسه تغییر کرد" })));

schoolsRouter.get("/:id/subscription", asyncHandler(async (req, res) => sendSuccess(res, await getSubscription(parseId(req.params.id)))));
schoolsRouter.put("/:id/subscription", asyncHandler(async (req, res) => sendSuccess(res, await putSubscription(req.owner!, parseId(req.params.id), req.body), { message: "اشتراک ذخیره شد" })));

schoolsRouter.get("/:id/features", asyncHandler(async (req, res) => sendSuccess(res, await getFeatures(parseId(req.params.id)))));
schoolsRouter.put("/:id/features", asyncHandler(async (req, res) => sendSuccess(res, await putFeatures(req.owner!, parseId(req.params.id), req.body), { message: "امکانات ذخیره شد" })));

schoolsRouter.get("/:id/provisioning", asyncHandler(async (req, res) => sendSuccess(res, await getProvisioning(parseId(req.params.id)))));
schoolsRouter.post("/:id/provision", asyncHandler(async (req, res) => sendSuccess(res, await provisionSchool(req.owner!, parseId(req.params.id), req.body), { status: 201, message: "نصب مدرسه ساخته شد. رمز موقت مدیر فقط همین یک بار نمایش داده می‌شود" })));
schoolsRouter.get("/:id/installation", asyncHandler(async (req, res) => sendSuccess(res, await getInstallation(parseId(req.params.id)))));
schoolsRouter.post("/:id/installation/disable", asyncHandler(async (req, res) => sendSuccess(res, await disableInstallation(req.owner!, parseId(req.params.id), typeof req.body?.reason === "string" ? req.body.reason.trim() : null), { message: "نصب غیرفعال شد" })));
schoolsRouter.post("/:id/installation/enable", asyncHandler(async (req, res) => sendSuccess(res, await enableInstallation(req.owner!, parseId(req.params.id)), { message: "نصب دوباره فعال شد" })));
schoolsRouter.post("/:id/installation/reset", asyncHandler(async (req, res) => sendSuccess(res, await resetInstallation(req.owner!, parseId(req.params.id)), { message: "اتصال نصب بازنشانی شد" })));
schoolsRouter.get("/:id/activation-codes", asyncHandler(async (req, res) => sendSuccess(res, await listCodes(parseId(req.params.id)))));
schoolsRouter.post("/:id/activation-codes", asyncHandler(async (req, res) => sendSuccess(res, await createCode(req.owner!, parseId(req.params.id), req.body), { status: 201, message: "کد فعال‌سازی ساخته شد. آن را همین حالا کپی کنید؛ دوباره نمایش داده نمی‌شود" })));

activationCodesRouter.post("/:codeId/revoke", asyncHandler(async (req, res) => sendSuccess(res, await revokeCode(req.owner!, parseId(req.params.codeId)), { message: "کد لغو شد" })));
