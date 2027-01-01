import { NextFunction, Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import { ApiError } from "../utils/ApiError";

export function notFound(req: Request, _res: Response, next: NextFunction) {
  next(ApiError.notFound(`آدرس ${req.method} ${req.originalUrl.split("?")[0]} وجود ندارد`));
}

/** The ONE place that turns any error into a clean JSON answer (no internal detail or secret leaks out). */
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    return res.status(400).json({ success: false, message: "اطلاعات ارسال‌شده نامعتبر است", errors: err.issues.map((i) => ({ field: i.path.join("."), message: i.message })) });
  }
  if (err instanceof ApiError) {
    return res.status(err.statusCode).json({ success: false, message: err.message, ...(err.code ? { code: err.code } : {}) });
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") return res.status(409).json({ success: false, message: "این مقدار قبلاً ثبت شده است" });
    if (err.code === "P2025") return res.status(404).json({ success: false, message: "مورد درخواستی پیدا نشد" });
  }
  const e = err as { type?: string };
  if (e?.type === "entity.parse.failed") return res.status(400).json({ success: false, message: "قالب JSON نامعتبر است" });
  if (e?.type === "entity.too.large") return res.status(413).json({ success: false, message: "حجم درخواست زیاد است" });
  console.error(err);
  res.status(500).json({ success: false, message: "خطای داخلی سرور" });
}
