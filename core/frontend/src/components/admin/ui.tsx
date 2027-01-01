import { CSSProperties, ReactNode, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { formatNumber } from "../../lib/format";

/** Reusable building blocks of the admin design system (used by the shell and the dashboard; later pages can use them too). */

/** A white working surface with the admin border + soft shadow. `lift` adds the hover rise (for clickable ones). */
export function Surface({ children, className = "", lift = false }: { children: ReactNode; className?: string; lift?: boolean }) {
  return <div className={`adm-surface ${lift ? "adm-lift" : ""} ${className}`}>{children}</div>;
}

/** Title row of a block: small orange overline, title, optional note and action. */
export function BlockHead({ overline, title, note, action }: { overline?: string; title: string; note?: string; action?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
      <div>
        {overline && <p className="adm-overline">{overline}</p>}
        <h2 className="text-lg font-extrabold leading-snug text-navy">{title}</h2>
        {note && <p className="mt-0.5 text-xs text-mist">{note}</p>}
      </div>
      {action}
    </div>
  );
}

export type Tone = "ember" | "lagoon" | "navy" | "mist";
const TONE: Record<Tone, { bar: string; chip: string; text: string }> = {
  ember: { bar: "bg-ember", chip: "bg-ember/10 text-ember-dark", text: "text-ember-dark" },
  lagoon: { bar: "bg-lagoon", chip: "bg-lagoon-tint text-lagoon-dark", text: "text-lagoon-dark" },
  navy: { bar: "bg-navy", chip: "bg-navy/5 text-navy", text: "text-navy" },
  mist: { bar: "bg-mist", chip: "bg-mist/10 text-mist", text: "text-mist" },
};

/** A pill such as «در انتظار». */
export function Pill({ children, tone = "navy" }: { children: ReactNode; tone?: Tone }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold ${TONE[tone].chip}`}>{children}</span>;
}

/** Number tile. `to` makes it a link. Three looks: "bar" (coloured edge), "solid" (navy, big) and "plain". */
export function StatTile({ label, value, hint, icon, tone = "navy", variant = "bar", to, aside }: {
  label: string; value: ReactNode; hint?: string; icon?: ReactNode; tone?: Tone; variant?: "bar" | "solid" | "plain"; to?: string; aside?: ReactNode;
}) {
  const t = TONE[tone];
  const body =
    variant === "solid" ? (
      <div className="relative h-full overflow-hidden rounded-[1.25rem] bg-navy p-5 text-ivory shadow-[0_22px_40px_-26px_rgba(15,30,61,.8)]">
        <svg aria-hidden viewBox="0 0 120 120" className="pointer-events-none absolute -bottom-6 -start-6 h-32 w-32 text-ivory/10"><path d="M10 120V60a50 50 0 0 1 100 0v60" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M30 120V62a30 30 0 0 1 60 0v58" fill="none" stroke="currentColor" strokeWidth="2" /></svg>
        <p className="relative text-sm text-ivory/70">{label}</p>
        <div className="relative mt-2 flex items-end justify-between gap-3">
          <p className="adm-num text-4xl font-extrabold">{value}</p>
          {aside}
        </div>
        {hint && <p className="relative mt-2 text-xs text-ember">{hint}</p>}
      </div>
    ) : (
      <Surface lift={!!to} className={`relative h-full overflow-hidden p-5 ${variant === "bar" ? "ps-6" : ""}`}>
        {variant === "bar" && <span className={`absolute inset-y-4 start-0 w-1.5 rounded-e-full ${t.bar}`} aria-hidden />}
        <div className="flex items-start justify-between gap-3">
          <p className="text-sm text-mist">{label}</p>
          {icon && <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${t.chip}`} aria-hidden>{icon}</span>}
        </div>
        <p className={`adm-num mt-2 text-3xl font-extrabold ${variant === "bar" ? "text-navy" : t.text}`}>{value}</p>
        {hint && <p className="mt-1 text-xs text-mist">{hint}</p>}
      </Surface>
    );
  return to ? <Link to={to} className="block h-full rounded-[1.25rem] focus-visible:outline-offset-4">{body}</Link> : body;
}

/** Loading placeholder shaped like a block. */
export function BlockSkeleton({ className = "h-56" }: { className?: string }) {
  return <div className={`animate-pulse rounded-[1.25rem] bg-navy/[0.06] ${className}`} aria-hidden />;
}

/** «No data» / «could not load» inside a block. */
export function BlockMessage({ tone = "empty", children, onRetry }: { tone?: "empty" | "error"; children: ReactNode; onRetry?: () => void }) {
  return (
    <div role={tone === "error" ? "alert" : undefined} className={`grid min-h-40 place-items-center rounded-2xl border border-dashed px-4 py-8 text-center text-sm ${tone === "error" ? "border-ember/40 bg-ember/5 text-ink" : "border-navy/15 text-mist"}`}>
      <div>
        <p>{children}</p>
        {onRetry && <button onClick={onRetry} className="mt-3 rounded-lg bg-navy px-4 py-1.5 text-xs font-bold text-white hover:bg-navy-800">تلاش دوباره</button>}
      </div>
    </div>
  );
}

/** Horizontal meter (value out of max). */
export function Meter({ value, max, tone = "lagoon" }: { value: number; max: number; tone?: Tone }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return <div className="h-2 overflow-hidden rounded-full bg-navy/[0.07]" role="meter" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max}><div className={`h-full rounded-full ${TONE[tone].bar} transition-[width] duration-700`} style={{ width: `${pct}%` }} /></div>;
}

const prefersReducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Counts a real number up from 0 when it first appears (no fake intermediate data: the final value is always the real one passed in). */
export function CountUp({ value, duration = 900 }: { value: number; duration?: number }) {
  const [shown, setShown] = useState(prefersReducedMotion() ? value : 0);
  useEffect(() => {
    if (prefersReducedMotion()) { setShown(value); return; }
    let raf = 0; const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setShown(Math.round(value * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return <span className="adm-num">{formatNumber(shown)}</span>;
}

/** Fades/rises a section in once it scrolls into view (IntersectionObserver; respects prefers-reduced-motion). */
export function Reveal({ children, className = "", delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(prefersReducedMotion());
  useEffect(() => {
    if (prefersReducedMotion() || !ref.current) return;
    const io = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setVisible(true); io.disconnect(); } }, { threshold: 0.15 });
    io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={`${className} ${visible ? "adm-rise" : "opacity-0"}`} style={visible ? ({ "--d": `${delay}ms` } as CSSProperties) : undefined}>
      {children}
    </div>
  );
}
