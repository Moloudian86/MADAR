import { Building2, PlusCircle, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Badge, Button, Card, EmptyState, ErrorBox, PageTitle, Pagination, Spinner, inputClass } from "../components/ui";
import { SCHOOL_STATUS, SUBSCRIPTION_STATUS, daysLeftText, faDate } from "../lib/fa";
import { useSchools } from "../lib/queries";
import type { School } from "../lib/types";

const SUB_FILTERS = [["", "همهٔ اشتراک‌ها"], ["ACTIVE", "فعال"], ["TRIAL", "آزمایشی"], ["ENDING_SOON", "نزدیک به پایان"], ["EXPIRED", "منقضی"], ["CANCELLED", "لغوشده"], ["NONE", "بدون اشتراک"]] as const;

export function SubscriptionBadge({ s }: { s: School["subscription"] }) {
  if (!s) return <span className="text-xs text-mist">ثبت نشده</span>;
  const st = SUBSCRIPTION_STATUS[s.effectiveStatus];
  return <div className="flex flex-col items-start gap-1"><Badge tone={st.tone}>{st.label}</Badge>{(s.effectiveStatus === "ACTIVE" || s.effectiveStatus === "TRIAL") && <span className={`text-xs ${s.endingSoon ? "font-bold text-ember-dark" : "text-mist"}`}>{daysLeftText(s.daysLeft)}</span>}</div>;
}

export default function SchoolsPage() {
  const [sp, setSp] = useSearchParams();
  const status = sp.get("status") ?? "";
  const subscription = sp.get("subscription") ?? "";
  const search = sp.get("search") ?? "";
  const page = Number(sp.get("page") ?? 1) || 1;
  const [text, setText] = useState(search);
  const update = (patch: Record<string, string>) => { const n = new URLSearchParams(sp); for (const [k, v] of Object.entries(patch)) { if (v) n.set(k, v); else n.delete(k); } if (!("page" in patch)) n.delete("page"); setSp(n, { replace: true }); };

  useEffect(() => { const t = setTimeout(() => { if (text !== search) update({ search: text.trim() }); }, 300); return () => clearTimeout(t); }, [text]); // eslint-disable-line react-hooks/exhaustive-deps

  const q = useSchools({ search: search || undefined, status: status || undefined, subscription: subscription || undefined, page });
  const filtered = !!(search || status || subscription);

  return (
    <>
      <PageTitle title="مدارس" subtitle="مدارسی که محصول MADAR را دارند" actions={<Link to="/schools/new"><Button><PlusCircle className="h-4 w-4" aria-hidden />ثبت مدرسهٔ جدید</Button></Link>} />
      <Card>
        <div className="mb-4 grid gap-3 md:grid-cols-[1fr_12rem_12rem]">
          <div className="relative">
            <label htmlFor="q" className="sr-only">جست‌وجو</label>
            <Search className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-mist" aria-hidden />
            <input id="q" type="search" className={`${inputClass} pr-9`} placeholder="جست‌وجو در نام، شهر، مسئول یا تلفن…" value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          <div><label htmlFor="st" className="sr-only">وضعیت مدرسه</label>
            <select id="st" className={inputClass} value={status} onChange={(e) => update({ status: e.target.value })}>
              <option value="">همهٔ وضعیت‌ها</option>{Object.entries(SCHOOL_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select></div>
          <div><label htmlFor="sub" className="sr-only">اشتراک</label>
            <select id="sub" className={inputClass} value={subscription} onChange={(e) => update({ subscription: e.target.value })}>
              {SUB_FILTERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select></div>
        </div>

        {q.isPending ? <Spinner /> : q.isError ? <ErrorBox error={q.error} onRetry={() => void q.refetch()} /> : q.data.items.length === 0 ? (
          filtered
            ? <EmptyState icon={<Search className="h-10 w-10" />} title="مدرسه‌ای با این شرایط پیدا نشد" text="جست‌وجو یا فیلترها را تغییر دهید." action={<Button variant="secondary" onClick={() => { setText(""); setSp({}, { replace: true }); }}>پاک‌کردن فیلترها</Button>} />
            : <EmptyState icon={<Building2 className="h-10 w-10" />} title="هنوز مدرسه‌ای ثبت نشده است" text="اولین مدرسه را ثبت کنید." action={<Link to="/schools/new"><Button>ثبت مدرسهٔ جدید</Button></Link>} />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[46rem] text-sm">
                <thead><tr className="border-b border-line text-right text-xs text-mist">
                  <th className="py-2 pr-2 font-bold">مدرسه</th><th className="font-bold">مسئول</th><th className="font-bold">وضعیت</th><th className="font-bold">اشتراک</th><th className="font-bold">نصب</th><th className="font-bold">تاریخ ثبت</th>
                </tr></thead>
                <tbody>
                  {q.data.items.map((s) => (
                    <tr key={s.id} className="border-b border-line/60 align-top hover:bg-ivory/60">
                      <td className="py-3 pr-2"><Link to={`/schools/${s.id}`} className="font-bold text-navy hover:underline">{s.name}</Link><p className="text-xs text-mist">{[s.schoolType, s.city].filter(Boolean).join(" · ") || "—"}</p></td>
                      <td><p>{s.contactName}</p><p className="text-xs text-mist ltr">{s.contactPhone ?? s.phone}</p></td>
                      <td><Badge tone={SCHOOL_STATUS[s.status].tone}>{SCHOOL_STATUS[s.status].label}</Badge></td>
                      <td><SubscriptionBadge s={s.subscription} /></td>
                      <td>{s.installationId ? <Badge tone="teal">متصل</Badge> : <span className="text-xs text-mist">متصل نشده</span>}</td>
                      <td className="text-xs text-mist">{faDate(s.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination meta={q.data.meta} onPage={(p) => update({ page: String(p) })} />
          </>
        )}
      </Card>
    </>
  );
}
