import { CSSProperties, ReactNode } from "react";
import { formatNumber } from "../../lib/format";

/**
 * Small, dependency-free charts for the panels (SVG / CSS only, RTL aware).
 * They draw ONLY the numbers they are given; callers pass real API data and hide a chart when there is nothing to draw.
 */

export interface Slice { label: string; value: number; color: string }

/** A ring split into slices, with the total in the middle and a legend beside it. */
export function DonutChart({ slices, centerValue, centerLabel, ariaLabel }: { slices: Slice[]; centerValue?: ReactNode; centerLabel?: string; ariaLabel: string }) {
  const total = slices.reduce((n, s) => n + s.value, 0);
  const gap = slices.filter((s) => s.value > 0).length > 1 ? 1.2 : 0;
  let start = 0;
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-4">
      <div className="relative h-40 w-40 shrink-0">
        <svg viewBox="0 0 42 42" className="h-full w-full" role="img" aria-label={ariaLabel}>
          <circle cx="21" cy="21" r="16" fill="none" stroke="rgb(var(--c-primary) / .08)" strokeWidth="5" />
          {total > 0 && (
            <g className="donut-in">
              {slices.map((s) => {
                if (s.value <= 0) return null;
                const len = (s.value / total) * 100;
                const el = (
                  <circle
                    key={s.label} cx="21" cy="21" r="16" fill="none" stroke={s.color} strokeWidth="5" pathLength={100}
                    strokeDasharray={`${Math.max(len - gap, 0.5)} ${100 - Math.max(len - gap, 0.5)}`} strokeDashoffset={-start} strokeLinecap="butt"
                    transform="rotate(-90 21 21)"
                  />
                );
                start += len;
                return el;
              })}
            </g>
          )}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-2xl font-extrabold leading-none text-primary">{centerValue ?? formatNumber(total)}</span>
          {centerLabel && <span className="mt-1 text-xs text-ink/55">{centerLabel}</span>}
        </div>
      </div>
      <ul className="min-w-[10rem] space-y-2.5 text-sm">
        {slices.map((s) => (
          <li key={s.label} className="flex items-center justify-between gap-6">
            <span className="flex items-center gap-2 text-ink/75"><span aria-hidden className="h-3 w-3 rounded-[4px]" style={{ background: s.color }} />{s.label}</span>
            <span className="font-extrabold text-primary">{formatNumber(s.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface Bar { label: string; value: number; note?: string }

/** Vertical columns. The tallest column fills the height; each shows its number above it and its name below. */
export function ColumnChart({ bars, color = "rgb(var(--c-primary))", highlight, ariaLabel }: { bars: Bar[]; color?: string; highlight?: string; ariaLabel: string }) {
  const max = Math.max(1, ...bars.map((b) => b.value));
  return (
    <div role="img" aria-label={ariaLabel}>
      <div className="flex h-44 items-end gap-3 border-b border-primary/15 px-1">
        {bars.map((b, i) => (
          <div key={b.label} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end">
            <span className="mb-1 text-xs font-extrabold text-primary">{formatNumber(b.value)}</span>
            <div
              className="bar-up w-full max-w-[3.25rem] rounded-t-[10px]"
              style={{ height: `${Math.max((b.value / max) * 100, b.value > 0 ? 4 : 0)}%`, background: highlight && b.label === highlight ? "rgb(var(--c-accent))" : color, "--d": `${i * 60}ms` } as CSSProperties}
            />
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-3 px-1">
        {bars.map((b) => <span key={b.label} className="min-w-0 flex-1 truncate text-center text-[11px] text-ink/65" title={b.note ?? b.label}>{b.label}</span>)}
      </div>
    </div>
  );
}

/** Horizontal bars for "how full is each one" lists. `of` is the scale (defaults to the largest value). */
export function BarList({ rows, of, color = "#0E8F94" }: { rows: { label: string; value: number; sub?: string }[]; of?: number; color?: string }) {
  const max = of ?? Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3.5">
      {rows.map((r, i) => (
        <li key={r.label}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate font-medium text-ink/85">{r.label}{r.sub && <span className="ms-2 text-xs text-ink/50">{r.sub}</span>}</span>
            <span className="shrink-0 font-extrabold text-primary">{formatNumber(r.value)}</span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-primary/10" role="presentation">
            <div className="bar-across h-full rounded-full" style={{ width: `${Math.min((r.value / max) * 100, 100)}%`, background: color, "--d": `${i * 50}ms` } as CSSProperties} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Two numbers as one stacked strip (e.g. published / draft) with a caption under each side. */
export function SplitMeter({ a, b }: { a: { label: string; value: number; color: string }; b: { label: string; value: number; color: string } }) {
  const total = a.value + b.value;
  const pa = total ? (a.value / total) * 100 : 0;
  return (
    <div>
      <div className="flex h-3 overflow-hidden rounded-full bg-primary/10" role="img" aria-label={`${a.label}: ${formatNumber(a.value)}، ${b.label}: ${formatNumber(b.value)}`}>
        <div className="bar-across h-full" style={{ width: `${pa}%`, background: a.color }} />
        <div className="bar-across h-full" style={{ width: `${total ? 100 - pa : 0}%`, background: b.color, "--d": "80ms" } as CSSProperties} />
      </div>
      <div className="mt-3 flex justify-between text-sm">
        <span className="flex items-center gap-2"><span aria-hidden className="h-3 w-3 rounded-[4px]" style={{ background: a.color }} />{a.label}<b className="text-primary">{formatNumber(a.value)}</b></span>
        <span className="flex items-center gap-2"><span aria-hidden className="h-3 w-3 rounded-[4px]" style={{ background: b.color }} />{b.label}<b className="text-primary">{formatNumber(b.value)}</b></span>
      </div>
    </div>
  );
}

export interface TrendPoint { label: string; value: number }

/** A line with a soft area under it (one point per period). Draws exactly the values it gets. */
export function TrendChart({ points, ariaLabel, color = "#F97316" }: { points: TrendPoint[]; ariaLabel: string; color?: string }) {
  const W = 560, H = 190, PX = 4, PT = 26, PB = 8;
  const max = Math.max(1, ...points.map((p) => p.value));
  const step = W / Math.max(points.length, 1); // one equal cell per period, so the labels below line up with the points
  // RTL: the oldest period sits on the right, like the reading direction.
  const x = (i: number) => W - (i + 0.5) * step;
  const y = (v: number) => PT + (1 - v / max) * (H - PT - PB);
  const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`).join(" ");
  const area = `${line} L${x(points.length - 1).toFixed(1)} ${H - PB} L${x(0).toFixed(1)} ${H - PB} Z`;
  const gradientId = "trend-fill";
  return (
    <div role="img" aria-label={ariaLabel}>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full overflow-visible">
        <defs>
          <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity=".28" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((t) => <line key={t} x1={PX - 8} x2={W - PX + 8} y1={PT + t * (H - PT - PB)} y2={PT + t * (H - PT - PB)} stroke="rgb(var(--c-primary) / .1)" strokeDasharray={t === 1 ? undefined : "3 5"} />)}
        <g className="donut-in">
          <path d={area} fill={`url(#${gradientId})`} />
          <path d={line} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          {points.map((p, i) => (
            <g key={p.label}>
              <circle cx={x(i)} cy={y(p.value)} r="5" fill="#fff" stroke={color} strokeWidth="2.5" />
              <text x={x(i)} y={y(p.value) - 12} textAnchor="middle" fontSize="13" fontWeight="800" fill="rgb(var(--c-primary))">{formatNumber(p.value)}</text>
            </g>
          ))}
        </g>
      </svg>
      <div className="mt-2 flex justify-between px-1 text-[11px] text-ink/65" style={{ direction: "rtl" }}>
        {points.map((p) => <span key={p.label} className="flex-1 truncate text-center">{p.label}</span>)}
      </div>
    </div>
  );
}
