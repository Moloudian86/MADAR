import { FormEvent, useState } from "react";
import { useAuth } from "../../../auth/AuthContext";
import FormField, { inputClass } from "../../../components/ui/FormField";
import { Card, PanelTitle } from "../../../components/panel/PanelUi";
import { useToast } from "../../../components/ui/Toast";
import { FormError } from "../../../lib/api";
import { usePermissionCatalogue } from "../../../hooks/usePanelApi";
import { ROLE_LABEL } from "../../../lib/labels";

/** "اطلاعات حساب من": name and mobile number. Role, permissions and "active" can only be changed by the admin. */
function MemberAccountForm() {
  const { user, updateProfile } = useAuth();
  const toast = useToast();
  const catalogue = usePermissionCatalogue().data; // names -> Persian labels, from the server
  const labelOf = (key: string) => catalogue?.flatMap((g) => g.items.map((i) => ({ ...i, group: g.label }))).find((i) => i.key === key);
  const [firstName, setFirstName] = useState(user?.firstName ?? "");
  const [lastName, setLastName] = useState(user?.lastName ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  if (!user) return null;

  const isStudent = user.role === "STUDENT";
  const isTeacher = user.role === "TEACHER";
  const namesLocked = isStudent || isTeacher; // names are the school's record
  const phoneLocked = isStudent; // students log in with their student code
  const phoneChanged = !phoneLocked && phone.trim() !== (user.phone ?? "");
  const needsPassword = phoneChanged;

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault();
    const e: Record<string, string> = {};
    if (!namesLocked && firstName.trim().length < 2) e.firstName = "نام باید حداقل ۲ حرف باشد";
    if (!namesLocked && lastName.trim().length < 2) e.lastName = "نام خانوادگی باید حداقل ۲ حرف باشد";
    if (needsPassword && !password) e.currentPassword = "برای تغییر نام کاربری یا شمارهٔ موبایل، رمز عبور فعلی را وارد کنید";
    setErrors(e);
    setFormError("");
    if (Object.keys(e).length) return;

    setBusy(true);
    try {
      await updateProfile({
        ...(namesLocked ? {} : { firstName: firstName.trim(), lastName: lastName.trim() }),
        ...(phoneChanged ? { phone: phone.trim() } : {}),
        ...(needsPassword ? { currentPassword: password } : {}),
      });
      setPassword("");
      toast("success", "اطلاعات حساب ذخیره شد");
    } catch (err) {
      if (err instanceof FormError) {
        setErrors(err.fields);
        if (!Object.keys(err.fields).length) setFormError(err.message);
      } else setFormError("ذخیره انجام نشد");
    } finally {
      setBusy(false);
    }
  }

  const nothingToEdit = namesLocked && phoneLocked;

  return (
    <>
      <PanelTitle title="تنظیمات حساب کاربری" subtitle="نام، نام خانوادگی و شمارهٔ موبایل (نام کاربری ورود). رمز عبور را از «تغییر رمز عبور» عوض کنید." />
      <Card className="max-w-xl">
        <dl className="mb-6 grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-ink/60">نقش</dt><dd className="mt-0.5 font-bold">{ROLE_LABEL[user.role]}</dd></div>
          {user.position && <div><dt className="text-ink/60">سمت</dt><dd className="mt-0.5 font-bold">{user.position}</dd></div>}
          {user.studentCode && <div><dt className="text-ink/60">کد دانش‌آموزی (نام کاربری)</dt><dd dir="ltr" className="mt-0.5 text-start font-mono font-bold">{user.studentCode}</dd></div>}
          {user.role === "STAFF" && (
            <div className="sm:col-span-2">
              <dt className="text-ink/60">دسترسی‌های شما (فقط مدیر آن‌ها را تعیین می‌کند)</dt>
              <dd className="mt-1 flex flex-wrap gap-2">
                {user.permissions.length ? user.permissions.map((p) => { const l = labelOf(p); return <span key={p} className="rounded-full bg-primary-tint px-3 py-1 text-xs font-bold text-primary">{l ? `${l.group}: ${l.label}` : p}</span>; }) : <span className="text-ink/60">هنوز دسترسی‌ای تعیین نشده است</span>}
              </dd>
            </div>
          )}
        </dl>

        <form onSubmit={onSubmit} noValidate className="space-y-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <FormField id="pf-first" label="نام" error={errors.firstName}>
              <input id="pf-first" className={inputClass(!!errors.firstName)} value={firstName} disabled={namesLocked} onChange={(e) => setFirstName(e.target.value)} />
            </FormField>
            <FormField id="pf-last" label="نام خانوادگی" error={errors.lastName}>
              <input id="pf-last" className={inputClass(!!errors.lastName)} value={lastName} disabled={namesLocked} onChange={(e) => setLastName(e.target.value)} />
            </FormField>
          </div>
          {!isStudent && (
            <FormField id="pf-phone" label="شمارهٔ موبایل (نام کاربری ورود)" error={errors.phone} hint="اگر شماره را عوض کنید، از این پس با شمارهٔ جدید وارد می‌شوید">
              <input id="pf-phone" type="tel" dir="ltr" inputMode="tel" className={`${inputClass(!!errors.phone)} text-start`} value={phone} onChange={(e) => setPhone(e.target.value)} />
            </FormField>
          )}
          {needsPassword && (
            <FormField id="pf-pass" label="رمز عبور فعلی (برای تأیید تغییر شماره)" required error={errors.currentPassword}>
              <input id="pf-pass" type="password" dir="ltr" autoComplete="new-password" /* not "current-password": the browser would silently fill an OLD saved password here and the server would (rightly) say it is wrong */ className={`${inputClass(!!errors.currentPassword)} text-start`} value={password} onChange={(e) => setPassword(e.target.value)} />
            </FormField>
          )}
          {namesLocked && <p className="text-xs leading-6 text-ink/60">{isStudent ? "اطلاعات دانش‌آموز را فقط مدرسه می‌تواند تغییر دهد." : "نام معلم در سایت مدرسه نمایش داده می‌شود و توسط مدیر ویرایش می‌شود؛ شمارهٔ موبایل را می‌توانید تغییر دهید."}</p>}
          {formError && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{formError}</p>}
          {!nothingToEdit && (
            <button type="submit" disabled={busy} className="rounded-xl bg-primary px-7 py-3 font-bold text-white hover:bg-primary/90 disabled:opacity-60">{busy ? "در حال ذخیره..." : "ذخیرهٔ تغییرات"}</button>
          )}
        </form>
      </Card>
    </>
  );
}

