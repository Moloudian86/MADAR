import { PlugZap, Rocket } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge, Button, Card, ConfirmDialog, ErrorBox, Field, Spinner, inputClass, useToast } from "../ui";
import { CONNECTION_STATE, faDateTime, faNumber } from "../../lib/fa";
import { useInstallation, useInstallationAction, useProvision, useProvisioning } from "../../lib/queries";
import type { ProvisionResult, SchoolDetail } from "../../lib/types";

const PROVISIONING_STATE = {
  PROVISIONING: { label: "در حال ساخت…", tone: "orange" as const },
  READY: { label: "ساخته و آماده", tone: "green" as const },
  FAILED: { label: "ساخت ناموفق", tone: "red" as const },
};

/** Automatic installation creation (Task 6.3): one click builds this school's isolated site. The admin temporary password is shown once. */
function ProvisioningSection({ school }: { school: SchoolDetail }) {
  const q = useProvisioning(school.id);
  const provision = useProvision(school.id);
  const toast = useToast();
  const [form, setForm] = useState({ slug: "", adminFirstName: "", adminLastName: "", adminUsername: "", adminPhone: "" });
  const [result, setResult] = useState<ProvisionResult | null>(null);
  const [rebuild, setRebuild] = useState(false);
  const p = q.data?.provisioning ?? null;
  useEffect(() => { if (p && !form.slug) setForm((f) => ({ ...f, slug: p.slug, adminUsername: f.adminUsername || p.adminUsername })); }, [p]); // eslint-disable-line react-hooks/exhaustive-deps
  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const busy = provision.isPending || p?.status === "PROVISIONING";

  async function submit() {
    try {
      const r = await provision.mutateAsync({ slug: form.slug.trim(), adminFirstName: form.adminFirstName.trim(), adminLastName: form.adminLastName.trim(), adminUsername: form.adminUsername.trim(), adminPhone: form.adminPhone.trim() || undefined });
      setResult(r);
      setRebuild(false);
      toast("نصب مدرسه ساخته شد");
    } catch { /* error box below */ }
  }

  return (
    <div className="mb-6 rounded-2xl border border-line bg-ivory/50 p-4">
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <Rocket className="h-5 w-5 text-navy" aria-hidden />
        <h3 className="font-extrabold text-navy">ساخت خودکار نصب مدرسه</h3>
        {p && <Badge tone={PROVISIONING_STATE[p.status].tone}>{PROVISIONING_STATE[p.status].label}</Badge>}
      </div>
      {!q.data.enabled ? (
        <p className="text-sm text-mist">ساخت خودکار نصب در این Central فعال نیست. برای اجرای محلی با Docker راهنمای <code className="ltr">docs/PROVISIONING.md</code> را ببینید.</p>
      ) : p?.status === "READY" && !result && !rebuild ? (
        <dl>
          <Row label="آدرس سایت مدرسه"><a className="ltr font-bold text-lagoon-dark underline" href={p.url} target="_blank" rel="noreferrer">{p.url}</a></Row>
          <Row label="نامک / کانتینر"><span className="ltr">{p.slug} / {p.containerName}</span></Row>
          <Row label="دیتابیس اختصاصی"><span className="ltr">{p.databaseName}</span></Row>
          <Row label="نام کاربری مدیر"><span className="ltr">{p.adminUsername}</span></Row>
          <Row label="آماده از">{p.readyAt ? faDateTime(p.readyAt) : "—"}</Row>
          <Button variant="secondary" className="mt-3" onClick={() => setRebuild(true)}>بازسازی نصب با نسخهٔ جدید</Button>
          <p className="mt-2 text-xs text-mist">بعد از به‌روزرسانی کد: کانتینر مدرسه با قالب جدید بازسازی می‌شود؛ دیتابیس، فایل‌ها و مدیر مدرسه حفظ می‌شوند.</p>
        </dl>
      ) : (
        <>
          <p className="mb-3 text-sm text-mist">با یک کلیک، سایت مستقل این مدرسه ساخته می‌شود: دیتابیس و فایل‌های جدا، مدیر اولیه و اتصال خودکار به Central. ساخت آن یکی دو دقیقه طول می‌کشد؛ صفحه را نبندید.</p>
          {p?.status === "FAILED" && <div className="mb-3"><ErrorBox error={new Error(p.error ?? "ساخت نصب ناموفق بود")} /></div>}
          {provision.isError && <div className="mb-3"><ErrorBox error={provision.error} /></div>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="نامک مدرسه (slug)" required hint="حروف کوچک لاتین، عدد و خط تیره؛ مثل danesh. بعداً عوض نمی‌شود.">
              {(id) => <input id={id} dir="ltr" value={form.slug} onChange={set("slug")} disabled={busy || !!p} placeholder="danesh" className={inputClass} />}
            </Field>
            <Field label="نام کاربری مدیر مدرسه" required hint="حروف کوچک لاتین؛ مثل admin.danesh">
              {(id) => <input id={id} dir="ltr" value={form.adminUsername} onChange={set("adminUsername")} disabled={busy} placeholder="admin.danesh" className={inputClass} />}
            </Field>
            <Field label="نام مدیر" required>{(id) => <input id={id} value={form.adminFirstName} onChange={set("adminFirstName")} disabled={busy} className={inputClass} />}</Field>
            <Field label="نام خانوادگی مدیر" required>{(id) => <input id={id} value={form.adminLastName} onChange={set("adminLastName")} disabled={busy} className={inputClass} />}</Field>
            <Field label="تلفن مدیر (اختیاری)">{(id) => <input id={id} dir="ltr" value={form.adminPhone} onChange={set("adminPhone")} disabled={busy} className={inputClass} />}</Field>
          </div>
          <Button className="mt-4" loading={busy} disabled={busy || !form.slug.trim() || !form.adminFirstName.trim() || !form.adminLastName.trim() || !form.adminUsername.trim()} onClick={() => void submit()}>
            {p?.status === "FAILED" ? "تلاش دوباره برای ساخت نصب" : rebuild ? "بازسازی نصب" : "ساخت نصب مدرسه"}
          </Button>
          {busy && <p className="mt-2 text-sm text-mist" role="status">در حال ساخت دیتابیس، کانتینر و سایت مدرسه…</p>}
        </>
      )}
      {result && (
        <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm" role="status">
          <p className="font-extrabold text-emerald-800">سایت مدرسه آماده است: <a className="ltr underline" href={result.url} target="_blank" rel="noreferrer">{result.url}</a></p>
          <p className="mt-1">نام کاربری مدیر: <code className="ltr font-bold">{result.adminUsername}</code></p>
          {result.temporaryPassword ? (
            <>
              <p className="mt-1">رمز موقت مدیر: <code data-testid="admin-temp-password" className="ltr rounded bg-white px-2 py-1 font-bold">{result.temporaryPassword}</code></p>
              <p className="mt-1 font-bold text-ember-dark">این رمز فقط همین یک بار نمایش داده می‌شود و هیچ‌جا ذخیره نشده است؛ همین حالا آن را به مدیر مدرسه بدهید. در اولین ورود باید عوض شود.</p>
            </>
          ) : (
            <p className="mt-1">مدیر این مدرسه قبلاً ساخته شده بود؛ رمز تازه‌ای وجود ندارد.</p>
          )}
          <Button variant="secondary" className="mt-3" onClick={() => setResult(null)}>کپی کردم، بستن</Button>
        </div>
      )}
    </div>
  );
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex flex-wrap justify-between gap-2 border-b border-line/60 py-2 text-sm"><dt className="font-bold text-mist">{label}</dt><dd className="text-navy">{children}</dd></div>
);

/** Connection of this school's installation: state, technical facts, disable / enable / reset. Shows no key and no secret (only a fingerprint of the public key). */
export function InstallationTab({ school }: { school: SchoolDetail }) {
  const q = useInstallation(school.id);
  const disable = useInstallationAction(school.id, "disable");
  const enable = useInstallationAction(school.id, "enable");
  const reset = useInstallationAction(school.id, "reset");
  const toast = useToast();
  const [dialog, setDialog] = useState<null | "disable" | "enable" | "reset">(null);
  const [reason, setReason] = useState("");
  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  const v = q.data, i = v.installation, st = CONNECTION_STATE[v.state];

  async function run(kind: "disable" | "enable" | "reset") {
    try {
      if (kind === "disable") await disable.mutateAsync({ reason: reason.trim() || undefined });
      else if (kind === "enable") await enable.mutateAsync(undefined);
      else await reset.mutateAsync(undefined);
      setDialog(null); setReason("");
      toast(kind === "disable" ? "نصب غیرفعال شد" : kind === "enable" ? "نصب دوباره فعال شد" : "اتصال نصب بازنشانی شد");
    } catch { /* shown inside the dialog */ }
  }

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3"><PlugZap className="h-6 w-6 text-navy" aria-hidden /><h2 className="text-lg font-extrabold text-navy">اتصال نصب</h2><Badge tone={st.tone}>{st.label}</Badge></div>
        {i && (
          <div className="flex gap-2">
            {i.disabledAt ? <Button variant="secondary" onClick={() => { enable.reset(); setDialog("enable"); }}>فعال‌سازی دوباره</Button> : <Button variant="secondary" onClick={() => { disable.reset(); setDialog("disable"); }}>غیرفعال‌سازی</Button>}
            <Button variant="ghost" className="text-ember-dark" onClick={() => { reset.reset(); setDialog("reset"); }}>بازنشانی اتصال</Button>
          </div>
        )}
      </div>
      <ProvisioningSection school={school} />
      {!v.connectConfigured && <p role="alert" className="mb-3 rounded-xl bg-ember-tint p-3 text-sm font-bold text-ember-dark">کلید اتصال Central تنظیم نشده است؛ نصب‌ها نمی‌توانند وصل شوند. (npm run connect:keys و مقدار CENTRAL_SIGNING_PRIVATE_KEY در .env)</p>}
      {!i ? (
        <p className="text-sm text-mist">هنوز نصبی برای این مدرسه فعال نشده است. در تب «کد فعال‌سازی» یک کد بسازید و روی سرور مدرسه دستور <code className="ltr">npm run central -- activate</code> را اجرا کنید.</p>
      ) : (
        <dl>
          <Row label="شناسهٔ نصب"><code className="ltr">{i.installationId}</code></Row>
          <Row label="اثر انگشت کلید عمومی"><code className="ltr">{i.keyFingerprint}</code></Row>
          <Row label="تاریخ فعال‌سازی">{faDateTime(i.activatedAt)}</Row>
          <Row label="آخرین گزارش">{i.lastSeenAt ? faDateTime(i.lastSeenAt) : "—"}</Row>
          <Row label="نسخهٔ محصول / ساختار دیتابیس"><span className="ltr">{i.coreVersion ?? "—"} / {i.schemaVersion ?? "—"}</span></Row>
          <Row label="همگام‌سازی تنظیمات">{i.inSync ? <Badge tone="green">هم‌گام</Badge> : <Badge tone="orange">منتظر اعمال در نصب</Badge>}</Row>
          <Row label="فاصلهٔ گزارش / آستانهٔ قطع">هر {faNumber(v.heartbeatIntervalSec)} ثانیه / پس از {faNumber(v.disconnectAfterSec)} ثانیه</Row>
          {i.disabledAt && <Row label="غیرفعال از">{faDateTime(i.disabledAt)}{i.disabledReason ? ` — ${i.disabledReason}` : ""}</Row>}
        </dl>
      )}
      {dialog === "disable" && (
        <ConfirmDialog title="غیرفعال‌سازی نصب" text="نصب پیام «غیرفعال» می‌گیرد و تنظیمات دیگر برایش ارسال نمی‌شود. سایت مدرسه همچنان با آخرین تنظیمات کار می‌کند." confirmLabel="غیرفعال شود" danger loading={disable.isPending} error={disable.error} onConfirm={() => void run("disable")} onClose={() => setDialog(null)}>
          <label className="mt-3 block text-sm font-bold text-navy">دلیل (اختیاری)<input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} className={`${inputClass} mt-1`} /></label>
        </ConfirmDialog>
      )}
      {dialog === "enable" && <ConfirmDialog title="فعال‌سازی دوباره" text="نصب در گزارش بعدی خود دوباره «متصل» می‌شود." confirmLabel="فعال شود" loading={enable.isPending} error={enable.error} onConfirm={() => void run("enable")} onClose={() => setDialog(null)} />}
      {dialog === "reset" && <ConfirmDialog title="بازنشانی اتصال" text="کلید این نصب بی‌اعتبار می‌شود و مدرسه به «در انتظار فعال‌سازی» برمی‌گردد. برای اتصال دوباره یک کد فعال‌سازی تازه لازم است. داده‌های مدرسه حذف نمی‌شود." confirmLabel="بازنشانی شود" danger loading={reset.isPending} error={reset.error} onConfirm={() => void run("reset")} onClose={() => setDialog(null)} />}
    </Card>
  );
}
