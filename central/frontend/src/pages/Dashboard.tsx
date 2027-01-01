import { AlarmClock, Building2, CircleOff, Hourglass, PauseCircle, PlusCircle, School, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ActivityList } from "../components/Activity";
import { Badge, Button, Card, EmptyState, ErrorBox, PageTitle, Spinner } from "../components/ui";
import { SUBSCRIPTION_STATUS, daysLeftText, faDate, faNumber } from "../lib/fa";
import { useDashboard } from "../lib/queries";

function Stat({ label, value, icon, to, tone }: { label: string; value: number; icon: ReactNode; to: string; tone: string }) {
  return (
    <Link to={to} className="group rounded-2xl border border-line bg-white p-4 shadow-sm transition hover:border-lagoon">
      <div className="flex items-center justify-between"><span className={`rounded-xl p-2 ${tone}`} aria-hidden>{icon}</span><span className="text-3xl font-extrabold text-navy num" data-testid={`stat-${label}`}>{faNumber(value)}</span></div>
      <p className="mt-3 text-sm font-bold text-mist group-hover:text-navy">{label}</p>
    </Link>
  );
}

export default function Dashboard() {
  const q = useDashboard();
  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  const d = q.data;
  const empty = d.schools.total === 0;
  return (
    <>
      <PageTitle title="داشبورد" subtitle="وضعیت مدارس و اشتراک‌ها (اطلاعات زنده از پایگاه‌دادهٔ مرکزی)" actions={<Link to="/schools/new"><Button><PlusCircle className="h-4 w-4" aria-hidden />ثبت مدرسهٔ جدید</Button></Link>} />
      {empty && (
        <div className="mb-6">
          <EmptyState icon={<Building2 className="h-10 w-10" />} title="هنوز مدرسه‌ای ثبت نشده است" text="با ثبت اولین مدرسه شروع کنید. ثبت مدرسه در این پنل، دیتابیس یا نصب جدیدی نمی‌سازد؛ فقط اطلاعات مدیریتی و قراردادی آن را نگه می‌دارد."
            action={<Link to="/schools/new"><Button>ثبت اولین مدرسه</Button></Link>} />
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="کل مدارس" value={d.schools.total} icon={<School className="h-5 w-5" />} to="/schools" tone="bg-navy/10 text-navy" />
        <Stat label="مدارس فعال" value={d.schools.active} icon={<ShieldCheck className="h-5 w-5" />} to="/schools?status=ACTIVE" tone="bg-emerald-50 text-emerald-700" />
        <Stat label="در انتظار فعال‌سازی" value={d.schools.pending} icon={<Hourglass className="h-5 w-5" />} to="/schools?status=PENDING" tone="bg-ember-tint text-ember-dark" />
        <Stat label="تعلیق‌شده" value={d.schools.suspended} icon={<PauseCircle className="h-5 w-5" />} to="/schools?status=SUSPENDED" tone="bg-red-50 text-red-700" />
        <Stat label="غیرفعال" value={d.schools.inactive} icon={<CircleOff className="h-5 w-5" />} to="/schools?status=INACTIVE" tone="bg-gray-100 text-gray-700" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-navy"><AlarmClock className="h-5 w-5 text-ember" aria-hidden />اشتراک‌های نزدیک به پایان</h2>
            <Badge tone={d.subscriptions.expiredCount ? "red" : "gray"}>{faNumber(d.subscriptions.expiredCount)} منقضی</Badge>
          </div>
          {d.subscriptions.endingSoon.length === 0 ? (
            <EmptyState title={`اشتراکی در ${faNumber(d.subscriptions.endingSoonDays)} روز آینده تمام نمی‌شود`} text={empty ? undefined : "وقتی اشتراکی نزدیک به پایان باشد، اینجا دیده می‌شود."} />
          ) : (
            <ul className="divide-y divide-line">
              {d.subscriptions.endingSoon.map((s) => (
                <li key={s.schoolId} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0"><Link to={`/schools/${s.schoolId}?tab=subscription`} className="font-bold text-navy hover:underline">{s.schoolName}</Link><p className="text-xs text-mist">پایان: {faDate(s.endsAt)}</p></div>
                  <div className="flex shrink-0 flex-col items-end gap-1"><Badge tone={s.daysLeft <= 7 ? "red" : "orange"}>{daysLeftText(s.daysLeft)}</Badge><span className="text-xs text-mist">{SUBSCRIPTION_STATUS[s.status].label}</span></div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <div className="mb-1 flex items-center justify-between"><h2 className="text-lg font-extrabold text-navy">فعالیت‌های اخیر</h2><Link to="/activity" className="text-sm font-bold text-lagoon-dark hover:underline">همه</Link></div>
          {d.recentActivity.length === 0 ? <EmptyState title="هنوز فعالیتی ثبت نشده است" text="هر کاری که در پنل انجام دهید اینجا ثبت می‌شود." /> : <ActivityList items={d.recentActivity} />}
        </Card>
      </div>
    </>
  );
}
