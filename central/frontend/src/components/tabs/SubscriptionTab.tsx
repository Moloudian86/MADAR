import { useState } from "react";
import { Badge, Button, Card, ErrorBox, Field, fieldErrors, inputClass, useToast } from "../ui";
import { SUBSCRIPTION_STATUS, addDaysInput, daysLeftText, faDate, todayInput } from "../../lib/fa";
import { useSaveSubscription } from "../../lib/queries";
import type { SchoolDetail } from "../../lib/types";

const STATUSES = ["TRIAL", "ACTIVE", "EXPIRED", "CANCELLED"] as const;

export function validateSubscription(v: { startsAt: string; endsAt: string }): Record<string, string> {
  const e: Record<string, string> = {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.startsAt)) e.startsAt = "تاریخ شروع را انتخاب کنید";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.endsAt)) e.endsAt = "تاریخ پایان را انتخاب کنید";
  if (!e.startsAt && !e.endsAt && v.endsAt < v.startsAt) e.endsAt = "تاریخ پایان نباید قبل از تاریخ شروع باشد";
  return e;
}

export function SubscriptionTab({ school }: { school: SchoolDetail }) {
  const sub = school.subscription;
  const save = useSaveSubscription(school.id);
  const toast = useToast();
  const [v, setV] = useState({ status: sub?.status ?? "TRIAL", planName: sub?.planName ?? "", startsAt: sub?.startsAt ?? todayInput(), endsAt: sub?.endsAt ?? addDaysInput(30), notes: sub?.notes ?? "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<unknown>(null);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV((o) => ({ ...o, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setServerError(null);
    const local = validateSubscription(v);
    setErrors(local);
    if (Object.keys(local).length) return;
    try { await save.mutateAsync(v); toast("اشتراک ذخیره شد"); } catch (err) { setErrors(fieldErrors(err)); setServerError(err); }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <Card>
        <form onSubmit={submit} noValidate className="space-y-4">
          {serverError && Object.keys(errors).length === 0 ? <ErrorBox error={serverError} /> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="وضعیت اشتراک" required error={errors.status}>{(id) => <select id={id} className={inputClass} value={v.status} onChange={set("status")}>{STATUSES.map((s) => <option key={s} value={s}>{SUBSCRIPTION_STATUS[s].label}</option>)}</select>}</Field>
            <Field label="نام طرح" error={errors.planName} hint="مثلاً سالانه (اختیاری)">{(id) => <input id={id} className={inputClass} value={v.planName} onChange={set("planName")} />}</Field>
            <Field label="تاریخ شروع" required error={errors.startsAt} hint={faDate(v.startsAt)}>{(id, bad) => <input id={id} type="date" className={`${inputClass} ${bad ? "border-red-400" : ""}`} value={v.startsAt} onChange={set("startsAt")} />}</Field>
            <Field label="تاریخ پایان" required error={errors.endsAt} hint={faDate(v.endsAt)}>{(id, bad) => <input id={id} type="date" className={`${inputClass} ${bad ? "border-red-400" : ""}`} value={v.endsAt} onChange={set("endsAt")} />}</Field>
          </div>
          <Field label="یادداشت" error={errors.notes}>{(id) => <textarea id={id} rows={2} className={inputClass} value={v.notes} onChange={set("notes")} />}</Field>
          <div className="flex justify-end"><Button type="submit" loading={save.isPending}>ذخیرهٔ اشتراک</Button></div>
        </form>
      </Card>
      <Card className="h-fit">
        <h2 className="mb-3 text-base font-extrabold text-navy">وضعیت امروز</h2>
        {!sub ? <p className="text-sm text-mist">برای این مدرسه هنوز اشتراکی ثبت نشده است.</p> : (
          <div className="space-y-2 text-sm">
            <Badge tone={SUBSCRIPTION_STATUS[sub.effectiveStatus].tone}>{SUBSCRIPTION_STATUS[sub.effectiveStatus].label}</Badge>
            {sub.effectiveStatus !== sub.status && <p className="text-xs text-ember-dark">وضعیت ثبت‌شده «{SUBSCRIPTION_STATUS[sub.status].label}» است ولی چون تاریخ پایان گذشته، منقضی حساب می‌شود.</p>}
            <p className={sub.endingSoon ? "font-bold text-ember-dark" : "text-ink"}>{daysLeftText(sub.daysLeft)}</p>
            <p className="text-mist">از {faDate(sub.startsAt)} تا {faDate(sub.endsAt)}</p>
          </div>
        )}
      </Card>
    </div>
  );
}
