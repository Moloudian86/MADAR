import {
  Award, BellRing, BookMarked, BookOpenCheck, CalendarCheck2, CalendarDays, ClipboardList, Flame, GraduationCap, Megaphone, NotebookPen,
  Sparkles, Star, Trophy,
} from "lucide-react";
import { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useOverview } from "../panel/OverviewContext";
import { ErrorState, Skeleton } from "../ui/States";
import { useLatestNews } from "../../hooks/useApi";
import { usePageTitle } from "../../hooks/usePageTitle";
import { formatDate, formatNumber, formatTime } from "../../lib/format";
import { formatScore, SUBMISSION_LABEL } from "../../lib/labels";
import { Weekday } from "../../panelTypes";
import { useGradeLabel } from "../../hooks/usePanelApi";
import { FunEmpty, GlowCard, KpiCard, Pill, ProgressBar, SectionHeading, themeOf, THEMES } from "./kit";

const dayPart = () => { const h = new Date().getHours(); return h < 12 ? "صبح بخیر" : h < 17 ? "روز بخیر" : h < 20 ? "عصر بخیر" : "شب بخیر"; };
// Iran's school week is Saturday–Thursday; Friday has no classes.
const JS_DAY_TO_WEEKDAY: Record<number, Weekday | null> = { 0: "SUNDAY", 1: "MONDAY", 2: "TUESDAY", 3: "WEDNESDAY", 4: "THURSDAY", 5: null, 6: "SATURDAY" };
const todayFa = new Intl.DateTimeFormat("fa-IR", { dateStyle: "full" });

const SUBMISSION_PILL_THEME: Record<string, number> = { NOT_SUBMITTED: 3, LATE: 3, SUBMITTED: 1, NOT_REQUIRED: 0 };

/**
 * The student's own dashboard: a colourful welcome, four live stat cards, today's timetable, recent homework,
 * academic progress and the school's latest announcements — every figure below comes from useOverview() / the
 * news API, nothing is invented. Reused across the 6 grade levels (1–6).
 */
