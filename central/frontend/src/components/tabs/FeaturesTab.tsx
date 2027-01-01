import { useMemo, useState } from "react";
import { Badge, Button, Card, EmptyState, ErrorBox, Spinner, Switch, useToast } from "../ui";
import { ROLE_LABEL, faNumber } from "../../lib/fa";
import { useFeatures, useSaveFeatures } from "../../lib/queries";

const keyOf = (m: string, r: string) => `${m}:${r}`;

/** Which (module, role) pairs differ from what the server has: the ONLY thing that is sent on save. */
export function diffChanges(server: Map<string, boolean>, wanted: Map<string, boolean>) {
  const out: { moduleKey: string; role: string; enabled: boolean }[] = [];
  for (const [k, enabled] of wanted) if (server.get(k) !== enabled) { const [moduleKey, role] = k.split(":"); out.push({ moduleKey, role, enabled }); }
  return out;
}

export function FeaturesTab({ schoolId }: { schoolId: number }) {
  const q = useFeatures(schoolId);
  const save = useSaveFeatures(schoolId);
  const toast = useToast();
  const [wanted, setWanted] = useState<Map<string, boolean>>(new Map());

  const server = useMemo(() => new Map((q.data?.modules ?? []).flatMap((m) => m.roles.map((r) => [keyOf(m.key, r.role), r.enabled] as const))), [q.data]);
  const current = (k: string) => wanted.get(k) ?? server.get(k) ?? true;
  const changes = diffChanges(server, new Map([...wanted].filter(([k, v]) => server.get(k) !== v)));

  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  const modules = q.data.modules;
  if (!modules.length) return <EmptyState title="فهرست امکانات خالی است" />;

  const set = (k: string, v: boolean) => setWanted((w) => { const n = new Map(w); if (server.get(k) === v) n.delete(k); else n.set(k, v); return n; });
  const setModule = (key: string, roles: string[], v: boolean) => roles.forEach((r) => set(keyOf(key, r), v));
  const total = [...server.keys()].length;
  const enabledNow = [...server.keys()].filter(current).length;

  async function submit() {
    try { const r = await save.mutateAsync(changes); setWanted(new Map()); toast(r.changed ? `${faNumber(r.changed)} تغییر ذخیره شد` : "تغییری وجود نداشت", r.changed ? "ok" : "info"); }
    catch (e) { toast(e instanceof Error ? e.message : "ذخیره نشد", "error"); }
  }

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-base font-extrabold text-navy" data-testid="features-summary">{faNumber(enabledNow)} از {faNumber(total)} امکان فعال است</p>
          <p className="text-xs text-mist">امکان‌های غیرفعال در قرارداد این مدرسه نیستند. این تنظیمات فعلاً فقط در مرکز نگه‌داری می‌شوند و در مرحلهٔ بعد به نصب مدرسه ارسال خواهند شد.</p>
        </div>
        <div className="flex items-center gap-2">
          {changes.length > 0 && <Badge tone="orange">{faNumber(changes.length)} تغییر ذخیره‌نشده</Badge>}
          <Button variant="secondary" disabled={!changes.length} onClick={() => setWanted(new Map())}>بازگردانی</Button>
          <Button disabled={!changes.length} loading={save.isPending} onClick={() => void submit()}>ذخیرهٔ امکانات</Button>
        </div>
      </div>
      <ul className="divide-y divide-line">
        {modules.map((m) => {
          const roles = m.roles.map((r) => r.role);
          const allOn = roles.every((r) => current(keyOf(m.key, r)));
          const allOff = roles.every((r) => !current(keyOf(m.key, r)));
          return (
            <li key={m.key} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-[10rem]"><p className="font-bold text-navy">{m.label}</p><p className="text-xs text-mist ltr">{m.key}</p></div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                {m.roles.map((r) => (
                  <label key={r.role} className="flex items-center gap-2 text-sm"><span className="text-mist">{ROLE_LABEL[r.role]}</span>
                    <Switch checked={current(keyOf(m.key, r.role))} onChange={(v) => set(keyOf(m.key, r.role), v)} label={`${m.label} برای ${ROLE_LABEL[r.role]}`} /></label>
                ))}
                <span className="flex gap-1">
                  <Button variant="ghost" className="px-2 py-1 text-xs" disabled={allOn} onClick={() => setModule(m.key, roles, true)} aria-label={`روشن‌کردن همهٔ نقش‌های ${m.label}`}>همه روشن</Button>
                  <Button variant="ghost" className="px-2 py-1 text-xs" disabled={allOff} onClick={() => setModule(m.key, roles, false)} aria-label={`خاموش‌کردن همهٔ نقش‌های ${m.label}`}>همه خاموش</Button>
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
