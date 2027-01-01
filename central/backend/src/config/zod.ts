import { z } from "zod";

/** Persian validation messages for the whole API. */
z.setErrorMap((issue, ctx) => {
  switch (issue.code) {
    case z.ZodIssueCode.invalid_type:
      return { message: issue.received === "undefined" || issue.received === "null" ? "این فیلد الزامی است" : "نوع مقدار نامعتبر است" };
    case z.ZodIssueCode.too_small:
      return { message: issue.type === "string" ? (issue.minimum === 1 ? "این فیلد الزامی است" : `حداقل ${issue.minimum} نویسه وارد کنید`) : "مقدار خیلی کوچک است" };
    case z.ZodIssueCode.too_big:
      return { message: issue.type === "string" ? `حداکثر ${issue.maximum} نویسه مجاز است` : "مقدار خیلی بزرگ است" };
    case z.ZodIssueCode.invalid_enum_value:
      return { message: "مقدار انتخاب‌شده معتبر نیست" };
    case z.ZodIssueCode.invalid_string:
      return { message: issue.validation === "email" ? "ایمیل معتبر نیست" : "قالب مقدار نامعتبر است" };
    case z.ZodIssueCode.unrecognized_keys:
      return { message: "فیلد ناشناخته ارسال شده است" };
  }
  return { message: ctx.defaultError };
});
