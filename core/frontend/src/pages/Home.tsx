import { Compass, GraduationCap, HeartHandshake, Lightbulb, BookOpen } from "lucide-react";
import { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import CountUp from "../components/motion/CountUp";
import FloatingShapes from "../components/motion/FloatingShapes";
import Parallax from "../components/motion/Parallax";
import Reveal from "../components/motion/Reveal";
import ScrollStory, { StoryStage } from "../components/motion/ScrollStory";
import Tilt from "../components/motion/Tilt";
import { EventCard, NewsCard } from "../components/shared/Cards";
import { FacilityCard } from "../components/shared/PeopleAndPlaces";
import { EmptyState, ErrorState, Skeleton } from "../components/ui/States";
import { useBrand } from "../hooks/useBrand";
import { useFacilities, useHomepage, useLatestNews, useSchoolInfo, useUpcomingEvents } from "../hooks/useApi";

function Section({ title, to, linkText, children }: { title: string; to: string; linkText: string; children: ReactNode }) {
  return (
    <section className="mx-auto mt-24 max-w-6xl px-4">
      <Reveal className="flex items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-primary md:text-3xl">{title}</h2>
          <span className="mt-2 block h-1 w-14 rounded-full bg-accent" aria-hidden="true" />
        </div>
        <Link to={to} className="text-sm font-bold text-primary underline-offset-4 hover:underline">{linkText}</Link>
      </Reveal>
      <div className="mt-8">{children}</div>
    </section>
  );
}

const CardsSkeleton = () => (
  <div className="grid gap-6 md:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-72" />)}</div>
);

function Hero() {
  const { data: info, isError, refetch } = useSchoolInfo();
  const { data: home } = useHomepage();
  // the picture the admin chose (null = the default look); if the homepage API is down, the school-info picture is the same field
  const heroUrl = home ? home.heroImageUrl : info?.heroImageUrl ?? null;

  if (isError) return <div className="mx-auto max-w-6xl px-4 py-12"><ErrorState onRetry={() => refetch()} /></div>;

  return (
    <section className="hero-bg relative overflow-hidden pb-28 pt-12 text-white md:pb-36 md:pt-20">
      <FloatingShapes dense />
      <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 md:grid-cols-2">
        <div>
          {info ? (
            <>
              <p className="hero-in mb-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-1.5 text-sm text-accent ring-1 ring-white/20" style={{ "--d": "0ms" } as CSSProperties}>
                <span className="h-2 w-2 rounded-full bg-accent" aria-hidden="true" />{info.name}
              </p>
              <h1 className="hero-in text-4xl font-extrabold leading-snug md:text-6xl md:leading-snug" style={{ "--d": "120ms" } as CSSProperties}>{info.slogan}</h1>
              <p className="hero-in mt-6 max-w-prose text-lg leading-9 text-white/80" style={{ "--d": "260ms" } as CSSProperties}>{info.shortIntro}</p>
            </>
          ) : (
            <div className="space-y-4"><Skeleton className="h-28 bg-white/10" /><Skeleton className="h-24 bg-white/10" /></div>
          )}
          <div className="hero-in mt-9 flex flex-wrap gap-3" style={{ "--d": "400ms" } as CSSProperties}>
            <Link to="/enrollment" className="glow-btn rounded-xl bg-accent px-8 py-3.5 font-bold text-ink hover:bg-accent/90">ثبت‌نام دانش‌آموز</Link>
            <Link to="/facilities" className="rounded-xl border-2 border-white/60 px-8 py-3.5 font-bold text-white transition hover:border-accent hover:bg-white/10">امکانات مدرسه</Link>
          </div>
        </div>

        {/* The memorable shape: a school doorway (arch) holding the main photo, with a gold frame behind it. */}
        <div className="hero-in mx-auto w-full max-w-md" style={{ "--d": "300ms" } as CSSProperties}>
          <Parallax speed={0.1}>
            <Tilt max={6} className="rounded-t-[999px] rounded-b-3xl">
              <div className="absolute -inset-3 -z-10 translate-x-3 translate-y-3 rounded-t-[999px] rounded-b-3xl border-2 border-accent/70" aria-hidden="true" />
              {info && heroUrl ? (
                <img src={heroUrl} alt={`نمایی از ${info.name}`} className="aspect-[4/5] w-full rounded-t-[999px] rounded-b-3xl object-cover shadow-2xl shadow-black/40" />
              ) : (
                <div className="aspect-[4/5] w-full rounded-t-[999px] rounded-b-3xl bg-white/10" aria-hidden="true" />
              )}
            </Tilt>
          </Parallax>
        </div>
      </div>
      {/* a soft curve joins the dark hero with the page */}
      <svg aria-hidden="true" viewBox="0 0 1440 80" preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 h-12 w-full text-paper md:h-20"><path fill="currentColor" d="M0 80V40C240 0 480 0 720 24s480 40 720 0v56Z" /></svg>
    </section>
  );
}

