import { PlugZap } from "lucide-react";
import { useState } from "react";
import { Badge, Button, Card, ConfirmDialog, ErrorBox, Spinner, inputClass, useToast } from "../ui";
import { CONNECTION_STATE, faDateTime, faNumber } from "../../lib/fa";
import { useInstallation, useInstallationAction } from "../../lib/queries";
import type { SchoolDetail } from "../../lib/types";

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
