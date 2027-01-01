import { FormEvent, useState } from "react";
import { useAuth, useCan } from "../../../auth/AuthContext";
import { Badge, Card, PanelTitle } from "../../../components/panel/PanelUi";
import FormField, { inputClass } from "../../../components/ui/FormField";
import Modal from "../../../components/ui/Modal";
import { EmptyState, ErrorState, Skeleton } from "../../../components/ui/States";
import { useToast } from "../../../components/ui/Toast";
import ImageField from "../../../components/panel/ImageField";
import PermissionEditor, { PermissionChanges } from "../../../components/panel/PermissionEditor";
import { TeacherInput, useAdminTeachers, useCreateStaff, useCreateTeacherAccount, useDeleteTeacher, useSaveTeacher, useSetStaffActive, useSetStaffPermissions, useStaff, useUpdateStaff } from "../../../hooks/usePanelApi";
import { normalizeDigits } from "../../../lib/validators";
import { FormError } from "../../../lib/api";
import { formatDate, formatNumber } from "../../../lib/format";
import { ROLE_LABEL } from "../../../lib/labels";
import { NewAccount, Permission, StaffRow } from "../../../panelTypes";

const th = "px-4 py-3 text-start text-xs font-bold text-ink/60";
const td = "px-4 py-3 text-sm";
const btn = "rounded-lg px-3 py-1.5 text-xs font-bold text-primary ring-1 ring-primary/30 hover:bg-primary/10 disabled:opacity-50";

