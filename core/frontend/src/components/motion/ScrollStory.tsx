import { useBrand } from "../../hooks/useBrand";
import { CSSProperties, ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { LucideIcon } from "lucide-react";
import { formatNumber } from "../../lib/format";
import { prefersReducedMotion } from "./useInView";

export interface StoryStage {
  title: string;
  text: string;
  Icon: LucideIcon;
  /** CSS background of the whole scene in this stage */
  bg: string;
  /** text colour in this stage */
  fg: string;
  /** colour of the 3D tiles, the number and the dots */
  accent: string;
  /** icon colour on top of the accent circle */
  onAccent: string;
}

/** Pinned scroll story needs a big screen and a person who did not ask for less motion. Everyone else gets stacked cards. */
function usePinned() {
  const query = "(min-width: 768px)";
  const [pinned, setPinned] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches && !prefersReducedMotion());
  useEffect(() => {
    const mq = window.matchMedia(query);
    const rm = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setPinned(mq.matches && !rm.matches);
    mq.addEventListener("change", update);
    rm.addEventListener("change", update);
    return () => { mq.removeEventListener("change", update); rm.removeEventListener("change", update); };
  }, []);
  return pinned;
}

const STEP_VH = 85; // how much scrolling one stage takes

/**
 * A story told by scrolling.
 * Desktop: the scene stays pinned while you scroll; the text changes place, colour and blur, the background changes, and a stack of 3D tiles rises and turns.
 * Phone / reduced motion: plain stacked cards that slide over each other with normal scrolling (no scripts).
 */
export default function ScrollStory({ stages, heading }: { stages: StoryStage[]; heading: ReactNode }) {
  const pinned = usePinned();
  return pinned ? <Pinned stages={stages} heading={heading} /> : <Stacked stages={stages} heading={heading} />;
}

function Pinned({ stages, heading }: { stages: StoryStage[]; heading: ReactNode }) {
  const { brand } = useBrand();
  const root = useRef<HTMLElement>(null);
  const [active, setActive] = useState(0);
  const n = stages.length;

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let raf = 0;
    const measure = () => {
      raf = 0;
      const r = el.getBoundingClientRect();
      const span = r.height - window.innerHeight;
      const p = span > 0 ? Math.min(1, Math.max(0, -r.top / span)) : 0;
      el.style.setProperty("--p", p.toFixed(4));
      setActive(Math.min(n - 1, Math.floor(p * n)));
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(measure); };
    measure();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => { window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); if (raf) cancelAnimationFrame(raf); };
  }, [n]);

  const goTo = useCallback((i: number) => {
    const el = root.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY;
    const span = el.offsetHeight - window.innerHeight;
    window.scrollTo({ top: top + (span * (i + 0.5)) / n, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [n]);

  const cur = stages[active];
  return (
    <section ref={root} aria-label={`مسیر رشد در ${brand.school.shortName}`} style={{ height: `calc(100vh + ${(n - 1) * STEP_VH}vh)`, "--accent": cur.accent } as CSSProperties} className="relative">
      <div className="sticky top-0 h-screen overflow-hidden" style={{ color: cur.fg, transition: "color .7s" }}>
        {stages.map((s, i) => (
          <div key={i} aria-hidden className="absolute inset-0 transition-opacity duration-[900ms]" style={{ background: s.bg, opacity: i === active ? 1 : 0 }} />
        ))}

        <div className="relative mx-auto grid h-full max-w-6xl items-center gap-8 px-6 pt-20 md:grid-cols-2">
          <div className="relative h-[24rem]">
            <p className="absolute -top-16 start-0 text-sm font-bold tracking-wide opacity-80">{heading}</p>
            {stages.map((s, i) => (
              <div key={i} className="story-text" data-s={i === active ? "now" : i < active ? "past" : "next"} aria-hidden={i !== active}>
                <span className="block text-8xl font-black leading-none" style={{ color: "transparent", WebkitTextStroke: `2px ${s.accent}` }}>{formatNumber(i + 1)}</span>
                <h2 className="mt-4 text-4xl font-extrabold leading-[1.4] lg:text-5xl">{s.title}</h2>
                <p className="mt-5 max-w-md text-lg leading-9 opacity-85">{s.text}</p>
              </div>
            ))}
          </div>

          <div className="story-scene relative flex h-[26rem] items-center justify-center" aria-hidden>
            <div className="story-stack">
              {stages.map((s, i) => (
                <div key={i} className={`story-plate ${i <= active ? "on" : ""} ${i === active ? "now" : ""}`} style={{ "--i": i, "--accent": cur.accent } as CSSProperties} />
              ))}
            </div>
            <div key={active} className="story-badge absolute grid h-24 w-24 place-items-center rounded-full shadow-2xl ring-4" style={{ background: cur.accent, color: cur.onAccent, "--tw-ring-color": "rgba(255,255,255,.35)" } as CSSProperties}>
              <cur.Icon className="h-11 w-11" strokeWidth={1.8} />
            </div>
          </div>
        </div>

        <ol className="absolute start-6 top-1/2 flex -translate-y-1/2 flex-col gap-3" aria-label="مراحل">
          {stages.map((s, i) => (
            <li key={i}>
              <button onClick={() => goTo(i)} aria-label={`مرحلهٔ ${formatNumber(i + 1)}: ${s.title}`} aria-current={i === active} className="block rounded-full transition-all duration-500" style={{ width: 10, height: i === active ? 34 : 10, background: cur.accent, opacity: i === active ? 1 : 0.4 }} />
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Stacked({ stages, heading }: { stages: StoryStage[]; heading: ReactNode }) {
  const { brand } = useBrand();
  return (
    <section aria-label={`مسیر رشد در ${brand.school.shortName}`} className="mx-auto max-w-3xl px-4 py-14">
      <p className="mb-6 text-center text-sm font-bold text-accent-dark">{heading}</p>
      <ol className="space-y-5 pb-4">
        {stages.map((s, i) => (
          <li key={i} className="story-card sticky motion-reduce:static" style={{ top: `${5 + i * 0.7}rem` }}>
            <article className="flex min-h-[19rem] flex-col justify-between rounded-3xl p-7 shadow-xl ring-1 ring-black/5" style={{ background: s.bg, color: s.fg }}>
              <div className="flex items-start justify-between">
                <span className="text-6xl font-black leading-none" style={{ color: "transparent", WebkitTextStroke: `2px ${s.accent}` }}>{formatNumber(i + 1)}</span>
                <span className="grid h-14 w-14 place-items-center rounded-full" style={{ background: s.accent, color: s.onAccent }}><s.Icon className="h-7 w-7" /></span>
              </div>
              <div>
                <h2 className="mt-6 text-2xl font-extrabold leading-[1.5]">{s.title}</h2>
                <p className="mt-3 leading-8 opacity-85">{s.text}</p>
              </div>
            </article>
          </li>
        ))}
      </ol>
    </section>
  );
}
