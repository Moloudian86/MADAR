import { CSSProperties, FormEvent, ReactNode, useState } from "react";
import { Search } from "lucide-react";
import { usePageTitle } from "../../hooks/usePageTitle";
import { formatNumber } from "../../lib/format";
import { PageMeta } from "../../types";
import BaseModal from "../ui/Modal";

/* Building blocks of the admin area. Colors come from the ".adm" theme (styles/admin.css). */

/** Dialog with the admin look (the shared Modal itself has no "variant" prop; the admin look comes from the
 *  ".admin-ui" scope already applied to <html> by AdminShell, which re-styles the shared dialog automatically). */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return <BaseModal title={title} onClose={onClose}>{children}</BaseModal>;
}

/** Title band at the top of every admin page. */
export function PageHero({ title, subtitle, eyebrow, action, children }: { title: string; subtitle?: string; eyebrow?: string; action?: ReactNode; children?: ReactNode }) {
  usePageTitle(title);
  return (
    <header className="adm-hero adm-rise mb-6 px-5 py-6 sm:px-8 sm:py-8">
      <div className="adm-hero-grid" aria-hidden="true" />
      <div className="relative flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          {eyebrow && <p className="mb-2 inline-flex items-center gap-2 text-xs font-bold text-[#F7B27A]"><span className="h-1.5 w-6 rounded-full bg-ember" aria-hidden="true" />{eyebrow}</p>}
          <h1 className="text-2xl font-black leading-tight sm:text-3xl">{title}</h1>
          {subtitle && <p className="mt-2 max-w-2xl text-sm leading-7 text-white/75">{subtitle}</p>}
        </div>
        {action && <div className="relative flex flex-wrap items-center gap-2">{action}</div>}
      </div>
      {children && <div className="relative mt-5">{children}</div>}
    </header>
  );
}

export function Panel({ children, className = "", style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return <section className={`adm-panel ${className}`} style={style}>{children}</section>;
}

/** Small section heading inside a page. */
export function SectionTitle({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-black text-navy-800"><span className="h-5 w-1.5 rounded-full bg-ember" aria-hidden="true" />{title}</h2>
        {hint && <p className="mt-0.5 text-xs text-ink/60">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

type Tone = "ok" | "warn" | "danger" | "info" | "neutral" | "navy";
const PILL: Record<Tone, string> = {
  ok: "bg-teal-soft text-teal-deep",
  warn: "bg-ember-soft text-ember-deep",
  danger: "bg-red-100 text-red-700",
  info: "bg-navy-800/10 text-navy-800",
  neutral: "bg-ink/10 text-ink/70",
  navy: "bg-navy-800 text-white",
};
/** Rounded status label. */
export function Pill({ tone = "neutral", children, dot = false }: { tone?: Tone; children: ReactNode; dot?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${PILL[tone]}`}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />}
      {children}
    </span>
  );
}

/** Button class names (the pages keep their own <button> elements, handlers and permissions). */
export const btn = {
  primary: "inline-flex items-center justify-center gap-2 rounded-xl bg-ember px-5 py-2.5 text-sm font-black text-white shadow-[0_10px_24px_-14px_rgba(238,122,43,.95)] transition hover:bg-ember-deep hover:-translate-y-0.5 disabled:opacity-60 disabled:hover:translate-y-0",
  navy: "inline-flex items-center justify-center gap-2 rounded-xl bg-navy-800 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-navy-700 disabled:opacity-60",
  ghost: "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-navy-800 ring-1 ring-navy-800/20 transition hover:bg-navy-800/5 hover:ring-navy-800/40 disabled:opacity-50",
  danger: "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-red-700 ring-1 ring-red-300 transition hover:bg-red-50 disabled:opacity-50",
  onDark: "inline-flex items-center justify-center gap-2 rounded-xl bg-white/10 px-4 py-2.5 text-sm font-bold text-white ring-1 ring-white/25 transition hover:bg-white/20",
};

const AVATAR_TONES = ["bg-navy-800 text-white", "bg-ember text-white", "bg-teal text-white", "bg-navy-700 text-ember-soft", "bg-ember-soft text-ember-deep", "bg-teal-soft text-teal-deep"];
export function Avatar({ name, size = "md" }: { name: string; size?: "sm" | "md" | "lg" }) {
  const letter = name.trim().slice(0, 1) || "؟";
  const tone = AVATAR_TONES[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_TONES.length];
  const dim = size === "sm" ? "h-8 w-8 text-xs" : size === "lg" ? "h-14 w-14 text-xl" : "h-10 w-10 text-sm";
  return <span aria-hidden="true" className={`grid shrink-0 place-items-center rounded-2xl font-black ${dim} ${tone}`}>{letter}</span>;
}

/** Search box with a button (same behaviour as the old pages: the text is applied when the form is sent). */
export function SearchField({ placeholder, onSearch, label = "جستجو", className = "" }: { placeholder: string; onSearch: (s: string) => void; label?: string; className?: string }) {
  const [text, setText] = useState("");
  return (
    <form role="search" onSubmit={(e: FormEvent) => { e.preventDefault(); onSearch(text.trim()); }} className={`flex w-full gap-2 sm:w-auto ${className}`}>
      <span className="relative min-w-0 flex-1 sm:w-72">
        <Search className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/45" aria-hidden="true" />
        <input aria-label={label} value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} className="w-full rounded-xl bg-white py-2.5 pe-3 ps-10 text-sm ring-1 ring-navy-800/15 transition placeholder:text-ink/40 focus:outline-none focus:ring-2 focus:ring-teal" />
      </span>
      <button className={btn.navy}>جستجو</button>
    </form>
  );
}

export interface SegItem { value: string; label: string; count?: number }
/** Segmented tabs (replacement of the round filter chips). */
export function Segmented({ items, active, onChange, label }: { items: SegItem[]; active: string; onChange: (v: string) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex max-w-full gap-1 overflow-x-auto rounded-2xl bg-navy-800/[0.07] p-1">
      {items.map((c) => (
        <button key={c.value} onClick={() => onChange(c.value)} aria-pressed={active === c.value}
          className={`flex items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-sm font-bold transition ${active === c.value ? "bg-navy-800 text-white shadow-soft" : "text-navy-800/75 hover:bg-white/70"}`}>
          {c.label}
          {c.count !== undefined && <span className={`rounded-full px-1.5 text-[11px] ${active === c.value ? "bg-white/20" : "bg-navy-800/10"}`}>{formatNumber(c.count)}</span>}
        </button>
      ))}
    </div>
  );
}

/** Page switcher below lists. */
export function Pager({ meta, onPage }: { meta: PageMeta | null | undefined; onPage: (p: number) => void }) {
  if (!meta || meta.totalPages <= 1) return null;
  const b = "rounded-xl px-4 py-2 text-sm font-bold ring-1 ring-navy-800/20 bg-white text-navy-800 transition hover:bg-navy-800 hover:text-white disabled:opacity-40 disabled:hover:bg-white disabled:hover:text-navy-800";
  return (
    <nav className="mt-6 flex items-center justify-center gap-3" aria-label="صفحه‌بندی">
      <button className={b} disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}>قبلی</button>
      <span className="rounded-xl bg-navy-800/[0.07] px-4 py-2 text-sm font-bold text-navy-800">{formatNumber(meta.page)} / {formatNumber(meta.totalPages)}</span>
      <button className={b} disabled={meta.page >= meta.totalPages} onClick={() => onPage(meta.page + 1)}>بعدی</button>
    </nav>
  );
}

/* ---- loading / empty / error ---- */
export function Shimmer({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-2xl bg-gradient-to-l from-navy-800/[0.06] via-navy-800/[0.12] to-navy-800/[0.06] ${className}`} aria-hidden="true" />;
}
export function LoadingBlock({ rows = 5, className = "" }: { rows?: number; className?: string }) {
  return (
    <div className={`space-y-3 ${className}`} role="status" aria-busy="true" aria-label="در حال دریافت اطلاعات">
      {Array.from({ length: rows }, (_, i) => <Shimmer key={i} className="h-14" />)}
    </div>
  );
}
export function Empty({ children, icon }: { children: ReactNode; icon?: ReactNode }) {
  return (
    <div className="adm-panel-flat flex flex-col items-center gap-3 px-6 py-12 text-center text-ink/70">
      <span className="grid h-14 w-14 place-items-center rounded-2xl bg-ember-soft text-ember-deep" aria-hidden="true">{icon ?? <span className="text-2xl">∅</span>}</span>
      <div className="max-w-md text-sm leading-7">{children}</div>
    </div>
  );
}
export function Failure({ message, onRetry }: { message?: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="rounded-[1.25rem] border border-ember/40 bg-ember-soft/60 p-6 text-center">
      <p className="font-black text-ember-deep">بارگذاری اطلاعات انجام نشد</p>
      <p className="mt-1 text-sm text-ink/70">{message ?? "اتصال به سرور برقرار نیست. سرور Backend را روشن کنید و دوباره امتحان کنید."}</p>
      {onRetry && <button onClick={onRetry} className={`${btn.navy} mt-4`}>تلاش دوباره</button>}
    </div>
  );
}
/** Inline success / error notes inside forms. */
export function Note({ tone = "info", children }: { tone?: "info" | "ok" | "warn" | "danger"; children: ReactNode }) {
  const c = { info: "bg-navy-800/[0.07] text-navy-800", ok: "bg-teal-soft text-teal-deep", warn: "bg-ember-soft text-ember-deep", danger: "bg-red-50 text-red-700" }[tone];
  return <p role={tone === "danger" ? "alert" : "note"} className={`rounded-xl px-4 py-3 text-sm font-medium leading-7 ${c}`}>{children}</p>;
}

/** Warm-white replacement for the old StatCard: a number with a label and a colored edge. */
export function StatTile({ label, value, tone = "navy", hint }: { label: string; value: ReactNode; tone?: "navy" | "ember" | "teal"; hint?: string }) {
  const c = { navy: "text-navy-800 before:bg-navy-800", ember: "text-ember-deep before:bg-ember", teal: "text-teal-deep before:bg-teal" }[tone];
  return (
    <div className={`adm-panel relative overflow-hidden p-4 before:absolute before:inset-y-3 before:start-0 before:w-1 before:rounded-e-full ${c}`}>
      <p className="text-xs font-bold text-ink/60">{label}</p>
      <p className="mt-1 text-2xl font-black">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-ink/55">{hint}</p>}
    </div>
  );
}

/** Staggered entrance delay for a list item: style={rise(i)} */
export const rise = (i: number): CSSProperties => ({ "--d": `${Math.min(i, 12) * 45}ms` } as CSSProperties);
