import { useEffect, useState } from "react";
import { formatNumber } from "../../lib/format";

/**
 * Hand-drawn SVG charts (no chart library is installed). They are RTL-aware: time runs from right to left.
 * Every chart has a text summary (aria-label) and a hidden table, so a screen reader gets the same numbers.
 */
export interface Point { label: string; value: number }

const NAVY = "#0F1E3D", EMBER = "#F26B1D", LAGOON = "#0E9384", GRID = "rgb(15 30 61 / .09)", MUTED = "#6B7280";

const niceMax = (m: number) => {
  if (m <= 4) return 4;
  const pow = Math.pow(10, Math.floor(Math.log10(m)));
  const n = m / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 4 ? 4 : n <= 5 ? 5 : 10) * pow;
};

function HiddenTable({ caption, rows }: { caption: string; rows: [string, number][] }) {
  return (
    <table className="sr-only">
      <caption>{caption}</caption>
      <tbody>{rows.map(([l, v]) => <tr key={l}><th scope="row">{l}</th><td>{formatNumber(v)}</td></tr>)}</tbody>
    </table>
  );
}

/** Smooth line + soft area. points[0] is the OLDEST and is drawn at the right edge (Persian reading direction). */
export function AreaChart({ points, title, height = 220, color = LAGOON }: { points: Point[]; title: string; height?: number; color?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640, H = height, padT = 16, padB = 30, padS = 40, padE = 12;
  const max = niceMax(Math.max(1, ...points.map((p) => p.value)));
  const n = points.length;
  const x = (i: number) => W - padE - (n === 1 ? (W - padS - padE) / 2 : (i * (W - padS - padE)) / (n - 1));
  const y = (v: number) => padT + (1 - v / max) * (H - padT - padB);
  const xy = points.map((p, i) => [x(i), y(p.value)] as const);
  // smooth path through the points (control points at the horizontal midpoints)
  let d = `M ${xy[0][0]} ${xy[0][1]}`;
  for (let i = 1; i < xy.length; i++) { const mx = (xy[i - 1][0] + xy[i][0]) / 2; d += ` C ${mx} ${xy[i - 1][1]}, ${mx} ${xy[i][1]}, ${xy[i][0]} ${xy[i][1]}`; }
  const area = `${d} L ${xy[n - 1][0]} ${H - padB} L ${xy[0][0]} ${H - padB} Z`;
  const gid = `ga-${title.length}-${n}`;
  const ticks = [0, 1, 2, 3, 4].map((k) => (max / 4) * k);
  const every = n > 8 ? 2 : 1;
  const total = points.reduce((s, p) => s + p.value, 0);

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}. مجموع ${formatNumber(total)}`} className="w-full" style={{ height: "auto" }}>
        <defs><linearGradient id={gid} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity=".28" /><stop offset="100%" stopColor={color} stopOpacity="0" /></linearGradient></defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padS} x2={W - padE} y1={y(t)} y2={y(t)} stroke={GRID} strokeDasharray={t === 0 ? undefined : "3 5"} />
            <text x={padS - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill={MUTED}>{formatNumber(Math.round(t))}</text>
          </g>
        ))}
        <path d={area} fill={`url(#${gid})`} className="chart-fade" />
        <path d={d} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" pathLength={1200} style={{ ["--len" as string]: 1200 }} className="chart-line" />
        {points.map((p, i) => i % every === 0 && <text key={p.label + i} x={x(i)} y={H - 8} textAnchor="middle" fontSize="11" fill={MUTED}>{p.label}</text>)}
        {points.map((p, i) => (
          <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0} aria-label={`${p.label}: ${formatNumber(p.value)}`}>
            <rect x={x(i) - 14} y={padT} width="28" height={H - padT - padB} fill="transparent" />
            <circle cx={x(i)} cy={y(p.value)} r={hover === i ? 6 : 3.5} fill="#fff" stroke={color} strokeWidth="2.5" className="chart-fade" />
          </g>
        ))}
        {hover !== null && (
          <g pointerEvents="none">
            <line x1={x(hover)} x2={x(hover)} y1={padT} y2={H - padB} stroke={color} strokeOpacity=".35" strokeDasharray="2 4" />
            <g transform={`translate(${Math.min(Math.max(x(hover), 52), W - 52)}, ${Math.max(y(points[hover].value) - 40, 2)})`}>
              <rect x="-46" width="92" height="30" rx="9" fill={NAVY} />
              <text textAnchor="middle" y="19" fontSize="12" fontWeight="700" fill="#fff">{points[hover].label}: {formatNumber(points[hover].value)}</text>
            </g>
          </g>
        )}
      </svg>
      <HiddenTable caption={title} rows={points.map((p) => [p.label, p.value])} />
    </div>
  );
}

