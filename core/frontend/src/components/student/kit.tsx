import { LucideIcon } from "lucide-react";
import { ReactNode } from "react";
import { formatNumber } from "../../lib/format";

/**
 * A small, self-contained design kit for the STUDENT panel only (does not touch /mnt styles or the admin/teacher/parent look).
 * Six vivid themes, picked deterministically from a subject/id so the same subject always gets the same colour.
 */
export interface Theme { name: string; grad: string; solid: string; text: string; soft: string; ring: string; bar: string }

export const THEMES: Theme[] = [
  { name: "blue", grad: "from-sky-500 to-blue-600", solid: "bg-blue-600", text: "text-blue-700", soft: "bg-blue-50", ring: "ring-blue-200", bar: "bg-blue-500" },
  { name: "teal", grad: "from-teal-400 to-emerald-600", solid: "bg-teal-600", text: "text-teal-700", soft: "bg-teal-50", ring: "ring-teal-200", bar: "bg-teal-500" },
  { name: "purple", grad: "from-violet-500 to-purple-600", solid: "bg-violet-600", text: "text-violet-700", soft: "bg-violet-50", ring: "ring-violet-200", bar: "bg-violet-500" },
  { name: "orange", grad: "from-amber-400 to-orange-600", solid: "bg-orange-600", text: "text-orange-700", soft: "bg-orange-50", ring: "ring-orange-200", bar: "bg-orange-500" },
  { name: "pink", grad: "from-fuchsia-500 to-pink-600", solid: "bg-pink-600", text: "text-pink-700", soft: "bg-pink-50", ring: "ring-pink-200", bar: "bg-pink-500" },
  { name: "green", grad: "from-lime-400 to-green-600", solid: "bg-green-600", text: "text-green-700", soft: "bg-green-50", ring: "ring-green-200", bar: "bg-green-500" },
];
/** Same input → same colour every time (so a subject keeps its colour across the dashboard). */
export function themeOf(seed: number | string): Theme {
  const n = typeof seed === "number" ? seed : [...seed].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  return THEMES[n % THEMES.length];
}

/** A rounded, slightly-raised card. Give it a soft tint via `className` (e.g. themeOf(id).soft). */
export function GlowCard({ children, className = "", as: As = "div" }: { children: ReactNode; className?: string; as?: "div" | "li" }) {
  return <As className={`rounded-[22px] bg-white p-5 shadow-[0_2px_0_rgb(15_23_42/.03),0_14px_30px_-18px_rgb(79_70_229/.35)] ring-1 ring-black/[.04] ${className}`}>{children}</As>;
}

/** One of the four headline numbers: a gradient icon tile, the number, a label and a short hint. */
export function KpiCard({ icon: Icon, label, value, hint, theme }: { icon: LucideIcon; label: string; value: ReactNode; hint?: string; theme: Theme }) {
  return (
    <GlowCard className="relative overflow-hidden">
      <span aria-hidden className={`absolute -end-6 -top-6 h-24 w-24 rounded-full bg-gradient-to-br ${theme.grad} opacity-10`} />
      <span aria-hidden className={`grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br ${theme.grad} text-white shadow-md`}><Icon className="h-6 w-6" /></span>
      <p className="mt-3 text-sm font-medium text-slate-500">{label}</p>
      <p className="mt-0.5 text-[1.85rem] font-extrabold leading-tight text-slate-800">{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-400">{hint}</p>}
    </GlowCard>
  );
}

export function SectionHeading({ icon: Icon, title, action, theme }: { icon: LucideIcon; title: string; action?: ReactNode; theme: Theme }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2.5 text-lg font-extrabold text-slate-800">
        <span aria-hidden className={`grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br ${theme.grad} text-white`}><Icon className="h-[18px] w-[18px]" /></span>
        {title}
      </h2>
      {action}
    </div>
  );
}

export function Pill({ children, theme, className = "" }: { children: ReactNode; theme: Theme; className?: string }) {
  return <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${theme.soft} ${theme.text} ${className}`}>{children}</span>;
}

/** A rounded progress bar; `theme` colours the fill. */
export function ProgressBar({ percent, theme, label }: { percent: number; theme: Theme; label?: string }) {
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  return (
    <div>
      {label && <div className="mb-1.5 flex justify-between text-xs font-bold text-slate-500"><span>{label}</span><span className={theme.text}>{formatNumber(p)}٪</span></div>}
      <div className="h-3 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100}>
        <div className={`h-full rounded-full bg-gradient-to-l ${theme.grad} transition-[width] duration-700 ease-out`} style={{ width: `${p}%` }} />
      </div>
    </div>
  );
}

/** A friendly "nothing here yet" box matching the student kit (distinct from the shared EmptyState). */
export function FunEmpty({ icon: Icon, theme, children }: { icon: LucideIcon; theme: Theme; children: ReactNode }) {
  return (
    <div className={`flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed ${theme.ring} ${theme.soft} px-5 py-8 text-center`}>
      <Icon className={`h-8 w-8 ${theme.text}`} aria-hidden />
      <p className="max-w-xs text-sm leading-7 text-slate-500">{children}</p>
    </div>
  );
}
