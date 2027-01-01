import { Check, Copy, KeyRound } from "lucide-react";
import { useState } from "react";
import { Badge, Button, Card, ConfirmDialog, EmptyState, ErrorBox, Modal, Spinner, inputClass, useToast } from "../ui";
import { CODE_STATUS, faDateTime, faNumber } from "../../lib/fa";
import { useCodes, useCreateCode, useRevokeCode } from "../../lib/queries";
import type { SchoolDetail } from "../../lib/types";

const DAYS = [3, 7, 14, 30, 60, 90];

/** The raw code is shown here, ONCE. Closing this window forgets it (it is only kept in this component's memory, never stored). */
export function RevealCode({ code, hint, expiresAt, onClose }: { code: string; hint: string; expiresAt: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(code); setCopied(true); } catch { setCopied(false); }
  }
  return (
    <Modal title="کد فعال‌سازی ساخته شد" onClose={onClose} footer={<Button onClick={onClose}>کپی کردم، بستن</Button>}>
      <div role="alert" className="mb-4 rounded-xl bg-ember-tint p-3 text-sm font-bold text-ember-dark">این کد فقط همین یک بار نمایش داده می‌شود. همین حالا آن را کپی و امن نگه دارید؛ بعد از بستن این پنجره دیگر قابل مشاهده نیست (فقط …{hint} دیده می‌شود).</div>
      <div className="flex items-center gap-2">
        <code data-testid="raw-code" className="ltr flex-1 select-all break-all rounded-xl bg-navy px-3 py-3 text-center text-base font-bold tracking-wider text-ivory">{code}</code>
        <Button variant="secondary" onClick={() => void copy()} aria-label="کپی کد">{copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}{copied ? "کپی شد" : "کپی"}</Button>
      </div>
      <p className="mt-3 text-xs text-mist">اعتبار تا: {faDateTime(expiresAt)}</p>
    </Modal>
  );
}

export function CodesTab({ school }: { school: SchoolDetail }) {
  const q = useCodes(school.id);
  const create = useCreateCode(school.id);
  const revoke = useRevokeCode();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [days, setDays] = useState(14);
  const [reveal, setReveal] = useState<{ code: string; hint: string; expiresAt: string } | null>(null);
  const [toRevoke, setToRevoke] = useState<number | null>(null);

  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  const hasActive = q.data.some((c) => c.status === "ACTIVE");
  const closed = school.status === "INACTIVE";

  async function make() {
    try { const r = await create.mutateAsync({ expiresInDays: days }); setCreating(false); setReveal({ code: r.code, hint: r.hint, expiresAt: r.expiresAt }); }
    catch { /* shown inside the dialog */ }
  }

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-mist">کد فعال‌سازی برای اتصال نصب این مدرسه در مرحلهٔ بعد استفاده می‌شود. فقط یک کد قابل‌استفاده در هر زمان وجود دارد و متن اصلی آن ذخیره نمی‌شود.</p>
        <Button disabled={hasActive || closed} onClick={() => { create.reset(); setCreating(true); }} title={hasActive ? "ابتدا کد فعلی را لغو کنید" : closed ? "مدرسهٔ غیرفعال" : undefined}><KeyRound className="h-4 w-4" aria-hidden />ساخت کد جدید</Button>
      </div>
      {q.data.length === 0 ? <EmptyState icon={<KeyRound className="h-10 w-10" />} title="هنوز کدی ساخته نشده است" text="با «ساخت کد جدید» یک کد یک‌بارمصرف بسازید." /> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] text-sm">
            <thead><tr className="border-b border-line text-right text-xs text-mist"><th className="py-2 font-bold">کد</th><th className="font-bold">وضعیت</th><th className="font-bold">انقضا</th><th className="font-bold">ساخته‌شده</th><th /></tr></thead>
            <tbody>
              {q.data.map((c) => (
                <tr key={c.id} className="border-b border-line/60">
                  <td className="py-3 font-bold text-navy ltr">MADAR-••••-…{c.hint}</td>
                  <td><Badge tone={CODE_STATUS[c.status].tone}>{CODE_STATUS[c.status].label}</Badge></td>
                  <td className="text-xs text-mist">{faDateTime(c.expiresAt)}</td>
                  <td className="text-xs text-mist">{faDateTime(c.createdAt)}{c.createdBy && ` · ${c.createdBy}`}</td>
                  <td className="text-left">{!c.usedAt && !c.revokedAt && <Button variant="ghost" className="text-ember-dark" onClick={() => setToRevoke(c.id)}>لغو</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {creating && (
        <ConfirmDialog title="ساخت کد فعال‌سازی" confirmLabel="ساخت کد" loading={create.isPending} error={create.error} onConfirm={() => void make()} onClose={() => setCreating(false)}>
          <label htmlFor="days" className="mb-1.5 block text-sm font-bold text-navy">مدت اعتبار</label>
          <select id="days" className={inputClass} value={days} onChange={(e) => setDays(Number(e.target.value))}>{DAYS.map((d) => <option key={d} value={d}>{faNumber(d)} روز</option>)}</select>
        </ConfirmDialog>
      )}
      {reveal && <RevealCode {...reveal} onClose={() => setReveal(null)} />}
      {toRevoke !== null && (
        <ConfirmDialog title="لغو کد فعال‌سازی" text="این کد دیگر قابل استفاده نخواهد بود. ادامه می‌دهید؟" confirmLabel="لغو کد" danger loading={revoke.isPending} error={revoke.error}
          onConfirm={() => void revoke.mutateAsync(toRevoke).then(() => { setToRevoke(null); toast("کد لغو شد"); }).catch(() => undefined)} onClose={() => { setToRevoke(null); revoke.reset(); }} />
      )}
    </Card>
  );
}
