import { useSearchParams } from "react-router-dom";
import { formatNumber } from "../../lib/format";

/**
 * Subject cards: the first thing the homework and exam pages show. One card per subject (the data comes from the API),
 * a click shows only the items of that subject. The chosen subject lives in the address (?subject=3), so the browser's back button
 * goes back to the cards.
 */
export interface SubjectCardData {
  id: number;
  name: string;
  /** small lines under the name, e.g. "۵ تکلیف" */
  lines: string[];
  /** a red counter (e.g. unanswered homework); hidden when 0 */
  alert?: number;
  alertLabel?: string;
}

/** The pseudo-category of items that have no subject (only online sessions can be unassigned). */
export const UNASSIGNED = -1;

export function useSubjectParam(): [number | null, (id: number | null) => void] {
  const [params, setParams] = useSearchParams();
  const raw = Number(params.get("subject"));
  const current = Number.isInteger(raw) && (raw > 0 || raw === UNASSIGNED) ? raw : null;
  return [current, (id) => setParams((old) => { const n = new URLSearchParams(old); if (id === null) n.delete("subject"); else n.set("subject", String(id)); return n; })];
}

export function SubjectCards({ cards, onSelect }: { cards: SubjectCardData[]; onSelect: (id: number) => void }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {cards.map((c, i) => (
        <li key={c.id} className="animate-fade-up motion-reduce:animate-none" style={{ animationDelay: `${Math.min(i, 8) * 50}ms` }}>
          <button
            type="button"
            onClick={() => onSelect(c.id)}
            className="group relative flex h-full w-full flex-col items-start rounded-2xl bg-white p-5 text-start shadow-sm ring-1 ring-primary/10 transition duration-200 hover:-translate-y-1 hover:shadow-lg hover:ring-primary/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none motion-reduce:hover:translate-y-0"
          >
            <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-primary-tint text-xl font-extrabold text-primary transition group-hover:bg-primary group-hover:text-white" aria-hidden>{c.name.trim().charAt(0)}</span>
            <span className="text-lg font-extrabold text-primary">{c.name}</span>
            {c.lines.map((l) => <span key={l} className="mt-1 text-sm text-ink/70">{l}</span>)}
            {!!c.alert && c.alert > 0 && (
              <span className="mt-3 inline-flex items-center gap-1 rounded-full bg-red-600 px-3 py-1 text-xs font-bold text-white" title={c.alertLabel}>🔴 {formatNumber(c.alert)} {c.alertLabel}</span>
            )}
            <span className="absolute end-4 top-4 text-primary/30 transition group-hover:-translate-x-1 group-hover:text-primary" aria-hidden>←</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function SubjectBack({ name, onBack }: { name: string; onBack: () => void }) {
  return (
    <div className="mb-4 flex items-center gap-3">
      <button type="button" onClick={onBack} className="rounded-lg px-3 py-1.5 text-sm font-bold text-primary ring-1 ring-primary/30 transition hover:bg-primary/10">→ همهٔ درس‌ها</button>
      <h2 className="text-lg font-extrabold text-primary">{name}</h2>
    </div>
  );
}

import type { ReactNode } from "react";
import { EmptyState, Skeleton } from "../ui/States";

/** The server's categories -> the same cards as the homework page (name + lines). `lines` builds the small lines of one subject; «بدون درس» appears only when some item has no subject. */
export function categoryCards(
  c: { subjects: { id: number; title: string; total: number; upcoming?: number; done?: number }[]; unassigned: number } | undefined,
  lines: (x: { total: number; upcoming?: number; done?: number }) => string[],
): SubjectCardData[] {
  if (!c) return [];
  const cards = c.subjects.map((x) => ({ id: x.id, name: x.title, lines: lines(x) }));
  return c.unassigned > 0 ? [...cards, { id: UNASSIGNED, name: "بدون درس", lines: lines({ total: c.unassigned }) }] : cards;
}

export const emptyCategoryText = "برای این درس هنوز موردی ثبت نشده است.";

/**
 * The pattern of the homework page for any page: the subject cards first; a click shows `children` (the content of that subject) under a
 * «← همهٔ درس‌ها» button. Used by online classes, videos and grades (student, parent, teacher, admin).
 */
export function SubjectGate({ cards, subject, onSubject, loading, noCards, children }: { cards: SubjectCardData[]; subject: number | null; onSubject: (id: number | null) => void; loading?: boolean; noCards?: string; children: ReactNode }) {
  const chosen = subject === null ? null : cards.find((c) => c.id === subject) ?? null;
  if (chosen) return <><SubjectBack name={chosen.name} onBack={() => onSubject(null)} />{children}</>;
  if (loading) return <Skeleton className="h-40" />;
  if (!cards.length) return <EmptyState>{noCards ?? "درسی برای نمایش وجود ندارد."}</EmptyState>;
  return <SubjectCards cards={cards} onSelect={onSubject} />;
}

type Counts = { total: number; upcoming?: number; done?: number };
export const onlineLines = (x: Counts) => [`${formatNumber(x.total)} کلاس`, ...(x.total ? [`${formatNumber(x.upcoming ?? 0)} پیش‌رو · ${formatNumber(x.done ?? 0)} برگزارشده`] : [])];
export const videoLines = (x: Counts) => [`${formatNumber(x.total)} فیلم`];
export const gradeLines = (x: Counts) => [`${formatNumber(x.total)} نمره`];
