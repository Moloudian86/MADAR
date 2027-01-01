import { CSSProperties, ReactNode } from "react";
import { CalendarHeart, ClipboardList, FileText, GraduationCap, Mail, Newspaper, NotebookPen, ShieldCheck, UserCheck, Users } from "lucide-react";
import { useAuth } from "../../../auth/AuthContext";
import { BarChart, CHART_COLORS, DonutChart } from "../../../components/admin/charts";
import type { Point } from "../../../components/admin/charts";
import { PageHero } from "../../../components/admin/kit";
import { CountUp, Reveal, StatTile } from "../../../components/admin/ui";
import type { Tone } from "../../../components/admin/ui";
import { ErrorState, Skeleton } from "../../../components/ui/States";
import { useBrand } from "../../../hooks/useBrand";
import { useAdminClasses, useAdminStats } from "../../../hooks/usePanelApi";

const todayFa = new Intl.DateTimeFormat("fa-IR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const greeting = () => { const h = new Date().getHours(); return h < 12 ? "صبح بخیر" : h < 17 ? "ظهر بخیر" : h < 20 ? "عصر بخیر" : "شب بخیر"; };

interface Tile { label: string; value: number | null; tone: Tone; icon: ReactNode; to?: string }

/** Every number on this page comes from the database (useAdminStats / useAdminClasses). A number the signed-in
 *  admin may not see arrives as null from the server and its tile / chart is simply not shown — never replaced
 *  with a placeholder value. */
export default function AdminDashboard() {
  const { user } = useAuth();
  const { brand } = useBrand();
  const { data, isLoading, isError, refetch } = useAdminStats();
  const { data: classes } = useAdminClasses();

  if (isLoading) return <Skeleton className="h-96" />;
  if (isError || !data) return <ErrorState onRetry={() => refetch()} />;

  const tiles = ([
    { label: "ثبت‌نام‌های در انتظار بررسی", value: data.pendingEnrollments, tone: "ember", icon: <ClipboardList className="h-[1.15rem] w-[1.15rem]" />, to: "/panel/admin/enrollments" },
    { label: "پیام‌های خوانده‌نشده", value: data.unreadMessages, tone: "ember", icon: <Mail className="h-[1.15rem] w-[1.15rem]" />, to: "/panel/admin/messages" },
    { label: "کل درخواست‌های ثبت‌نام", value: data.totalEnrollments, tone: "navy", icon: <FileText className="h-[1.15rem] w-[1.15rem]" />, to: "/panel/admin/enrollments" },
    { label: "دانش‌آموز فعال", value: data.students, tone: "lagoon", icon: <GraduationCap className="h-[1.15rem] w-[1.15rem]" />, to: "/panel/admin/students" },
    { label: "والدین", value: data.parents, tone: "navy", icon: <Users className="h-[1.15rem] w-[1.15rem]" />, to: "/panel/admin/parents" },
    { label: "معلم فعال", value: data.teachers, tone: "lagoon", icon: <UserCheck className="h-[1.15rem] w-[1.15rem]" />, to: "/panel/admin/staff" },
    { label: "حساب کادر و معلم", value: data.staffAccounts, tone: "navy", icon: <ShieldCheck className="h-[1.15rem] w-[1.15rem]" />, to: "/panel/admin/staff" },
    { label: "خبر منتشرشده", value: data.publishedNews, tone: "lagoon", icon: <Newspaper className="h-[1.15rem] w-[1.15rem]" />, to: "/panel/admin/news" },
    { label: "خبر پیش‌نویس", value: data.draftNews, tone: "mist", icon: <NotebookPen className="h-[1.15rem] w-[1.15rem]" />, to: "/panel/admin/news" },
    { label: "رویداد پیش رو", value: data.upcomingEvents, tone: "ember", icon: <CalendarHeart className="h-[1.15rem] w-[1.15rem]" />, to: "/panel/admin/events" },
  ] satisfies Tile[]).filter((t) => t.value !== null);

  // ---- real-data charts (no chart is drawn from numbers that are not actually available) ----
  const communityPoints: Point[] | null =
    data.students !== null && data.parents !== null && data.teachers !== null && data.staffAccounts !== null
      ? [
          { label: "دانش‌آموز", value: data.students },
          { label: "والدین", value: data.parents },
          { label: "معلم", value: data.teachers },
          { label: "کادر", value: data.staffAccounts },
        ]
      : null;

  const classPoints: Point[] | null =
    classes && classes.length > 0
      ? [...classes].sort((a, b) => b.studentCount - a.studentCount).slice(0, 8).map((c) => ({ label: c.name, value: c.studentCount }))
      : null;

  const enrollmentSlices =
    data.pendingEnrollments !== null && data.totalEnrollments !== null && data.totalEnrollments >= data.pendingEnrollments
      ? [
          { label: "در انتظار بررسی", value: data.pendingEnrollments, color: CHART_COLORS.ember },
          { label: "بررسی‌شده", value: data.totalEnrollments - data.pendingEnrollments, color: CHART_COLORS.lagoon },
        ]
      : null;

  const newsSlices =
    data.publishedNews !== null && data.draftNews !== null
      ? [
          { label: "منتشرشده", value: data.publishedNews, color: CHART_COLORS.lagoon },
          { label: "پیش‌نویس", value: data.draftNews, color: CHART_COLORS.muted },
        ]
      : null;

  return (
    <>
      <PageHero eyebrow={`پنل مدیریت ${brand.school.name}`} title={`${greeting()}${user ? "، " + user.firstName : ""}`} subtitle={`${todayFa.format(new Date())} · خلاصه‌ای از وضعیت مدرسه بر پایهٔ اطلاعات واقعی پایگاه داده`} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map((t, i) => (
          <div key={t.label} className="adm-rise" style={{ "--d": `${i * 55}ms` } as CSSProperties}>
            <StatTile label={t.label} value={<CountUp value={t.value as number} />} tone={t.tone} icon={t.icon} to={t.to} />
          </div>
        ))}
      </div>

      {(communityPoints || classPoints || enrollmentSlices || newsSlices) && (
        <div className="mt-6 grid gap-5 xl:grid-cols-2">
          {classPoints ? (
            <Reveal className="xl:col-span-2">
              <ChartCard title="توزیع دانش‌آموزان در کلاس‌ها" hint="تعداد دانش‌آموز فعال هر کلاس (۸ کلاس پرجمعیت‌تر)">
                <BarChart items={classPoints} title="توزیع دانش‌آموزان در کلاس‌ها" />
              </ChartCard>
            </Reveal>
          ) : communityPoints ? (
            <Reveal className="xl:col-span-2">
              <ChartCard title="ترکیب جامعهٔ مدرسه" hint="شمار دانش‌آموزان، والدین، معلمان و کادر">
                <BarChart items={communityPoints} title="ترکیب جامعهٔ مدرسه" />
              </ChartCard>
            </Reveal>
          ) : null}

          {enrollmentSlices && (
            <Reveal delay={80}>
              <ChartCard title="وضعیت ثبت‌نام‌ها" hint="از مجموع درخواست‌های ثبت‌نام">
                <DonutChart slices={enrollmentSlices} title="وضعیت ثبت‌نام‌ها" centerLabel="درخواست" />
              </ChartCard>
            </Reveal>
          )}

          {newsSlices && (
            <Reveal delay={140}>
              <ChartCard title="وضعیت محتوای خبری" hint="اخبار منتشرشده در برابر پیش‌نویس">
                <DonutChart slices={newsSlices} title="وضعیت محتوای خبری" centerLabel="خبر" />
              </ChartCard>
            </Reveal>
          )}
        </div>
      )}
    </>
  );
}

function ChartCard({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="adm-panel adm-lift p-5 sm:p-6">
      <h2 className="text-base font-extrabold text-navy">{title}</h2>
      {hint && <p className="mt-0.5 text-xs text-mist">{hint}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}
