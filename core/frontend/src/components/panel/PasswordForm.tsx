import { FormEvent, useState } from "react";
import { useAuth } from "../../auth/AuthContext";
import FormField, { inputClass } from "../ui/FormField";
import { FormError } from "../../lib/api";
import { AuthUser } from "../../panelTypes";

/** Same rule as the server: 8-64 characters, at least one letter and one digit. */
export function passwordProblem(p: string): string | undefined {
  if (p.length < 8) return "رمز جدید باید حداقل ۸ کاراکتر باشد";
  if (p.length > 64) return "رمز جدید نباید بیشتر از ۶۴ کاراکتر باشد";
  if (!/[A-Za-z]/.test(p)) return "رمز جدید باید حداقل یک حرف انگلیسی داشته باشد";
  if (!/\d/.test(p)) return "رمز جدید باید حداقل یک عدد داشته باشد";
  return undefined;
}

/** The "current / new / repeat" form. Used by the first-login page and by "تغییر رمز عبور" in the panel. */
export default function PasswordForm({ first, onDone, idPrefix = "cp" }: { first: boolean; onDone: (user: AuthUser) => void; idPrefix?: string }) {
  const { changePassword } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault();
    const e: Record<string, string> = {};
    if (!current) e.currentPassword = first ? "رمز عبور موقت را وارد کنید" : "رمز عبور فعلی را وارد کنید";
    const problem = passwordProblem(next);
    if (problem) e.newPassword = problem;
    if (!repeat) e.confirmPassword = "تکرار رمز جدید را وارد کنید";
    else if (repeat !== next) e.confirmPassword = "تکرار رمز با رمز جدید یکی نیست";
    setErrors(e);
    setFormError("");
    if (Object.keys(e).length) return;

    setBusy(true);
    try {
      const u = await changePassword(current, next, repeat);
      setCurrent(""); setNext(""); setRepeat("");
      onDone(u);
    } catch (err) {
      if (err instanceof FormError) {
        setErrors(err.fields);
        if (!Object.keys(err.fields).length) setFormError(err.message);
      } else setFormError("تغییر رمز انجام نشد");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <FormField id={`${idPrefix}-current`} label={first ? "رمز عبور موقت" : "رمز عبور فعلی"} required error={errors.currentPassword}>
        <input id={`${idPrefix}-current`} type="password" dir="ltr" autoComplete="current-password" className={`${inputClass(!!errors.currentPassword)} text-start`} value={current} onChange={(e) => setCurrent(e.target.value)} />
      </FormField>
      <FormField id={`${idPrefix}-new`} label="رمز عبور جدید" required error={errors.newPassword} hint="حداقل ۸ کاراکتر، شامل حرف انگلیسی و عدد">
        <input id={`${idPrefix}-new`} type="password" dir="ltr" autoComplete="new-password" className={`${inputClass(!!errors.newPassword)} text-start`} value={next} onChange={(e) => setNext(e.target.value)} />
      </FormField>
      <FormField id={`${idPrefix}-repeat`} label="تکرار رمز عبور جدید" required error={errors.confirmPassword}>
        <input id={`${idPrefix}-repeat`} type="password" dir="ltr" autoComplete="new-password" className={`${inputClass(!!errors.confirmPassword)} text-start`} value={repeat} onChange={(e) => setRepeat(e.target.value)} />
      </FormField>
      {formError && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{formError}</p>}
      <button type="submit" disabled={busy} className="w-full rounded-xl bg-primary px-6 py-3 font-bold text-white transition hover:bg-primary/90 disabled:opacity-60">
        {busy ? "در حال ذخیره..." : "ذخیرهٔ رمز جدید"}
      </button>
    </form>
  );
}