/** Vertical bars. The biggest bar is orange, the rest navy. */
export function BarChart({ items, title, height = 220 }: { items: Point[]; title: string; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 520, H = height, padT = 26, padB = 32, padS = 12, padE = 12;
  const max = niceMax(Math.max(1, ...items.map((p) => p.value)));
  const n = items.length, slot = (W - padS - padE) / n, bw = Math.min(46, slot * 0.58);
  const top = items.reduce((b, p, i) => (p.value > items[b].value ? i : b), 0);
  const cx = (i: number) => W - padE - slot * i - slot / 2; // first item at the right
  const total = items.reduce((s, p) => s + p.value, 0);
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}. مجموع ${formatNumber(total)}`} className="w-full" style={{ height: "auto" }}>
        <line x1={padS} x2={W - padE} y1={H - padB} y2={H - padB} stroke={GRID} />
        {items.map((p, i) => {
          const h = (p.value / max) * (H - padT - padB);
          const on = hover === i;
          return (
            <g key={p.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0} aria-label={`${p.label}: ${formatNumber(p.value)}`}>
              <rect x={cx(i) - slot / 2} y={0} width={slot} height={H - padB} fill="transparent" />
              <rect x={cx(i) - bw / 2} y={H - padB - Math.max(h, p.value ? 3 : 0)} width={bw} height={Math.max(h, p.value ? 3 : 0)} rx="9" fill={i === top && p.value > 0 ? EMBER : NAVY} opacity={on || hover === null ? 1 : 0.55} className="chart-bar" style={{ ["--d" as string]: `${i * 70}ms` }} />
              <text x={cx(i)} y={H - padB - h - 8} textAnchor="middle" fontSize="12" fontWeight="700" fill={NAVY} className="adm-num">{formatNumber(p.value)}</text>
              <text x={cx(i)} y={H - 10} textAnchor="middle" fontSize="11" fill={MUTED}>{p.label}</text>
            </g>
          );
        })}
      </svg>
      <HiddenTable caption={title} rows={items.map((p) => [p.label, p.value])} />
    </div>
  );
}

export interface Slice { label: string; value: number; color: string }
/** Ring chart with the total in the middle and a legend (count + percent). */
export function DonutChart({ slices, title, centerLabel }: { slices: Slice[]; title: string; centerLabel: string }) {
  const [drawn, setDrawn] = useState(false);
  useEffect(() => { const t = requestAnimationFrame(() => setDrawn(true)); return () => cancelAnimationFrame(t); }, []);
  const total = slices.reduce((s, x) => s + x.value, 0);
  const R = 52, C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row sm:justify-center">
      <svg viewBox="0 0 140 140" role="img" aria-label={`${title}. مجموع ${formatNumber(total)}`} className="h-40 w-40 shrink-0">
        <circle cx="70" cy="70" r={R} fill="none" stroke="rgb(15 30 61 / .07)" strokeWidth="16" />
        <g transform="rotate(-90 70 70)">
          {slices.filter((s) => s.value > 0).map((s, i) => {
            const len = (s.value / total) * C;
            const shown = Math.max(len - 2, 0.5);
            const el = <circle key={s.label} cx="70" cy="70" r={R} fill="none" stroke={s.color} strokeWidth="16" strokeDasharray={drawn ? `${shown} ${C}` : `0 ${C}`} strokeDashoffset={-offset} strokeLinecap="butt" className="chart-arc" style={{ ["--d" as string]: `${i * 120}ms` }} />;
            offset += len;
            return el;
          })}
        </g>
        <text x="70" y="68" textAnchor="middle" fontSize="26" fontWeight="800" fill={NAVY} className="adm-num">{formatNumber(total)}</text>
        <text x="70" y="86" textAnchor="middle" fontSize="10.5" fill={MUTED}>{centerLabel}</text>
      </svg>
      <ul className="w-full max-w-[16rem] space-y-2.5 text-sm">
        {slices.map((s) => (
          <li key={s.label} className="flex items-center gap-2.5">
            <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: s.color }} aria-hidden />
            <span className="flex-1 text-ink/80">{s.label}</span>
            <span className="adm-num font-bold text-navy">{formatNumber(s.value)}</span>
            <span className="w-10 text-end text-xs text-mist">{total ? `${formatNumber(Math.round((s.value / total) * 100))}٪` : "—"}</span>
          </li>
        ))}
      </ul>
      <HiddenTable caption={title} rows={slices.map((s) => [s.label, s.value])} />
    </div>
  );
}

/** Tiny trend line for a stat tile. */
export function Sparkline({ values, color = EMBER }: { values: number[]; color?: string }) {
  const W = 120, H = 36, n = values.length;
  if (n < 2) return null;
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => `${W - (i * W) / (n - 1)},${H - 3 - (v / max) * (H - 8)}`).join(" ");
  return <svg viewBox={`0 0 ${W} ${H}`} className="h-9 w-28" aria-hidden><polyline points={pts} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

export const CHART_COLORS = { navy: NAVY, ember: EMBER, lagoon: LAGOON, muted: "#9CA3AF" };
