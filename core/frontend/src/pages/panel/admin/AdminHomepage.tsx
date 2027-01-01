import { FormEvent, useEffect, useRef, useState } from "react";
import { Badge, Card, PanelTitle } from "../../../components/panel/PanelUi";
import FormField, { inputClass } from "../../../components/ui/FormField";
import Modal from "../../../components/ui/Modal";
import { ErrorState, Skeleton } from "../../../components/ui/States";
import { useToast } from "../../../components/ui/Toast";
import { useAdminHomepage, useDeleteHomeStat, useReorderHomeStats, useResetHeroImage, useSaveHomeStat, useSetHeroImage } from "../../../hooks/usePanelApi";
import { FormError } from "../../../lib/api";
import { formatNumber } from "../../../lib/format";
import { AdminHomeStat } from "../../../panelTypes";

const btn = "rounded-lg px-3 py-1.5 text-xs font-bold text-primary ring-1 ring-primary/30 hover:bg-primary/10 disabled:opacity-50";
const danger = "rounded-lg px-3 py-1.5 text-xs font-bold text-red-700 ring-1 ring-red-300 hover:bg-red-50 disabled:opacity-50";
const primaryBtn = "rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white hover:bg-primary/90 disabled:opacity-60";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 5 * 1024 * 1024;

const shown = (s: { prefix: string | null; suffix: string | null; value: number }) => `${s.prefix ?? ""}${formatNumber(s.value)}${s.suffix ?? ""}`;

function NoAccessNote({ children }: { children: string }) {
  return <p className="rounded-xl bg-primary-tint/60 px-4 py-3 text-sm text-ink/70" role="note">{children}</p>;
}

// ---------------------------------------------------------------------------
// 1) The main picture
// ---------------------------------------------------------------------------

