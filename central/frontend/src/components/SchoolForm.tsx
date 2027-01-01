import { useState } from "react";
import type { GradingMode, SchoolInput } from "../lib/types";
import { Button, ErrorBox, Field, fieldErrors, inputClass } from "./ui";

export const emptySchool: SchoolInput = { name: "", shortName: "", schoolType: "", phone: "", email: "", address: "", city: "", contactName: "", contactPhone: "", contactEmail: "", notes: "", logoUrl: "", primaryColor: "", accentColor: "", slogan: "", shortIntro: "", about: "", philosophy: "", storyText: "", workingHours: "", principalName: "", experienceYears: "", gradingMode: "AUTO", descriptiveMaxGrade: "6" };

const faDigits = (s: string) => s.replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0)).replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
const PHONE = /^[0-9+\-() ]{5,30}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The same rules as the server (the server is still the judge): shows mistakes before sending. */
export function validateSchool(v: SchoolInput): Record<string, string> {
  const e: Record<string, string> = {};
  if (v.name.trim().length < 2) e.name = "نام مدرسه را وارد کنید (حداقل ۲ نویسه)";
  if (v.name.trim().length > 150) e.name = "نام مدرسه حداکثر ۱۵۰ نویسه باشد";
  if (!PHONE.test(faDigits(v.phone.trim()))) e.phone = "شمارهٔ تماس معتبر وارد کنید";
  if (v.contactName.trim().length < 2) e.contactName = "نام مسئول یا شخص رابط را وارد کنید";
  if (v.contactPhone.trim() && !PHONE.test(faDigits(v.contactPhone.trim()))) e.contactPhone = "شمارهٔ تماس معتبر نیست";
  if (v.email.trim() && !EMAIL.test(v.email.trim())) e.email = "ایمیل معتبر نیست";
  if (v.contactEmail.trim() && !EMAIL.test(v.contactEmail.trim())) e.contactEmail = "ایمیل معتبر نیست";
  if (v.primaryColor.trim() && !/^#[0-9a-fA-F]{6}$/.test(v.primaryColor.trim())) e.primaryColor = "رنگ باید به شکل #RRGGBB باشد";
  if (v.accentColor.trim() && !/^#[0-9a-fA-F]{6}$/.test(v.accentColor.trim())) e.accentColor = "رنگ باید به شکل #RRGGBB باشد";
  if (v.logoUrl.trim() && !/^https:\/\/\S+$/.test(v.logoUrl.trim())) e.logoUrl = "آدرس لوگو باید با https شروع شود";
  if (v.gradingMode === "AUTO" || v.gradingMode === "DESCRIPTIVE") {
    const g = Number(faDigits(v.descriptiveMaxGrade.trim()));
    if (!Number.isInteger(g) || g < 1 || g > 12) e.descriptiveMaxGrade = "آخرین پایهٔ توصیفی باید عددی بین ۱ تا ۱۲ باشد";
  }
  return e;
}

export function SchoolForm({ initial, submitLabel, onSubmit, onCancel }: { initial: SchoolInput; submitLabel: string; onSubmit: (v: SchoolInput) => Promise<unknown>; onCancel?: () => void }) {
  const [v, setV] = useState<SchoolInput>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof SchoolInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setV((o) => ({ ...o, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setServerError(null);
    const local = validateSchool(v);
    setErrors(local);
    if (Object.keys(local).length) return;
    setBusy(true);
    try { await onSubmit({ ...v, name: v.name.trim(), experienceYears: v.experienceYears.trim() ? Number(v.experienceYears) : null, descriptiveMaxGrade: Number(faDigits(v.descriptiveMaxGrade.trim())) || 6 } as unknown as SchoolInput); }
    catch (err) { setErrors(fieldErrors(err)); setServerError(err); }
    finally { setBusy(false); }
  }

  const text = (k: keyof SchoolInput, label: string, o: { required?: boolean; hint?: string; ltr?: boolean; type?: string } = {}) => (
    <Field label={label} required={o.required} error={errors[k]} hint={o.hint}>
      {(id, invalid) => <input id={id} type={o.type ?? "text"} value={v[k]} onChange={set(k)} aria-invalid={invalid} className={`${inputClass} ${o.ltr ? "ltr" : ""} ${invalid ? "border-red-400" : ""}`} />}
    </Field>
  );
  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      {serverError && Object.keys(errors).length === 0 ? <ErrorBox error={serverError} /> : null}
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-3 text-base font-extrabold text-navy">مشخصات مدرسه</legend>
        {text("name", "نام مدرسه", { required: true })}
        {text("shortName", "نام کوتاه", { hint: "در لوگو و عنوان‌ها استفاده می‌شود (اختیاری)" })}
        {text("schoolType", "نوع مدرسه", { hint: "مثلاً دبستان پسرانه" })}
        {text("city", "شهر")}
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-3 text-base font-extrabold text-navy">اطلاعات تماس</legend>
        {text("phone", "تلفن مدرسه", { required: true, ltr: true })}
        {text("email", "ایمیل مدرسه", { ltr: true, type: "email" })}
        <div className="sm:col-span-2">{text("address", "نشانی")}</div>
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-3 text-base font-extrabold text-navy">هویت بصری (برای سایت مدرسه)</legend>
        {text("primaryColor", "رنگ اصلی", { ltr: true, hint: "مثلاً #1E3A8A؛ خالی = رنگ پیش‌فرض محصول" })}
        {text("accentColor", "رنگ تأکیدی", { ltr: true, hint: "مثلاً #F59E0B؛ خالی = رنگ پیش‌فرض محصول" })}
        <div className="sm:col-span-2">{text("logoUrl", "نشانی لوگو (https)", { ltr: true, hint: "تصویر PNG، JPEG یا WEBP تا ۵۱۲ کیلوبایت؛ خالی = لوگوی پیش‌فرض" })}</div>
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-3 text-base font-extrabold text-navy">اطلاعات اصلی و متن‌های سایت مدرسه</legend>
        {text("slogan", "شعار مدرسه (متن هدر سایت)", { hint: "خالی = متن پیش‌فرض با نام مدرسه" })}
        {text("workingHours", "ساعت کاری", { hint: "مثلاً شنبه تا چهارشنبه، ۷:۳۰ تا ۱۴:۰۰" })}
        {text("principalName", "نام مدیر مدرسه")}
        {text("experienceYears", "سابقهٔ کار مدرسه (سال)", { ltr: true, type: "number", hint: "در آمار صفحهٔ اصلی سایت نمایش داده می‌شود" })}
        <div className="sm:col-span-2">
          <Field label="متن معرفی کوتاه (زیر شعار در صفحهٔ اصلی)" error={errors.shortIntro}>
            {(id) => <textarea id={id} rows={2} value={v.shortIntro} onChange={set("shortIntro")} className={inputClass} />}
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="دربارهٔ مدرسه" error={errors.about} hint="هر پاراگراف با یک خط خالی جدا شود">
            {(id) => <textarea id={id} rows={4} value={v.about} onChange={set("about")} className={inputClass} />}
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="فلسفهٔ تربیتی" error={errors.philosophy}>
            {(id) => <textarea id={id} rows={3} value={v.philosophy} onChange={set("philosophy")} className={inputClass} />}
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="متن انیمیشن اسکرول صفحهٔ اصلی" error={errors.storyText} hint="هر مرحله در یک خط: عنوان | متن — خالی = متن پیش‌فرض با نام مدرسه">
            {(id) => <textarea id={id} rows={5} value={v.storyText} onChange={set("storyText")} className={inputClass} />}
          </Field>
        </div>
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-3 text-base font-extrabold text-navy">ارزشیابی</legend>
        <Field label="حالت ارزشیابی" error={errors.gradingMode} hint="روش ثبت نمره و کارنامه در سایت مدرسه">
          {(id, invalid) => (
            <select id={id} value={v.gradingMode} onChange={set("gradingMode")} aria-invalid={invalid} className={`${inputClass} ${invalid ? "border-red-400" : ""}`}>
              <option value="AUTO">خودکار (پایه‌های پایین توصیفی، بالاتر عددی)</option>
              <option value="OFF">خاموش (بدون نمره و کارنامه)</option>
              <option value="DESCRIPTIVE">توصیفی (خیلی خوب، خوب، قابل قبول، نیازمند تلاش)</option>
              <option value="NUMERIC">عددی (۰ تا ۲۰)</option>
            </select>
          )}
        </Field>
        {(v.gradingMode === "AUTO" || v.gradingMode === "DESCRIPTIVE") &&
          text("descriptiveMaxGrade", "آخرین پایهٔ توصیفی", { ltr: true, type: "number", hint: "پایه‌های تا این عدد توصیفی‌اند (۱ تا ۱۲)" })}
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-3 text-base font-extrabold text-navy">مسئول / شخص رابط</legend>
        {text("contactName", "نام مسئول", { required: true })}
        {text("contactPhone", "تلفن مسئول", { ltr: true })}
        {text("contactEmail", "ایمیل مسئول", { ltr: true, type: "email" })}
      </fieldset>
      <Field label="یادداشت" error={errors.notes} hint="فقط برای مالک؛ در هیچ‌جای دیگر نمایش داده نمی‌شود">
        {(id) => <textarea id={id} rows={3} value={v.notes} onChange={set("notes")} className={inputClass} />}
      </Field>
      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && <Button type="button" variant="secondary" onClick={onCancel}>انصراف</Button>}
        <Button type="submit" loading={busy}>{submitLabel}</Button>
      </div>
    </form>
  );
}

export const schoolToInput = (s: Partial<Record<keyof SchoolInput, string | number | null>>): SchoolInput => {
  const input = Object.fromEntries((Object.keys(emptySchool) as (keyof SchoolInput)[]).map((k) => [k, s[k] == null ? "" : String(s[k])])) as unknown as SchoolInput;
  if (!input.gradingMode) input.gradingMode = "AUTO" as GradingMode;
  if (!input.descriptiveMaxGrade) input.descriptiveMaxGrade = "6";
  return input;
};