/**
 * «تنظیمات حساب کاربری» of the ADMIN: exactly three fields.
 *   - نام کاربری قدیم  : the current login name (read only)
 *   - نام کاربری جدید  : any valid, unused name (Persian / English letters, digits, . _ - ; a national code is fine)
 *   - شماره تماس       : contact number for miscellaneous matters, completely independent of the username
 * Only what changed is sent, so saving one never touches the other.
 */
function AdminAccountForm() {
  const { user, updateProfile } = useAuth();
  const toast = useToast();
  const [newUsername, setNewUsername] = useState("");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  if (!user) return null;

  const current = user.username ?? "";
  const phoneChanged = phone.trim() !== (user.phone ?? "");
  const usernameChanged = newUsername.trim() !== "";

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault();
    const e: Record<string, string> = {};
    const nu = newUsername.trim();
    if (usernameChanged) {
      if (nu.length < 3) e.username = "نام کاربری باید حداقل ۳ کاراکتر باشد";
      else if (nu.length > 50) e.username = "نام کاربری نباید بیشتر از ۵۰ کاراکتر باشد";
      else if (!/^[\p{L}\p{N}._-]+$/u.test(nu)) e.username = "نام کاربری فقط می‌تواند حرف (فارسی یا انگلیسی)، عدد و . _ - داشته باشد؛ فاصله مجاز نیست";
    }
    setErrors(e);
    setFormError("");
    if (Object.keys(e).length) return;
    if (!usernameChanged && !phoneChanged) { setFormError("تغییری برای ذخیره وجود ندارد"); return; }

    setBusy(true);
    try {
      await updateProfile({ ...(usernameChanged ? { username: nu } : {}), ...(phoneChanged ? { phone: phone.trim() } : {}) });
      setNewUsername("");
      toast("success", "اطلاعات حساب ذخیره شد");
    } catch (err) {
      if (err instanceof FormError) {
        setErrors(err.fields);
        if (!Object.keys(err.fields).length) setFormError(err.message); // e.g. «این نام کاربری قبلاً استفاده شده است»
      } else setFormError("ذخیره انجام نشد");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PanelTitle title="تنظیمات حساب کاربری" subtitle="نام کاربری ورود و شمارهٔ تماس مدیر. رمز عبور را از «تغییر رمز عبور» عوض کنید." />
      <Card className="max-w-xl">
        <form onSubmit={onSubmit} noValidate className="space-y-5">
          <FormField id="pf-username-new" label="نام کاربری جدید" error={errors.username} hint="هر نام یکتا با ۳ تا ۵۰ کاراکتر: حرف فارسی یا انگلیسی، عدد (مثلاً کد ملی) و . _ - ؛ خالی بگذارید تا تغییر نکند">
            <input id="pf-username-new" dir="ltr" autoComplete="off" spellCheck={false} className={`${inputClass(!!errors.username)} text-start`} value={newUsername} onChange={(e) => setNewUsername(e.target.value)} />
          </FormField>
          <FormField id="pf-username-old" label="نام کاربری قدیم" hint={current ? "نام کاربری فعلی حساب (فقط نمایش)" : "هنوز نام کاربری تعیین نشده است؛ فعلاً با شمارهٔ موبایل وارد می‌شوید"}>
            <input id="pf-username-old" dir="ltr" readOnly tabIndex={-1} className={`${inputClass(false)} bg-gray-50 text-start text-ink/70`} value={current || "—"} />
          </FormField>
          <FormField id="pf-phone" label="شماره تماس ادمین برای کارهای متفرقه" error={errors.phone} hint="کاملاً مستقل از نام کاربری؛ اختیاری است">
            <input id="pf-phone" type="tel" dir="ltr" inputMode="tel" autoComplete="off" className={`${inputClass(!!errors.phone)} text-start`} value={phone} onChange={(e) => setPhone(e.target.value)} />
          </FormField>
          {formError && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{formError}</p>}
          <button type="submit" disabled={busy} className="rounded-xl bg-primary px-7 py-3 font-bold text-white hover:bg-primary/90 disabled:opacity-60">{busy ? "در حال ذخیره..." : "ذخیرهٔ تغییرات"}</button>
        </form>
      </Card>
    </>
  );
}

export default function AccountProfile() {
  const { user } = useAuth();
  return user?.role === "ADMIN" ? <AdminAccountForm /> : <MemberAccountForm />;
}