function HeroImageSection({ current, usesDefault, canEdit }: { current: string | null; usesDefault: boolean; canEdit: boolean }) {
  const toast = useToast();
  const set = useSetHeroImage();
  const reset = useResetHeroImage();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState("");
  const busy = set.isPending || reset.isPending;

  // the preview is a temporary address of the chosen file; give it back when it changes
  useEffect(() => {
    if (!file) { setPreview(null); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function pick(f: File | undefined) {
    if (!f) return;
    setError("");
    if (!IMAGE_TYPES.includes(f.type)) { setFile(null); return setError("فقط تصویر JPG، PNG یا WebP پذیرفته می‌شود"); }
    if (f.size > MAX_BYTES) { setFile(null); return setError("حجم تصویر نباید بیشتر از ۵ مگابایت باشد"); }
    setFile(f);
  }
  function cancel() { setFile(null); setError(""); if (input.current) input.current.value = ""; }

  async function replace() {
    if (!file || busy) return;
    setError("");
    try {
      await set.mutateAsync(file);
      toast("success", "تصویر صفحه اصلی تغییر کرد");
      cancel();
    } catch (err) { setError(err instanceof FormError ? err.message : "تغییر تصویر انجام نشد"); }
  }
  async function restoreDefault() {
    if (busy || !window.confirm("تصویر فعلی حذف شود و تصویر پیش‌فرض سایت نمایش داده شود؟")) return;
    setError("");
    try { await reset.mutateAsync(); toast("success", "تصویر پیش‌فرض بازگردانده شد"); cancel(); } catch (err) { setError(err instanceof FormError ? err.message : "حذف تصویر انجام نشد"); }
  }

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-extrabold text-primary">تصویر اصلی سایت</h2>
        <Badge className={usesDefault ? "bg-primary-tint text-primary" : "bg-ok/15 text-emerald-700"}>{usesDefault ? "تصویر پیش‌فرض" : "تصویر سفارشی"}</Badge>
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <figure>
          <figcaption className="mb-2 text-sm font-bold text-ink/70">تصویر فعلی</figcaption>
          {current ? (
            <img src={current} alt="تصویر فعلی صفحه اصلی" className="aspect-[4/5] w-full max-w-xs rounded-t-[999px] rounded-b-2xl object-cover ring-1 ring-primary/15" />
          ) : (
            <div className="grid aspect-[4/5] w-full max-w-xs place-items-center rounded-t-[999px] rounded-b-2xl bg-primary-tint/60 px-6 text-center text-sm text-ink/60">در حال حاضر تصویر پیش‌فرض سایت نمایش داده می‌شود</div>
          )}
        </figure>

        <div>
          {canEdit ? (
            <>
              <p className="mb-2 text-sm font-bold text-ink/70">تصویر جدید</p>
              <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="انتخاب تصویر جدید" onChange={(e) => pick(e.target.files?.[0])} />
              {preview ? (
                <figure>
                  <img src={preview} alt="پیش‌نمایش تصویر جدید" className="aspect-[4/5] w-full max-w-xs rounded-t-[999px] rounded-b-2xl object-cover ring-2 ring-accent" />
                  <figcaption className="mt-2 text-xs text-ink/60" dir="ltr">{file?.name} — {formatNumber(Math.round((file?.size ?? 0) / 1024))} KB</figcaption>
                </figure>
              ) : (
                <p className="rounded-xl border border-dashed border-primary/30 px-4 py-8 text-center text-sm text-ink/60">تصویری انتخاب نشده است. فرمت‌های مجاز: JPG، PNG، WebP — حداکثر ۵ مگابایت</p>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => input.current?.click()} className={btn}>{file ? "انتخاب تصویر دیگر" : "انتخاب تصویر"}</button>
                {file && <button type="button" disabled={busy} onClick={replace} className={primaryBtn}>{set.isPending ? "در حال ذخیره..." : "جایگزینی تصویر"}</button>}
                {file && <button type="button" disabled={busy} onClick={cancel} className={btn}>انصراف</button>}
                {!usesDefault && <button type="button" disabled={busy} onClick={restoreDefault} className={danger}>{reset.isPending ? "در حال حذف..." : "حذف تصویر و بازگشت به پیش‌فرض"}</button>}
              </div>
              {error && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
            </>
          ) : (
            <NoAccessNote>شما فقط اجازهٔ مشاهدهٔ تصویر را دارید و نمی‌توانید آن را تغییر دهید.</NoAccessNote>
          )}
        </div>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// 2) The statistics
// ---------------------------------------------------------------------------

function StatForm({ stat, nextOrder, onClose }: { stat: AdminHomeStat | null; nextOrder: number; onClose: () => void }) {
  const save = useSaveHomeStat();
  const toast = useToast();
  const [label, setLabel] = useState(stat?.label ?? "");
  const [value, setValue] = useState(String(stat?.value ?? ""));
  const [prefix, setPrefix] = useState(stat?.prefix ?? "");
  const [suffix, setSuffix] = useState(stat?.suffix ?? "");
  const [sortOrder, setSortOrder] = useState(String(stat?.sortOrder ?? nextOrder));
  const [isActive, setIsActive] = useState(stat?.isActive ?? true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (save.isPending) return;
    const e: Record<string, string> = {};
    const n = Number(value);
    const order = Number(sortOrder);
    if (!label.trim()) e.label = "عنوان را وارد کنید";
    else if (label.trim().length > 100) e.label = "عنوان خیلی طولانی است";
    if (value.trim() === "" || !Number.isInteger(n) || n < 0 || n > 1_000_000_000) e.value = "مقدار باید یک عدد صحیح و بزرگ‌تر یا مساوی صفر باشد";
    if (prefix.trim().length > 10) e.prefix = "حداکثر ۱۰ نویسه";
    if (suffix.trim().length > 10) e.suffix = "حداکثر ۱۰ نویسه";
    if (!Number.isInteger(order) || order < 0 || order > 10000) e.sortOrder = "ترتیب باید یک عدد صحیح بین ۰ تا ۱۰٬۰۰۰ باشد";
    setErrors(e); setFormError("");
    if (Object.keys(e).length) return;
    try {
      await save.mutateAsync({ id: stat?.id, body: { label: label.trim(), value: n, prefix: prefix.trim() || null, suffix: suffix.trim() || null, sortOrder: order, isActive } });
      toast("success", stat ? "آمار ذخیره شد" : "آمار اضافه شد");
      onClose();
    } catch (err) {
      if (err instanceof FormError) { setErrors(err.fields); if (!Object.keys(err.fields).length) setFormError(err.message); } else setFormError("ذخیره انجام نشد");
    }
  }

  const previewValue = Number.isInteger(Number(value)) && value.trim() !== "" ? Number(value) : 0;
  return (
    <Modal title={stat ? "ویرایش آمار" : "آمار جدید"} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <FormField id="s-label" label="عنوان" required error={errors.label}><input id="s-label" className={inputClass(!!errors.label)} value={label} onChange={(e) => setLabel(e.target.value)} maxLength={100} /></FormField>
        <div className="grid gap-4 sm:grid-cols-3">
          <FormField id="s-value" label="مقدار" required error={errors.value}><input id="s-value" type="number" min={0} inputMode="numeric" dir="ltr" className={inputClass(!!errors.value)} value={value} onChange={(e) => setValue(e.target.value)} /></FormField>
          <FormField id="s-prefix" label="پیشوند" hint="اختیاری" error={errors.prefix}><input id="s-prefix" dir="ltr" className={inputClass(!!errors.prefix)} value={prefix} onChange={(e) => setPrefix(e.target.value)} maxLength={10} /></FormField>
          <FormField id="s-suffix" label="پسوند" hint="اختیاری، مثل +" error={errors.suffix}><input id="s-suffix" dir="ltr" className={inputClass(!!errors.suffix)} value={suffix} onChange={(e) => setSuffix(e.target.value)} maxLength={10} /></FormField>
        </div>
        <FormField id="s-order" label="ترتیب نمایش" hint="عدد کوچک‌تر، زودتر نمایش داده می‌شود" error={errors.sortOrder}><input id="s-order" type="number" min={0} dir="ltr" className={inputClass(!!errors.sortOrder)} value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} /></FormField>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> نمایش در صفحهٔ اصلی سایت</label>
        <div className="rounded-2xl bg-primary-tint/50 px-4 py-4 text-center" aria-label="پیش‌نمایش">
          <p className="text-2xl font-extrabold text-primary">{`${prefix.trim()}${formatNumber(previewValue)}${suffix.trim()}`}</p>
          <p className="mt-1 text-sm text-ink/70">{label.trim() || "عنوان آمار"}</p>
        </div>
        {formError && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{formError}</p>}
        <button disabled={save.isPending} className="rounded-xl bg-primary px-7 py-2.5 font-bold text-white hover:bg-primary/90 disabled:opacity-60">{save.isPending ? "در حال ذخیره..." : "ذخیره"}</button>
      </form>
    </Modal>
  );
}

function StatsSection({ stats, maxStats, canEdit }: { stats: AdminHomeStat[]; maxStats: number; canEdit: boolean }) {
  const toast = useToast();
  const del = useDeleteHomeStat();
  const reorder = useReorderHomeStats();
  const [editing, setEditing] = useState<AdminHomeStat | "new" | null>(null);
  const busy = del.isPending || reorder.isPending;
  const full = stats.length >= maxStats;
  const nextOrder = stats.reduce((m, s) => Math.max(m, s.sortOrder), 0) + 1;

  async function remove(s: AdminHomeStat) {
    if (busy || !window.confirm(`آمار «${s.label}» برای همیشه حذف شود؟`)) return;
    try { await del.mutateAsync(s.id); toast("success", "آمار حذف شد"); } catch (err) { toast("error", err instanceof FormError ? err.message : "حذف انجام نشد"); }
  }
  async function move(index: number, dir: -1 | 1) {
    if (busy) return;
    const ids = stats.map((s) => s.id);
    const to = index + dir;
    if (to < 0 || to >= ids.length) return;
    [ids[index], ids[to]] = [ids[to], ids[index]];
    try { await reorder.mutateAsync(ids); toast("success", "ترتیب آمارها ذخیره شد"); } catch (err) { toast("error", err instanceof FormError ? err.message : "تغییر ترتیب انجام نشد"); }
  }

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-primary">آمار صفحهٔ اصلی</h2>
          <p className="text-xs text-ink/60">{formatNumber(stats.length)} از حداکثر {formatNumber(maxStats)} آمار — فقط آمارهای فعال در سایت نمایش داده می‌شوند</p>
        </div>
        {canEdit && <button type="button" disabled={full || busy} onClick={() => setEditing("new")} className={primaryBtn} title={full ? "به حداکثر تعداد رسیده‌اید" : undefined}>+ آمار جدید</button>}
      </div>
      {!canEdit && <div className="mb-4"><NoAccessNote>شما فقط اجازهٔ مشاهدهٔ آمار را دارید و نمی‌توانید آن‌ها را تغییر دهید.</NoAccessNote></div>}

      {!stats.length ? <p className="rounded-xl border border-dashed border-primary/30 px-4 py-8 text-center text-sm text-ink/60">هنوز آماری ثبت نشده است.</p> : (
        <ul className="space-y-3">
          {stats.map((s, i) => (
            <li key={s.id} className={`flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl p-4 ring-1 ring-primary/10 ${s.isActive ? "bg-white" : "bg-ink/[0.03]"}`}>
              <p className="min-w-[5.5rem] text-2xl font-extrabold text-primary" aria-label={`مقدار ${shown(s)}`}>{shown(s)}</p>
              <div className="min-w-0 flex-1">
                <p className="font-bold">{s.label}</p>
                <p className="text-xs text-ink/60">ترتیب نمایش: {formatNumber(s.sortOrder)}</p>
              </div>
              <Badge className={s.isActive ? "bg-ok/15 text-emerald-700" : "bg-red-100 text-red-700"}>{s.isActive ? "فعال" : "غیرفعال"}</Badge>
              {canEdit && (
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" disabled={busy || i === 0} onClick={() => move(i, -1)} className={btn} aria-label={`بالا بردن ${s.label}`}>↑</button>
                  <button type="button" disabled={busy || i === stats.length - 1} onClick={() => move(i, 1)} className={btn} aria-label={`پایین بردن ${s.label}`}>↓</button>
                  <button type="button" disabled={busy} onClick={() => setEditing(s)} className={btn}>ویرایش</button>
                  <button type="button" disabled={busy} onClick={() => remove(s)} className={danger}>حذف</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing !== null && <StatForm stat={editing === "new" ? null : editing} nextOrder={nextOrder} onClose={() => setEditing(null)} />}
    </Card>
  );
}

/** «مدیریت صفحه اصلی سایت». The route needs HOMEPAGE_VIEW; each part checks its OWN edit permission (the server checks again on every call). */
export default function AdminHomepage() {
  const { data, isLoading, isError, refetch } = useAdminHomepage();

  return (
    <>
      <PanelTitle title="مدیریت صفحه اصلی سایت" subtitle="تصویر اصلی و آمار صفحهٔ اول وب‌سایت" />
      {isLoading ? (
        <div className="space-y-6" aria-busy="true" aria-label="در حال دریافت اطلاعات"><Skeleton className="h-80" /><Skeleton className="h-64" /></div>
      ) : isError || !data ? (
        <ErrorState message="اطلاعات صفحهٔ اصلی دریافت نشد. ممکن است دسترسی شما تغییر کرده باشد." onRetry={() => refetch()} />
      ) : (
        <div className="space-y-6">
          {!data.can.editImage && !data.can.editStats && <NoAccessNote>شما فقط اجازهٔ مشاهده دارید.</NoAccessNote>}
          <NoAccessNote>اطلاعات اصلی مدرسه (نام، شعار، متن‌های سایت، نشانی، تلفن، نام مدیر و سابقهٔ کار) توسط مالک در پنل مرکزی MADAR مدیریت می‌شود و به‌صورت خودکار روی سایت اعمال می‌شود؛ در این پنل قابل ویرایش نیست.</NoAccessNote>
          <HeroImageSection current={data.heroImageUrl} usesDefault={data.usesDefaultImage} canEdit={data.can.editImage} />
          <StatsSection stats={data.stats} maxStats={data.maxStats} canEdit={data.can.editStats} />
        </div>
      )}
    </>
  );
}