function Stats() {
  const { data: home } = useHomepage();
  const data = home?.stats; // only the numbers the school itself entered; while loading or if the API is down the section is simply not shown (never invented numbers)
  if (!data?.length) return null;
  return (
    <section className="relative z-10 mx-auto -mt-16 max-w-6xl px-4 md:-mt-20" aria-label="آمار مدرسه">
      <dl className="glass grid grid-cols-2 gap-px overflow-hidden rounded-3xl shadow-xl shadow-primary/10 ring-1 ring-primary/10 md:grid-cols-5">
        {data.map((s, i) => (
          <Reveal key={s.id} delay={i * 90} kind="scale" className="bg-white/60 px-4 py-8 text-center transition hover:bg-white">
            <dd className="text-3xl font-extrabold text-primary md:text-4xl"><CountUp value={s.value} prefix={s.prefix ?? ""} suffix={s.suffix ?? ""} /></dd>
            <dt className="mt-1 text-sm text-ink/70">{s.label}</dt>
          </Reveal>
        ))}
      </dl>
    </section>
  );
}

/** The facilities as turning cards (the data comes from the same API as the Facilities page). */
function FacilitiesTeaser() {
  const { data, isLoading } = useFacilities();
  if (!isLoading && !data?.length) return null;
  return (
    <Section title="امکانات مدرسه" to="/facilities" linkText="همهٔ امکانات">
      {isLoading ? <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-80" />)}</div> : (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">{data!.slice(0, 4).map((f, i) => <FacilityCard key={f.id} item={f} index={i} />)}</div>
      )}
    </Section>
  );
}

const firstParagraph = (t: string) => t.split(/\n{2,}/).map((p) => p.trim()).find(Boolean) ?? "";

/** A calm, cream-coloured introduction of the school with the second photo and the philosophy as a quote. */
function Intro() {
  const { data: info } = useSchoolInfo();
  if (!info) return null;
  const quote = firstParagraph(info.philosophy);
  return (
    <section className="cream mt-24 overflow-hidden py-20" aria-labelledby="intro-title">
      <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 md:grid-cols-2">
        <Reveal kind="side" from={-40}>
          <Parallax speed={0.08}>
            <div className="relative">
              <span className="absolute -bottom-4 -end-4 h-full w-full rounded-3xl border-2 border-accent/60" aria-hidden="true" />
              {info.aboutImageUrl ? <img src={info.aboutImageUrl} alt={`نمایی از ${info.name}`} loading="lazy" className="relative aspect-[5/4] w-full rounded-3xl object-cover shadow-xl" /> : <div className="relative aspect-[5/4] w-full rounded-3xl bg-primary/10" aria-hidden="true" />}
            </div>
          </Parallax>
        </Reveal>
        <Reveal kind="side" from={40}>
          <p className="text-sm font-bold text-accent-dark">با ما آشنا شوید</p>
          <h2 id="intro-title" className="mt-2 text-2xl font-extrabold text-primary md:text-3xl">{info.name}</h2>
          <p className="mt-5 line-clamp-6 leading-9 text-ink/80">{firstParagraph(info.about)}</p>
          {quote && (
            <blockquote className="relative mt-6 border-s-4 border-accent ps-5 leading-8 text-ink/75">
              <span className="absolute -top-3 end-0 text-6xl text-accent/40" aria-hidden="true">“</span>
              <p className="line-clamp-4">{quote}</p>
            </blockquote>
          )}
          <Link to="/about" className="glow-btn mt-7 inline-block rounded-xl bg-primary px-7 py-3 font-bold text-white hover:bg-primary/90">بیشتر دربارهٔ مدرسه</Link>
        </Reveal>
      </div>
    </section>
  );
}

function LatestNews() {
  const { data, isLoading, isError, refetch } = useLatestNews(3);
  return (
    <Section title="آخرین اخبار" to="/news" linkText="همهٔ اخبار">
      {isLoading ? <CardsSkeleton /> : isError ? <ErrorState onRetry={() => refetch()} /> : !data?.length ? (
        <EmptyState>هنوز خبری منتشر نشده است.</EmptyState>
      ) : (
        <div className="grid gap-6 md:grid-cols-3">{data.map((n, i) => <NewsCard key={n.id} item={n} index={i} />)}</div>
      )}
    </Section>
  );
}

