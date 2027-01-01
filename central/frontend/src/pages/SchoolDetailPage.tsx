import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ActivityList } from "../components/Activity";
import { CodesTab } from "../components/tabs/CodesTab";
import { FeaturesTab } from "../components/tabs/FeaturesTab";
import { InfoTab } from "../components/tabs/InfoTab";
import { InstallationTab } from "../components/tabs/InstallationTab";
import { SubscriptionTab } from "../components/tabs/SubscriptionTab";
import { Badge, Button, Card, ConfirmDialog, EmptyState, ErrorBox, Pagination, Spinner, Tabs, inputClass, useToast } from "../components/ui";
import { SCHOOL_STATUS } from "../lib/fa";
import { useActivity, useChangeStatus, useSchool } from "../lib/queries";
import type { SchoolStatus } from "../lib/types";

const TABS = [{ key: "info", label: "اطلاعات" }, { key: "subscription", label: "اشتراک" }, { key: "features", label: "امکانات" }, { key: "codes", label: "کد فعال‌سازی" }, { key: "installation", label: "اتصال نصب" }, { key: "activity", label: "فعالیت‌ها" }] as const;
type TabKey = (typeof TABS)[number]["key"];

function StatusDialog({ id, current, onClose }: { id: number; current: SchoolStatus; onClose: () => void }) {
  const change = useChangeStatus(id);
  const toast = useToast();
  const options = (Object.keys(SCHOOL_STATUS) as SchoolStatus[]).filter((s) => s !== current);
  const [status, setStatus] = useState<SchoolStatus>(options[0]);
  const [reason, setReason] = useState("");
  return (
    <ConfirmDialog title="تغییر وضعیت مدرسه" confirmLabel="تغییر وضعیت" danger={status === "SUSPENDED" || status === "INACTIVE"} loading={change.isPending} error={change.error}
      onConfirm={() => void change.mutateAsync({ status, reason: reason.trim() || undefined }).then(() => { toast("وضعیت مدرسه تغییر کرد"); onClose(); }).catch(() => undefined)} onClose={onClose}>
      <div className="space-y-3">
        <div><label htmlFor="ns" className="mb-1.5 block text-sm font-bold text-navy">وضعیت جدید</label>
          <select id="ns" className={inputClass} value={status} onChange={(e) => setStatus(e.target.value as SchoolStatus)}>{options.map((s) => <option key={s} value={s}>{SCHOOL_STATUS[s].label}</option>)}</select></div>
        <div><label htmlFor="rs" className="mb-1.5 block text-sm font-bold text-navy">دلیل (اختیاری)</label>
          <textarea id="rs" rows={2} maxLength={300} className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
      </div>
    </ConfirmDialog>
  );
}

function ActivityTab({ schoolId }: { schoolId: number }) {
  const [page, setPage] = useState(1);
  const q = useActivity({ schoolId, page });
  return (
    <Card>
      {q.isPending ? <Spinner /> : q.isError ? <ErrorBox error={q.error} onRetry={() => void q.refetch()} /> : q.data.items.length === 0
        ? <EmptyState title="فعالیتی ثبت نشده است" />
        : <><ActivityList items={q.data.items} showSchool={false} /><Pagination meta={q.data.meta} onPage={setPage} /></>}
    </Card>
  );
}

export default function SchoolDetailPage() {
  const raw = useParams().id ?? "";
  const id = /^\d+$/.test(raw) ? Number(raw) : 0;
  const [sp, setSp] = useSearchParams();
  const tab = (TABS.find((t) => t.key === sp.get("tab"))?.key ?? "info") as TabKey;
  const [changing, setChanging] = useState(false);
  const q = useSchool(id);

  if (!id) return <EmptyState title="نشانی مدرسه معتبر نیست" action={<Link to="/schools"><Button>بازگشت به مدارس</Button></Link>} />;
  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  const s = q.data;
  return (
    <>
      <Link to="/schools" className="mb-3 inline-flex items-center gap-1 text-sm font-bold text-lagoon-dark hover:underline"><ArrowRight className="h-4 w-4" aria-hidden />همهٔ مدارس</Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-navy">{s.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2"><Badge tone={SCHOOL_STATUS[s.status].tone}>{SCHOOL_STATUS[s.status].label}</Badge>{s.schoolType && <span className="text-sm text-mist">{s.schoolType}</span>}{s.city && <span className="text-sm text-mist">· {s.city}</span>}</div>
        </div>
        <Button variant="secondary" onClick={() => setChanging(true)}>تغییر وضعیت</Button>
      </div>
      <Tabs tabs={[...TABS]} value={tab} onChange={(k) => setSp(k === "info" ? {} : { tab: k }, { replace: true })} />
      {tab === "info" && <InfoTab school={s} />}
      {tab === "subscription" && <SubscriptionTab key={s.subscription?.endsAt ?? "none"} school={s} />}
      {tab === "features" && <FeaturesTab schoolId={s.id} />}
      {tab === "codes" && <CodesTab school={s} />}
      {tab === "installation" && <InstallationTab school={s} />}
      {tab === "activity" && <ActivityTab schoolId={s.id} />}
      {changing && <StatusDialog id={s.id} current={s.status} onClose={() => setChanging(false)} />}
    </>
  );
}
