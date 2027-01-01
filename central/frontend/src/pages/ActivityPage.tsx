import { ScrollText } from "lucide-react";
import { useState } from "react";
import { ActivityList } from "../components/Activity";
import { Card, EmptyState, ErrorBox, PageTitle, Pagination, Spinner, inputClass } from "../components/ui";
import { ACTION_LABEL } from "../lib/fa";
import { useActivity } from "../lib/queries";

export default function ActivityPage() {
  const [action, setAction] = useState("");
  const [page, setPage] = useState(1);
  const q = useActivity({ action: action || undefined, page });
  return (
    <>
      <PageTitle title="فعالیت‌ها" subtitle="تاریخچهٔ کارهایی که مالک در پنل انجام داده است" />
      <Card>
        <div className="mb-3 max-w-xs">
          <label htmlFor="act" className="mb-1.5 block text-sm font-bold text-navy">نوع فعالیت</label>
          <select id="act" className={inputClass} value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }}>
            <option value="">همه</option>
            {Object.entries(ACTION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        {q.isPending ? <Spinner /> : q.isError ? <ErrorBox error={q.error} onRetry={() => void q.refetch()} /> : q.data.items.length === 0
          ? <EmptyState icon={<ScrollText className="h-10 w-10" />} title="فعالیتی پیدا نشد" text={action ? "برای این نوع فعالیت موردی ثبت نشده است." : "هنوز کاری در پنل انجام نشده است."} />
          : <><ActivityList items={q.data.items} /><Pagination meta={q.data.meta} onPage={setPage} /></>}
      </Card>
    </>
  );
}