/** The temporary password is shown ONLY here, once. The server keeps just a hash and cannot show it again. */
function CreatedModal({ account, onClose }: { account: NewAccount; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const { user, credentials } = account;
  async function copy() {
    try {
      await navigator.clipboard.writeText(`نام کاربری: ${credentials.username ?? credentials.phone}\nرمز اولیه: ${credentials.temporaryPassword}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* the text can still be selected by hand */ }
  }
  return (
    <Modal title="حساب با موفقیت ایجاد شد" onClose={onClose}>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div><dt className="text-ink/60">نام</dt><dd className="mt-0.5 font-bold">{user.firstName} {user.lastName}</dd></div>
        <div><dt className="text-ink/60">نقش</dt><dd className="mt-0.5 font-bold">{ROLE_LABEL[user.role]}</dd></div>
        <div className="sm:col-span-2"><dt className="text-ink/60">{credentials.username && credentials.username !== credentials.phone ? "نام کاربری ورود (کد ملی)" : "شمارهٔ ورود"}</dt><dd dir="ltr" className="mt-0.5 select-all text-start font-mono text-lg font-bold text-primary">{credentials.username ?? credentials.phone}</dd></div>
      </dl>
      <div className="mt-4 rounded-2xl bg-primary-tint/60 p-4 text-sm">
        <p className="text-ink/70">{credentials.username && credentials.username !== credentials.phone ? "رمز اولیه (همان کد ملی؛ فعلاً تغییر رمز برای معلم‌ها غیرفعال است):" : "رمز موقت:"}</p>
        <p dir="ltr" className="mt-1 select-all text-start font-mono text-xl font-bold">{credentials.temporaryPassword}</p>
        <p className="mt-2 rounded-lg bg-accent/15 px-3 py-2 text-xs leading-6 text-accent-dark">این رمز فقط همین یک بار نمایش داده می‌شود و در جایی ذخیره نشده است. همین حالا آن را به او بدهید. در اولین ورود باید رمز را عوض کند.</p>
        <button onClick={copy} className={`mt-3 ${btn}`}>{copied ? "کپی شد ✓" : "کپی شماره و رمز"}</button>
      </div>
      <button onClick={onClose} className="mt-5 rounded-xl bg-primary px-7 py-2.5 font-bold text-white hover:bg-primary/90">بستن</button>
    </Modal>
  );
}

/** Change what ONE staff member may do. Opens from the staff list and from «مدیریت دسترسی‌ها»; only the ADMIN gets here, and the server checks it again. */
export function PermissionsModal({ row, onClose }: { row: StaffRow; onClose: () => void }) {
  const save = useSetStaffPermissions();
  const toast = useToast();
  const [value, setValue] = useState<Permission[]>(row.permissions);
  const [error, setError] = useState("");
  const dirty = value.length !== row.permissions.length || value.some((p) => !row.permissions.includes(p));

  async function submit() {
    setError("");
    try {
      await save.mutateAsync({ userId: row.userId!, permissions: value });
      toast("success", `دسترسی‌های ${row.firstName} ${row.lastName} ذخیره شد و همین حالا اعمال می‌شود`);
      onClose();
    } catch (err) { setError(err instanceof FormError ? err.message : "ذخیرهٔ دسترسی‌ها انجام نشد. دوباره تلاش کنید"); }
  }

  return (
    <Modal title={`دسترسی‌های ${row.firstName} ${row.lastName}`} onClose={onClose}>
      <p className="mb-4 text-xs leading-6 text-ink/60">هر بخش جدا کنترل می‌شود: «مشاهده» به‌تنهایی اجازهٔ ایجاد، ویرایش یا حذف نمی‌دهد. تغییرات بعد از ذخیره در سرور فوراً اعمال می‌شوند.</p>
      <PermissionEditor value={value} onChange={setValue} disabled={save.isPending} />
      <div className="mt-4"><PermissionChanges before={row.permissions} after={value} /></div>
      {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
      <div className="mt-5 flex flex-wrap gap-3">
        <button onClick={submit} disabled={!dirty || save.isPending} className="rounded-xl bg-primary px-7 py-2.5 font-bold text-white hover:bg-primary/90 disabled:opacity-50">{save.isPending ? "در حال ذخیره..." : "ذخیرهٔ تغییرات"}</button>
        <button onClick={onClose} className="rounded-xl px-6 py-2.5 text-sm font-bold ring-1 ring-primary/20">انصراف</button>
      </div>
    </Modal>
  );
}

function AddModal({ isAdmin, onClose, onCreated }: { isAdmin: boolean; onClose: () => void; onCreated: (a: NewAccount) => void }) {
  const create = useCreateStaff();
  const [f, setF] = useState({ firstName: "", lastName: "", phone: "", position: "", role: "STAFF" as "STAFF" | "TEACHER", nationalCode: "" });
  const [perms, setPerms] = useState<Permission[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const e: Record<string, string> = {};
    if (f.firstName.trim().length < 2) e.firstName = "نام را وارد کنید";
    if (f.lastName.trim().length < 2) e.lastName = "نام خانوادگی را وارد کنید";
    if (!f.phone.trim()) e.phone = "شمارهٔ موبایل را وارد کنید";
    if (f.position.trim().length < 2) e.position = "سمت را وارد کنید";
    if (f.role === "TEACHER" && !/^\d{10}$/.test(normalizeDigits(f.nationalCode.trim()))) e.nationalCode = "کد ملی ۱۰ رقمی معلم را وارد کنید";
    setErrors(e);
    setFormError("");
    if (Object.keys(e).length) return;
    try {
      const { nationalCode, ...rest } = f;
      const res = await create.mutateAsync({ ...rest, ...(f.role === "TEACHER" ? { nationalCode: normalizeDigits(nationalCode.trim()) } : {}), ...(isAdmin && f.role === "STAFF" ? { permissions: perms } : {}) });
      onCreated(res.data);
    } catch (err) {
      if (err instanceof FormError) { setErrors(err.fields); if (!Object.keys(err.fields).length) setFormError(err.message); } else setFormError("ایجاد حساب انجام نشد");
    }
  }

  return (
    <Modal title="افزودن کادر جدید" onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="s-first" label="نام" required error={errors.firstName}><input id="s-first" className={inputClass(!!errors.firstName)} value={f.firstName} onChange={set("firstName")} /></FormField>
          <FormField id="s-last" label="نام خانوادگی" required error={errors.lastName}><input id="s-last" className={inputClass(!!errors.lastName)} value={f.lastName} onChange={set("lastName")} /></FormField>
        </div>
        <FormField id="s-phone" label="شمارهٔ موبایل (نام کاربری ورود)" required error={errors.phone}><input id="s-phone" dir="ltr" inputMode="tel" placeholder="09121234567" className={`${inputClass(!!errors.phone)} text-start`} value={f.phone} onChange={set("phone")} /></FormField>
        <FormField id="s-pos" label="سمت" required error={errors.position}><input id="s-pos" placeholder="مثلاً معاون آموزشی" className={inputClass(!!errors.position)} value={f.position} onChange={set("position")} /></FormField>
        <FormField id="s-role" label="نقش" error={errors.role}>
          <select id="s-role" className={inputClass(false)} value={f.role} onChange={set("role")}>
            <option value="STAFF">کادر مدرسه (دفتر، معاون و ...)</option>
            <option value="TEACHER">معلم</option>
          </select>
        </FormField>
        {f.role === "TEACHER" && (
          <FormField id="s-nc" label="کد ملی (نام کاربری و رمز اولیهٔ معلم)" required error={errors.nationalCode}><input id="s-nc" dir="ltr" inputMode="numeric" maxLength={10} placeholder="0012345678" className={`${inputClass(!!errors.nationalCode)} text-start`} value={f.nationalCode} onChange={set("nationalCode")} /></FormField>
        )}
        {isAdmin && f.role === "STAFF" && (
          <div className="space-y-3"><p className="text-sm font-bold text-primary">دسترسی‌ها <span className="font-normal text-ink/55">(بعداً هم از «دسترسی‌ها» در فهرست کادر قابل تغییر است)</span></p><PermissionEditor value={perms} onChange={setPerms} /><PermissionChanges before={[]} after={perms} /></div>
        )}
        {formError && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{formError}</p>}
        <p className="text-xs text-ink/60">برای معلم، رمز اولیه همان کد ملی است؛ برای کادر یک رمز موقت تصادفی ساخته می‌شود. در اولین ورود، رمز باید تغییر کند.</p>
        <button disabled={create.isPending} className="rounded-xl bg-primary px-7 py-2.5 font-bold text-white hover:bg-primary/90 disabled:opacity-60">{create.isPending ? "در حال ایجاد..." : "ایجاد حساب"}</button>
      </form>
    </Modal>
  );
}

/** Edit name / mobile / position of one account, or give a login to a teacher who has none. */
function RowModal({ row, onClose, onCreated }: { row: StaffRow; onClose: () => void; onCreated: (a: NewAccount) => void }) {
  const update = useUpdateStaff();
  const createAccount = useCreateTeacherAccount();
  const [f, setF] = useState({ firstName: row.firstName, lastName: row.lastName, phone: row.phone ?? "", position: row.position ?? "", nationalCode: row.nationalCode ?? "" });
  const [reset, setReset] = useState(false);
  const isTeacher = row.role === "TEACHER";
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const toast = useToast();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const fail = (err: unknown) => {
    if (err instanceof FormError) { setErrors(err.fields); if (!Object.keys(err.fields).length) setFormError(err.message); } else setFormError("انجام نشد");
  };

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    setErrors({}); setFormError("");
    try {
      if (!row.hasAccount) {
        if (!f.phone.trim()) return setErrors({ phone: "شمارهٔ موبایل را وارد کنید" });
        const nc = normalizeDigits(f.nationalCode.trim());
        if (!/^\d{10}$/.test(nc)) return setErrors({ nationalCode: "کد ملی ۱۰ رقمی معلم را وارد کنید" });
        onCreated((await createAccount.mutateAsync({ teacherId: row.teacherId!, phone: f.phone, nationalCode: nc })).data);
      } else {
        const { nationalCode, ...rest } = f;
        const nc = normalizeDigits(nationalCode.trim());
        if (isTeacher && nc && !/^\d{10}$/.test(nc)) return setErrors({ nationalCode: "کد ملی باید ۱۰ رقم باشد" });
        const changed = isTeacher && nc !== (row.nationalCode ?? "");
        await update.mutateAsync({ userId: row.userId!, ...rest, ...(changed ? { nationalCode: nc } : {}), ...(isTeacher && reset ? { resetPasswordToNationalCode: true } : {}) });
        toast("success", "اطلاعات ذخیره شد");
        onClose();
      }
    } catch (err) { fail(err); }
  }

  return (
    <Modal title={row.hasAccount ? "ویرایش اطلاعات" : `ساخت حساب برای ${row.firstName} ${row.lastName}`} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        {row.hasAccount && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="e-first" label="نام" error={errors.firstName}><input id="e-first" className={inputClass(!!errors.firstName)} value={f.firstName} onChange={set("firstName")} /></FormField>
              <FormField id="e-last" label="نام خانوادگی" error={errors.lastName}><input id="e-last" className={inputClass(!!errors.lastName)} value={f.lastName} onChange={set("lastName")} /></FormField>
            </div>
            <FormField id="e-pos" label="سمت" error={errors.position}><input id="e-pos" className={inputClass(!!errors.position)} value={f.position} onChange={set("position")} /></FormField>
          </>
        )}
        <FormField id="e-phone" label="شمارهٔ موبایل (نام کاربری ورود)" required error={errors.phone}><input id="e-phone" dir="ltr" inputMode="tel" className={`${inputClass(!!errors.phone)} text-start`} value={f.phone} onChange={set("phone")} /></FormField>
        {isTeacher && (
          <FormField id="e-nc" label="کد ملی (نام کاربری ورود معلم)" required={!row.hasAccount} error={errors.nationalCode}>
            <input id="e-nc" dir="ltr" inputMode="numeric" maxLength={10} placeholder="0012345678" className={`${inputClass(!!errors.nationalCode)} text-start`} value={f.nationalCode} onChange={set("nationalCode")} />
          </FormField>
        )}
        {isTeacher && row.hasAccount && (
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={reset} onChange={(e) => setReset(e.target.checked)} />
            <span>رمز عبور را به کد ملی برگردان <span className="text-ink/55">(در ورود بعدی باید رمز را عوض کند؛ برای معلمان قدیمی که هنوز با کد ملی نمی‌توانند وارد شوند)</span></span></label>
        )}
        {!row.hasAccount && <p className="text-xs text-ink/60">این معلم هنوز حساب ورود ندارد. با ذخیره، حساب با نام کاربری و رمز اولیهٔ برابر کد ملی ساخته می‌شود.</p>}
        {formError && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{formError}</p>}
        <button disabled={update.isPending || createAccount.isPending} className="rounded-xl bg-primary px-7 py-2.5 font-bold text-white hover:bg-primary/90 disabled:opacity-60">{row.hasAccount ? "ذخیره" : "ساخت حساب"}</button>
      </form>
    </Modal>
  );
}

/**
 * The PUBLIC profile of a teacher (what the website's «کادر مدرسه» page shows): name, job title, lesson, degree,
 * experience, biography, photo and "show on the website". `teacherId = null` adds a new profile.
 */
function TeacherProfileModal({ teacherId, onClose }: { teacherId: number | null; onClose: () => void }) {
  const { data, isLoading, isError } = useAdminTeachers();
  const save = useSaveTeacher();
  const del = useDeleteTeacher();
  const toast = useToast();
  const current = data?.find((t) => t.id === teacherId);
  const [f, setF] = useState<(Omit<TeacherInput, "experienceYears" | "sortOrder"> & { experienceYears: string; sortOrder: string }) | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");

  if (!f && (teacherId === null || current)) {
    setF({
      firstName: current?.firstName ?? "", lastName: current?.lastName ?? "", position: current?.position ?? "", subject: current?.subject ?? "", degree: current?.degree ?? "",
      experienceYears: String(current?.experienceYears ?? 0), bio: current?.bio ?? "", imageUrl: current?.imageUrl ?? null, sortOrder: String(current?.sortOrder ?? 0), isActive: current?.isActive ?? true,
    });
  }
  const set = (k: "firstName" | "lastName" | "position" | "subject" | "degree" | "experienceYears" | "bio" | "sortOrder") => (e: { target: { value: string } }) => f && setF({ ...f, [k]: e.target.value });

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (!f) return;
    const e: Record<string, string> = {};
    (["firstName", "lastName", "position", "subject", "degree"] as const).forEach((k) => { if (f[k].trim().length < 2) e[k] = "این فیلد را پر کنید"; });
    if (!/^\d{1,2}$/.test(f.experienceYears)) e.experienceYears = "سابقه را به‌صورت عدد (سال) وارد کنید";
    setErrors(e); setFormError("");
    if (Object.keys(e).length) return;
    try {
      await save.mutateAsync({ id: teacherId ?? undefined, body: { ...f, experienceYears: Number(f.experienceYears), sortOrder: Number(f.sortOrder) || 0, bio: f.bio?.trim() || null } });
      toast("success", "پروفایل ذخیره شد و در سایت اعمال شد");
      onClose();
    } catch (err) {
      if (err instanceof FormError) { setErrors(err.fields); if (!Object.keys(err.fields).length) setFormError(err.message); } else setFormError("ذخیره انجام نشد");
    }
  }

  async function remove() {
    if (!window.confirm("پروفایل این معلم برای همیشه حذف شود؟")) return;
    try { await del.mutateAsync(teacherId!); toast("success", "پروفایل حذف شد"); onClose(); } catch (err) { setFormError(err instanceof FormError ? err.message : "حذف انجام نشد"); }
  }

  const field = (id: string, label: string, k: "firstName" | "lastName" | "position" | "subject" | "degree") =>
    <FormField id={id} label={label} required error={errors[k]}><input id={id} className={inputClass(!!errors[k])} value={f?.[k] ?? ""} onChange={set(k)} /></FormField>;

  return (
    <Modal title={teacherId ? "پروفایل عمومی معلم (صفحهٔ کادر سایت)" : "افزودن پروفایل معلم"} onClose={onClose}>
      {teacherId !== null && isLoading ? <Skeleton className="h-64" /> : (teacherId !== null && (isError || !current)) || !f ? <p role="alert" className="text-red-700">پروفایل پیدا نشد</p> : (
        <form onSubmit={submit} noValidate className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">{field("t-first", "نام", "firstName")}{field("t-last", "نام خانوادگی", "lastName")}</div>
          <div className="grid gap-4 sm:grid-cols-2">{field("t-pos", "سمت", "position")}{field("t-sub", "درس", "subject")}</div>
          <div className="grid gap-4 sm:grid-cols-2">
            {field("t-deg", "مدرک تحصیلی", "degree")}
            <FormField id="t-exp" label="سابقه (سال)" required error={errors.experienceYears}><input id="t-exp" inputMode="numeric" dir="ltr" className={`${inputClass(!!errors.experienceYears)} text-start`} value={f.experienceYears} onChange={set("experienceYears")} /></FormField>
          </div>
          <FormField id="t-bio" label="توضیحات / معرفی" error={errors.bio}><textarea id="t-bio" rows={4} className={inputClass(!!errors.bio)} value={f.bio ?? ""} onChange={set("bio")} /></FormField>
          <ImageField label="عکس" value={f.imageUrl} onChange={(imageUrl) => setF({ ...f, imageUrl })} />
          <FormField id="t-order" label="ترتیب نمایش (عدد کوچک‌تر، بالاتر)"><input id="t-order" inputMode="numeric" dir="ltr" className={`${inputClass(false)} text-start`} value={f.sortOrder} onChange={set("sortOrder")} /></FormField>
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} className="h-4 w-4 accent-primary" />در صفحهٔ «کادر مدرسه» سایت نمایش داده شود</label>
          {formError && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{formError}</p>}
          <div className="flex flex-wrap gap-3">
            <button disabled={save.isPending} className="rounded-xl bg-primary px-7 py-2.5 font-bold text-white hover:bg-primary/90 disabled:opacity-60">{save.isPending ? "در حال ذخیره..." : "ذخیره"}</button>
            {teacherId !== null && !current?.hasAccount && <button type="button" onClick={remove} disabled={del.isPending} className="rounded-xl px-5 py-2.5 text-sm font-bold text-red-700 ring-1 ring-red-300 hover:bg-red-50">حذف پروفایل</button>}
          </div>
          {teacherId !== null && current?.hasAccount && <p className="text-xs text-ink/60">این معلم حساب ورود دارد؛ برای حذف از سایت، گزینهٔ «نمایش» را بردارید.</p>}
        </form>
      )}
    </Modal>
  );
}

/** "مدیریت کادر مدرسه": staff + teachers. Every button needs its own STAFF_* permission on the server too. */
export default function AdminStaff() {
  const { user } = useAuth();
  const { data, isLoading, isError, refetch } = useStaff();
  const setActive = useSetStaffActive();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<StaffRow | null>(null);
  const [created, setCreated] = useState<NewAccount | null>(null);
  const [permsOf, setPermsOf] = useState<StaffRow | null>(null);
  const can = useCan();
  const [profile, setProfile] = useState<number | "new" | null>(null);
  const isAdmin = user?.role === "ADMIN";

  async function toggle(row: StaffRow) {
    try {
      await setActive.mutateAsync({ userId: row.userId!, isActive: !row.isActive });
      toast("success", row.isActive ? "حساب غیرفعال شد" : "حساب فعال شد");
    } catch (err) { toast("error", err instanceof FormError ? err.message : "تغییر وضعیت انجام نشد"); }
  }

  return (
    <>
      <PanelTitle title="مدیریت کادر مدرسه" subtitle={data ? `${formatNumber(data.length)} نفر` : undefined} action={<div className="flex gap-2">{can("STAFF_CREATE") && <><button onClick={() => setProfile("new")} className="rounded-xl px-5 py-2.5 text-sm font-bold text-primary ring-1 ring-primary/30 hover:bg-primary/10">+ پروفایل معلم برای سایت</button><button onClick={() => setAdding(true)} className="rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white hover:bg-primary/90">+ افزودن کادر جدید</button></>}</div>} />
      {isLoading ? <Skeleton className="h-64" /> : isError || !data ? <ErrorState onRetry={() => refetch()} /> : !data.length ? <EmptyState>هنوز کسی ثبت نشده است.</EmptyState> : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[760px]">
            <thead><tr className="border-b border-primary/10"><th className={th}>نام</th><th className={th}>موبایل</th><th className={th}>سمت</th><th className={th}>نقش</th><th className={th}>وضعیت</th><th className={th}>تاریخ ایجاد</th><th className={th}></th></tr></thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.key} className="border-b border-primary/5 last:border-0">
                  <td className={`${td} font-bold`}>{r.firstName} {r.lastName}</td>
                  <td className={td}>{r.phone ? <span dir="ltr">{r.phone}</span> : "—"}</td>
                  <td className={td}>{r.position ?? "—"}</td>
                  <td className={td}>{ROLE_LABEL[r.role]}</td>
                  <td className={td}>
                    {!r.hasAccount ? <Badge className="bg-accent/20 text-accent-dark">بدون حساب</Badge>
                      : <><Badge className={r.isActive ? "bg-ok/15 text-emerald-700" : "bg-red-100 text-red-700"}>{r.isActive ? "فعال" : "غیرفعال"}</Badge>{r.mustChangePassword && <span className="ms-2 text-xs text-ink/55">رمز موقت</span>}</>}
                  </td>
                  <td className={td}>{formatDate(r.createdAt)}</td>
                  <td className={`${td} whitespace-nowrap`}>
                    {(r.hasAccount ? can("STAFF_EDIT") : can("STAFF_CREATE")) && <button onClick={() => setEditing(r)} className={btn}>{r.hasAccount ? "ویرایش" : "ساخت حساب"}</button>}
                    {isAdmin && r.role === "STAFF" && r.hasAccount && <button onClick={() => setPermsOf(r)} className={`${btn} ms-2`}>دسترسی‌ها</button>}
                    {r.teacherId !== null && can(["STAFF_EDIT", "STAFF_CREATE", "STAFF_DELETE"]) && <button onClick={() => setProfile(r.teacherId)} className={`${btn} ms-2`}>پروفایل سایت</button>}
                    {r.hasAccount && can("STAFF_EDIT") && r.userId !== user?.id && <button onClick={() => toggle(r)} disabled={setActive.isPending} className={`${btn} ms-2`}>{r.isActive ? "غیرفعال‌سازی" : "فعال‌سازی"}</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {adding && <AddModal isAdmin={isAdmin} onClose={() => setAdding(false)} onCreated={(a) => { setAdding(false); setCreated(a); }} />}
      {editing && <RowModal row={editing} onClose={() => setEditing(null)} onCreated={(a) => { setEditing(null); setCreated(a); }} />}
      {profile !== null && <TeacherProfileModal teacherId={profile === "new" ? null : profile} onClose={() => setProfile(null)} />}
      {permsOf && <PermissionsModal row={permsOf} onClose={() => setPermsOf(null)} />}
      {created && <CreatedModal account={created} onClose={() => setCreated(null)} />}
    </>
  );
}

/** "مدیریت دسترسی‌ها": every staff member with an account, how much he may do, and a button to change it. Only the ADMIN (the server refuses everybody else). */
export function AdminPermissions() {
  const { data, isLoading, isError, refetch } = useStaff();
  const { user } = useAuth();
  const [editing, setEditing] = useState<StaffRow | null>(null);
  if (user?.role !== "ADMIN") return null; // only the ADMIN gives permissions (the server checks this too)

  const staff = (data ?? []).filter((r) => r.role === "STAFF" && r.userId !== null);

  return (
    <>
      <PanelTitle title="مدیریت دسترسی‌ها" subtitle="هر عضو فقط کارهایی را می‌تواند انجام دهد که برایش فعال شده است. مدیر اصلی به همه‌چیز دسترسی دارد." />
      {isLoading ? <Skeleton className="h-64" /> : isError || !data ? <ErrorState onRetry={() => refetch()} /> : !staff.length ? <EmptyState>هنوز عضوی از کادر مدرسه با حساب ورود نساخته‌اید. از «مدیریت کادر مدرسه» یکی بسازید.</EmptyState> : (
        <div className="grid gap-4 lg:grid-cols-2">
          {staff.map((r) => (
            <Card key={r.key} className="flex flex-col justify-between gap-4">
              <div>
                <p className="font-extrabold text-primary">{r.firstName} {r.lastName}</p>
                <p className="text-xs text-ink/60">{r.position ?? "—"}{!r.isActive && " — حساب غیرفعال"}</p>
                <p className="mt-3 text-sm text-ink/75">{r.permissions.length ? <><b className="text-primary">{formatNumber(r.permissions.length)}</b> دسترسی فعال</> : "هنوز دسترسی‌ای ندارد"}</p>
              </div>
              <button onClick={() => setEditing(r)} className="self-start rounded-xl bg-primary px-6 py-2 text-sm font-bold text-white hover:bg-primary/90">مدیریت دسترسی‌ها</button>
            </Card>
          ))}
        </div>
      )}
      {editing && <PermissionsModal row={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