function UpcomingEvents() {
  const { data, isLoading, isError, refetch } = useUpcomingEvents(3);
  return (
    <Section title="رویدادهای پیش‌رو" to="/events" linkText="همهٔ رویدادها">
      {isLoading ? <CardsSkeleton /> : isError ? <ErrorState onRetry={() => refetch()} /> : !data?.length ? (
        <EmptyState>فعلاً رویداد پیش‌رویی ثبت نشده است.</EmptyState>
      ) : (
        <div className="grid gap-6 md:grid-cols-3">{data.map((e, i) => <EventCard key={e.id} item={e} index={i} />)}</div>
      )}
    </Section>
  );
}

/** The story of a child at the school, told while scrolling (general educational ideas, not school statistics). */
const STORY: StoryStage[] = [
  { title: "یادگیری، آغاز یک مسیر است.", text: "هر روز با کنجکاوی کودک شروع می‌شود؛ ما کنارش می‌ایستیم تا نخستین قدم‌ها مطمئن باشد.", Icon: BookOpen, bg: "linear-gradient(160deg,rgb(var(--color-primary-deep)),rgb(var(--color-primary)))", fg: "#ffffff", accent: "rgb(var(--color-accent))", onAccent: "rgb(var(--color-primary-deep))" },
  { title: "استعدادها کشف می‌شوند.", text: "با مشاهده، گفتگو و فرصت‌های متنوع، علاقه و توانایی هر دانش‌آموز دیده می‌شود.", Icon: Compass, bg: "linear-gradient(160deg,rgb(var(--color-primary-strong)),rgb(var(--color-primary-soft)))", fg: "#ffffff", accent: "rgb(var(--color-accent-light))", onAccent: "rgb(var(--color-primary-deep))" },
  { title: "خلاقیت رشد می‌کند.", text: "پرسیدن، ساختن و امتحان‌کردن را تمرین می‌کنیم تا ایده‌ها به کار واقعی تبدیل شوند.", Icon: Lightbulb, bg: "linear-gradient(160deg,#fffaf0,#fdf3dc)", fg: "rgb(var(--color-primary))", accent: "rgb(var(--color-accent))", onAccent: "rgb(var(--color-primary))" },
  { title: "شخصیت شکل می‌گیرد.", text: "صداقت، مسئولیت و احترام در رفتار روزمره ساخته می‌شود؛ کلاس جای تمرین انسان‌بودن هم هست.", Icon: HeartHandshake, bg: "linear-gradient(160deg,rgb(var(--color-accent-deep)),rgb(var(--color-accent-dark)))", fg: "#ffffff", accent: "rgb(var(--color-accent-pale))", onAccent: "rgb(var(--color-accent-deep))" },
  { title: "آینده ساخته می‌شود.", text: "پایه‌ای که امروز می‌گذاریم، فردای دانش‌آموز را می‌سازد؛ فردایی با اعتمادبه‌نفس و مهارت.", Icon: GraduationCap, bg: "linear-gradient(160deg,rgb(var(--color-primary-night)),rgb(var(--color-primary-deep)))", fg: "#ffffff", accent: "rgb(var(--color-accent))", onAccent: "rgb(var(--color-primary-night))" },
];

/** Scroll-story stages from the owner's text (one "title | text" per line); falls back to the generic stages. */
function storyStages(storyText: string | null | undefined): StoryStage[] {
  const lines = (storyText ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return STORY;
  return lines.slice(0, 8).map((line, i) => {
    const [title, ...rest] = line.split("|").map((x) => x.trim());
    const base = STORY[i % STORY.length];
    return { ...base, title: title || base.title, text: rest.join(" | ") || base.text };
  });
}

export default function Home() {
  const { brand } = useBrand();
  const { data: info } = useSchoolInfo();
  return (
    <>
      <Hero />
      <Stats />
      <FacilitiesTeaser />
      <Intro />
      <div className="mt-24"><ScrollStory stages={storyStages(info?.storyText)} heading={brand.school.shortName ? `مسیر رشد در ${brand.school.shortName}` : ""} /></div>
      <LatestNews />
      <UpcomingEvents />
      <section className="mx-auto mt-24 max-w-6xl px-4">
        <Reveal kind="scale">
          <div className="hero-bg relative overflow-hidden rounded-3xl p-8 text-white md:p-14">
            <FloatingShapes />
            <div className="relative flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
              <div>
                <h2 className="text-2xl font-extrabold md:text-3xl">برای سال تحصیلی جدید ثبت‌نام کنید</h2>
                <p className="mt-2 text-white/80">فرم ثبت‌نام را پر کنید تا مدرسه با شما تماس بگیرد.</p>
              </div>
              <Link to="/enrollment" className="glow-btn shrink-0 rounded-xl bg-accent px-9 py-3.5 font-bold text-ink hover:bg-accent/90">شروع ثبت‌نام</Link>
            </div>
          </div>
        </Reveal>
      </section>
    </>
  );
}
