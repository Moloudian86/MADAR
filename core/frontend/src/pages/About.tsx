import { Link } from "react-router-dom";
import Parallax from "../components/motion/Parallax";
import Reveal from "../components/motion/Reveal";
import PageHeader from "../components/ui/PageHeader";
import { ErrorState, Skeleton } from "../components/ui/States";
import { useSchoolInfo } from "../hooks/useApi";
import { formatNumber } from "../lib/format";

const paragraphs = (text: string) => text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);

/** One step of the timeline: a gold dot on the line and a card that slides in from alternating sides. */
function Step({ n, title, text, index }: { n: number; title: string; text: string; index: number }) {
  const fromStart = index % 2 === 0;
  return (
    <li className="relative md:grid md:grid-cols-2 md:gap-14">
      <span className="absolute start-4 top-6 z-10 flex h-8 w-8 -translate-x-1/2 items-center justify-center rounded-full bg-accent text-sm font-extrabold text-ink ring-4 ring-paper rtl:translate-x-1/2 md:start-1/2" aria-hidden="true">{formatNumber(n)}</span>
      <Reveal kind="side" from={fromStart ? 40 : -40} className={`ms-12 md:ms-0 ${fromStart ? "md:col-start-1" : "md:col-start-2"}`}>
        <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-primary/10 transition duration-300 hover:-translate-y-1 hover:shadow-xl">
          <p className="text-xs font-bold text-accent-dark">{title}</p>
          <p className="mt-2 leading-9 text-ink/80">{text}</p>
        </div>
      </Reveal>
    </li>
  );
}

export default function About() {
  const { data: info, isError, refetch } = useSchoolInfo();
  // The steps are the real paragraphs of the school's own text (nothing is invented here).
  const steps = info ? [...paragraphs(info.about).map((t) => ({ title: "معرفی", text: t })), ...paragraphs(info.philosophy).map((t) => ({ title: "فلسفهٔ تربیتی", text: t }))] : [];
  return (
    <>
      <PageHeader title="درباره مدرسه" subtitle={info?.slogan} />
      <div className="mx-auto max-w-6xl px-4 py-14">
        {isError ? <ErrorState onRetry={() => refetch()} /> : !info ? <Skeleton className="h-72" /> : (
          <>
            <div className="grid items-center gap-10 md:grid-cols-5">
              <Reveal kind="side" from={-40} className="md:col-span-3">
                <h2 className="text-2xl font-extrabold text-primary md:text-3xl">مسیر ما</h2>
                <span className="mt-2 block h-1 w-14 rounded-full bg-accent" aria-hidden="true" />
                <p className="mt-5 leading-9 text-ink/75">از معرفی مدرسه تا فلسفهٔ تربیتی ما؛ همراه با اسکرول، گام‌به‌گام بخوانید.</p>
                <Link to="/enrollment" className="glow-btn mt-6 inline-block rounded-xl bg-accent px-7 py-3 font-bold text-ink hover:bg-accent/90">ثبت‌نام دانش‌آموز</Link>
              </Reveal>
              <div className="md:col-span-2">
                {info.aboutImageUrl && (
                  <Parallax speed={0.08}>
                    <div className="relative">
                      <span className="absolute -bottom-3 -end-3 h-full w-full rounded-3xl border-2 border-accent/60" aria-hidden="true" />
                      <img src={info.aboutImageUrl} alt={`نمایی از ${info.name}`} className="relative w-full rounded-3xl object-cover shadow-xl" />
                    </div>
                  </Parallax>
                )}
              </div>
            </div>

            <ol className="relative mt-16 space-y-8" aria-label="مسیر ما">
              <span className="timeline-line absolute bottom-0 start-4 top-0 w-0.5 -translate-x-1/2 rtl:translate-x-1/2 md:start-1/2" aria-hidden="true" />
              {steps.map((s, i) => <Step key={i} n={i + 1} index={i} title={s.title} text={s.text} />)}
            </ol>

            <Reveal className="mt-16">
              <dl className="grid gap-4 rounded-2xl bg-white p-6 text-sm ring-1 ring-primary/10 md:grid-cols-2">
                <div><dt className="font-bold text-primary">نشانی</dt><dd className="mt-1 text-ink/75">{info.address}</dd></div>
                <div><dt className="font-bold text-primary">ساعت کاری</dt><dd className="mt-1 text-ink/75">{info.workingHours}</dd></div>
                {info.principalName && <div><dt className="font-bold text-primary">مدیر مدرسه</dt><dd className="mt-1 text-ink/75">{info.principalName}</dd></div>}
                {info.phone && <div><dt className="font-bold text-primary">تلفن</dt><dd className="mt-1 text-ink/75" dir="ltr">{info.phone}</dd></div>}
              </dl>
            </Reveal>
          </>
        )}
      </div>
    </>
  );
}