export default function StudentDashboard() {
  const gradeName = useGradeLabel();
  usePageTitle("داشبورد");
  const overview = useOverview(); // StudentScope above this route already handled loading/error for the whole overview
  const { student, schedule, grades, reportCard, attendance, homeworks, homeworkPending } = overview;
  const news = useLatestNews(4);

  const todayWeekday = JS_DAY_TO_WEEKDAY[new Date().getDay()];
  const todayLessons = [...schedule].filter((s) => s.weekday === todayWeekday).sort((a, b) => (a.startTime ?? "").localeCompare(b.startTime ?? ""));

  const pendingHomework = homeworkPending.reduce((n, p) => n + p.pending, 0);
  const upcomingHomework = [...homeworks]
    .filter((h) => h.isActive && h.requiresSubmission && h.status === "NOT_SUBMITTED")
    .sort((a, b) => +new Date(a.deadline) - +new Date(b.deadline))
    .slice(0, 4);

  const latestGrade = [...grades].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))[0] ?? null;

  const attSummary = attendance.summary;
  const attTotal = attSummary.present + attSummary.absent + attSummary.late + attSummary.excused;
  const attRate = attTotal > 0 ? Math.round((attSummary.present / attTotal) * 100) : null;

  const requiresCount = homeworks.filter((h) => h.requiresSubmission).length;
  const doneCount = homeworks.filter((h) => h.requiresSubmission && (h.status === "SUBMITTED" || h.status === "LATE")).length;
  const homeworkRate = requiresCount > 0 ? Math.round((doneCount / requiresCount) * 100) : null;
  const avg = reportCard.term1Average ?? reportCard.term2Average;

  // Honest, threshold-based recognitions from real numbers only — never fabricated, and simply omitted when the data doesn't earn them.
  const badges: { icon: typeof Award; text: string; theme: typeof THEMES[number] }[] = [];
  if (attRate !== null && attRate >= 90) badges.push({ icon: CalendarCheck2, text: "حضور عالی", theme: THEMES[1] });
  if (pendingHomework === 0 && requiresCount > 0) badges.push({ icon: BookOpenCheck, text: "تکالیف به‌روز", theme: THEMES[3] });
  if (avg !== null && avg >= 17) badges.push({ icon: Trophy, text: "نمرات درخشان", theme: THEMES[2] });
  if (homeworkRate !== null && homeworkRate >= 90) badges.push({ icon: Flame, text: "دانش‌آموز پرتلاش", theme: THEMES[4] });

  return (
    <div className="space-y-6">
      {/* ---------- welcome ---------- */}
      <section className="relative overflow-hidden rounded-[26px] bg-[linear-gradient(120deg,#4F46E5_0%,#7C3AED_55%,#DB2777_100%)] px-6 py-8 text-white shadow-[0_20px_45px_-20px_rgba(79,70,229,.55)] md:px-9">
        <span aria-hidden className="pointer-events-none absolute -end-10 -top-14 h-52 w-52 rounded-full bg-amber-300/25 blur-3xl" />
        <span aria-hidden className="pointer-events-none absolute -bottom-16 start-1/3 h-48 w-48 rounded-full bg-teal-300/20 blur-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-6">
          <div>
            <p className="flex items-center gap-1.5 text-sm font-medium text-white/75"><Sparkles className="h-4 w-4 text-amber-300" aria-hidden />{todayFa.format(new Date())}</p>
            <h1 className="mt-1 text-[1.75rem] font-extrabold leading-snug md:text-3xl">{dayPart()}، {student.firstName} جان! 👋</h1>
            <p className="mt-2 max-w-md leading-7 text-white/85">
              {student.class ? <>پایهٔ {gradeName(student.gradeLevel)}، کلاس {student.class.name} — امروز هم یک قدم به هدف‌هایت نزدیک‌تر شو!</> : "به‌زودی برای کلاست ثبت‌نام می‌شوی؛ تا آن‌وقت می‌توانی اطلاعیه‌های مدرسه را اینجا ببینی."}
            </p>
            {badges.length > 0 && (
              <ul className="mt-4 flex flex-wrap gap-2">
                {badges.map((b) => (
                  <li key={b.text} className="flex items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-1.5 text-xs font-bold ring-1 ring-white/25 backdrop-blur-sm"><b.icon className="h-3.5 w-3.5 text-amber-300" aria-hidden />{b.text}</li>
                ))}
              </ul>
            )}
          </div>
          <span aria-hidden className="grid h-24 w-24 shrink-0 place-items-center rounded-[2rem] bg-white/15 text-5xl ring-1 ring-white/25 md:h-28 md:w-28">🧑‍🎓</span>
        </div>
      </section>

      {/* ---------- stat cards ---------- */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard icon={NotebookPen} label="تکالیف باقی‌مانده" value={formatNumber(pendingHomework)} hint={pendingHomework > 0 ? "منتظر پاسخ توست" : "همه انجام شده! 🎉"} theme={THEMES[3]} />
        <KpiCard icon={CalendarDays} label="کلاس‌های امروز" value={formatNumber(todayLessons.length)} hint={todayWeekday ? (todayLessons[0]?.subject ?? "برنامه‌ای ثبت نشده") : "امروز تعطیل است"} theme={THEMES[0]} />
        <KpiCard icon={Star} label="آخرین نمره" value={latestGrade ? formatScore(latestGrade.score) : "—"} hint={latestGrade ? latestGrade.subject : "هنوز نمره‌ای ثبت نشده"} theme={THEMES[2]} />
        <KpiCard icon={GraduationCap} label="وضعیت حضور" value={attRate !== null ? `${formatNumber(attRate)}٪` : "—"} hint={attTotal > 0 ? `${formatNumber(attSummary.present)} روز از ${formatNumber(attTotal)} روز` : "هنوز ثبتی نیست"} theme={THEMES[1]} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* ---------- today's schedule ---------- */}
        <GlowCard className="lg:col-span-2">
          <SectionHeading icon={CalendarDays} title="برنامهٔ امروز" theme={THEMES[0]} action={<Link to="/panel/student/schedule" className="text-xs font-bold text-indigo-600 hover:underline">برنامهٔ هفتگی ←</Link>} />
          {!student.class ? (
            <FunEmpty icon={CalendarDays} theme={THEMES[0]}>هنوز به کلاسی اختصاص داده نشده‌ای؛ پس از آن برنامهٔ درسی‌ات اینجا نمایش داده می‌شود.</FunEmpty>
          ) : !todayWeekday ? (
            <FunEmpty icon={Sparkles} theme={THEMES[4]}>امروز پنجشنبه یا جمعه است؛ کلاسی برگزار نمی‌شود. 🌿</FunEmpty>
          ) : !todayLessons.length ? (
            <FunEmpty icon={CalendarDays} theme={THEMES[0]}>برای امروز درسی در برنامهٔ هفتگی ثبت نشده است.</FunEmpty>
          ) : (
            <ul className="space-y-2.5">
              {todayLessons.map((l) => {
                const t = themeOf(l.subject);
                return (
                  <li key={l.id} className={`flex items-center gap-3 rounded-2xl ${t.soft} px-4 py-3`}>
                    <span aria-hidden className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br ${t.grad} text-white`}><BookMarked className="h-5 w-5" /></span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-extrabold text-slate-800">{l.subject}</p>
                      {l.teacher && <p className="truncate text-xs text-slate-500">{l.teacher}</p>}
                    </div>
                    {l.startTime && <span dir="ltr" className={`shrink-0 rounded-full bg-white px-3 py-1 text-xs font-bold ${t.text}`}>{formatTime(l.startTime)}–{formatTime(l.endTime ?? "")}</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </GlowCard>

        {/* ---------- academic progress ---------- */}
        <GlowCard>
          <SectionHeading icon={Trophy} title="پیشرفت تحصیلی" theme={THEMES[2]} />
          {avg === null && homeworkRate === null ? (
            <FunEmpty icon={Trophy} theme={THEMES[2]}>به‌محض ثبت نمره یا تکلیف، پیشرفتت اینجا نمایش داده می‌شود.</FunEmpty>
          ) : (
            <div className="space-y-5">
              {avg !== null && <ProgressBar percent={(avg / 20) * 100} theme={THEMES[2]} label={`میانگین نمرات (${formatScore(avg)} از ۲۰)`} />}
              {homeworkRate !== null && <ProgressBar percent={homeworkRate} theme={THEMES[3]} label="انجام تکالیف" />}
              <Link to="/panel/student/report-card" className="flex items-center justify-center gap-1.5 rounded-xl bg-violet-50 py-2.5 text-sm font-bold text-violet-700 transition-colors hover:bg-violet-100">
                مشاهدهٔ کارنامه کامل
              </Link>
            </div>
          )}
        </GlowCard>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* ---------- recent homework ---------- */}
        <GlowCard className="lg:col-span-2">
          <SectionHeading icon={ClipboardList} title="تکالیف اخیر" theme={THEMES[3]} action={<Link to="/panel/student/homework" className="text-xs font-bold text-orange-600 hover:underline">همهٔ تکالیف ←</Link>} />
          {!homeworks.length ? (
            <FunEmpty icon={ClipboardList} theme={THEMES[3]}>هنوز تکلیفی برای تو ثبت نشده است.</FunEmpty>
          ) : !upcomingHomework.length ? (
            <FunEmpty icon={BookOpenCheck} theme={THEMES[1]}>آفرین! همهٔ تکالیفت را انجام داده‌ای. 🎉</FunEmpty>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {upcomingHomework.map((h) => {
                const t = themeOf(h.subjectId);
                return (
                  <li key={h.id}>
                    <Link to={`/panel/student/homework/${h.id}`} className={`block h-full rounded-2xl ${t.soft} p-4 transition-shadow hover:shadow-md`}>
                      <div className="flex items-start justify-between gap-2">
                        <Pill theme={t}>{h.subject}</Pill>
                        <Pill theme={THEMES[SUBMISSION_PILL_THEME[h.status] ?? 0]}>{SUBMISSION_LABEL[h.status]}</Pill>
                      </div>
                      <p className="mt-2.5 line-clamp-2 font-extrabold text-slate-800">{h.title}</p>
                      <p className="mt-1.5 text-xs text-slate-500">مهلت: {formatDate(h.deadline)}</p>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </GlowCard>

        {/* ---------- announcements ---------- */}
        <GlowCard>
          <SectionHeading icon={Megaphone} title="اطلاعیه‌ها" theme={THEMES[4]} action={<Link to="/panel/student/announcements" className="text-xs font-bold text-pink-600 hover:underline">همه ←</Link>} />
          {news.isLoading ? <Skeleton className="h-40" /> : news.isError ? <ErrorState onRetry={() => void news.refetch()} /> : !news.data?.length ? (
            <FunEmpty icon={BellRing} theme={THEMES[4]}>فعلاً اطلاعیه‌ای منتشر نشده است.</FunEmpty>
          ) : (
            <ul className="space-y-2.5">
              {news.data.map((n) => (
                <li key={n.id}>
                  <Link to={`/news/${n.slug}`} className="block rounded-2xl bg-pink-50 p-3.5 transition-colors hover:bg-pink-100">
                    <p className="line-clamp-2 text-sm font-bold text-slate-800">{n.title}</p>
                    <p className="mt-1 text-xs text-slate-500">{formatDate(n.publishedAt)}</p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </GlowCard>
      </div>

      {/* ---------- quick access ---------- */}
      <GlowCard>
        <SectionHeading icon={Sparkles} title="دسترسی سریع" theme={THEMES[0]} />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {([
            ["کارنامه", "/panel/student/report-card", Award, THEMES[2]],
            ["برنامه هفتگی", "/panel/student/schedule", CalendarDays, THEMES[0]],
            ["تکالیف", "/panel/student/homework", NotebookPen, THEMES[3]],
            ["نمرات", "/panel/student/grades", Star, THEMES[1]],
            ["اطلاعیه‌ها", "/panel/student/announcements", Megaphone, THEMES[4]],
          ] as [string, string, typeof Award, typeof THEMES[number]][]).map(([label, to, Icon, t]: [string, string, typeof Award, typeof THEMES[number]]): ReactNode => (
            <Link key={to} to={to} className={`flex flex-col items-center gap-2 rounded-2xl ${t.soft} px-3 py-4 text-center transition-transform hover:-translate-y-0.5`}>
              <span aria-hidden className={`grid h-11 w-11 place-items-center rounded-2xl bg-gradient-to-br ${t.grad} text-white`}><Icon className="h-5 w-5" /></span>
              <span className={`text-xs font-bold ${t.text}`}>{label}</span>
            </Link>
          ))}
        </div>
      </GlowCard>
    </div>
  );
}
