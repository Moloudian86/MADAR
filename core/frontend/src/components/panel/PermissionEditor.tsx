import { useMemo, useState } from "react";
import { usePermissionCatalogue } from "../../hooks/usePanelApi";
import { formatNumber } from "../../lib/format";
import { Permission, PermissionGroup } from "../../panelTypes";
import { ErrorState, Skeleton } from "../ui/States";

/** The VIEW permission of a group, if it has exactly one (same rule as the server: any action of the group needs it). */
const viewKeyOf = (g: PermissionGroup): Permission | null => {
  const views = g.items.filter((i) => i.key.endsWith("_VIEW"));
  return views.length === 1 ? views[0].key : null;
};

/** Add the VIEW permission of every group that has an action (the server does the same, this only makes the screen honest). */
export function withViews(list: readonly Permission[], groups: PermissionGroup[]): Permission[] {
  const set = new Set(list);
  for (const g of groups) {
    const view = viewKeyOf(g);
    if (view && g.items.some((i) => set.has(i.key))) set.add(view);
  }
  return groups.flatMap((g) => g.items.map((i) => i.key)).filter((k) => set.has(k));
}

const labelOf = (groups: PermissionGroup[], key: Permission) => {
  for (const g of groups) { const hit = g.items.find((i) => i.key === key); if (hit) return `${g.label}: ${hit.label}`; }
  return key;
};

/** What will change: the people who press «ذخیره» see exactly this first. */
export function PermissionChanges({ before, after }: { before: readonly Permission[]; after: readonly Permission[] }) {
  const { data: groups } = usePermissionCatalogue();
  if (!groups) return null;
  const added = after.filter((p) => !before.includes(p));
  const removed = before.filter((p) => !after.includes(p));
  if (!added.length && !removed.length) return <p className="rounded-xl bg-primary-tint/50 px-4 py-3 text-sm text-ink/70">هنوز تغییری انجام نشده است.</p>;
  return (
    <div className="space-y-3 rounded-xl bg-primary-tint/50 px-4 py-3 text-sm" aria-live="polite">
      <p className="font-bold text-primary">خلاصهٔ تغییرات قبل از ذخیره</p>
      {added.length > 0 && (
        <div><p className="font-bold text-emerald-700">اضافه می‌شود ({formatNumber(added.length)})</p><ul className="mt-1 list-disc space-y-0.5 ps-5 text-ink/80">{added.map((p) => <li key={p}>{labelOf(groups, p)}</li>)}</ul></div>
      )}
      {removed.length > 0 && (
        <div><p className="font-bold text-red-700">لغو می‌شود ({formatNumber(removed.length)})</p><ul className="mt-1 list-disc space-y-0.5 ps-5 text-ink/80">{removed.map((p) => <li key={p}>{labelOf(groups, p)}</li>)}</ul></div>
      )}
    </div>
  );
}

/**
 * Permission chooser: groups that open and close, a "select all" per group, and the rules the server also applies
 * (an action brings its group's VIEW; VIEW alone never gives any change power).
 * `value` is always the full list; the parent keeps it.
 */
export default function PermissionEditor({ value, onChange, disabled }: { value: Permission[]; onChange: (v: Permission[]) => void; disabled?: boolean }) {
  const { data: groups, isLoading, isError, refetch } = usePermissionCatalogue();
  const [open, setOpen] = useState<Set<string> | null>(null);
  const opened = useMemo(() => open ?? new Set((groups ?? []).filter((g) => g.items.some((i) => value.includes(i.key))).map((g) => g.key)), [open, groups, value]);

  if (isLoading) return <Skeleton className="h-40" />;
  if (isError || !groups) return <ErrorState onRetry={() => refetch()} />;

  const toggleOpen = (key: string) => { const next = new Set(opened); if (next.has(key)) next.delete(key); else next.add(key); setOpen(next); };
  const set = (list: Permission[]) => onChange(withViews(list, groups));
  const total = groups.reduce((n, g) => n + g.items.length, 0);

  function toggleItem(key: Permission, on: boolean) {
    set(on ? [...value, key] : value.filter((x) => x !== key));
  }
  function toggleGroup(g: PermissionGroup, on: boolean) {
    const keys = g.items.map((i) => i.key);
    set(on ? [...value, ...keys] : value.filter((x) => !keys.includes(x)));
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
        <p className="text-ink/70"><b className="text-primary">{formatNumber(value.length)}</b> از {formatNumber(total)} دسترسی فعال است</p>
        <div className="flex gap-2">
          <button type="button" onClick={() => setOpen(new Set(groups.map((g) => g.key)))} className="rounded-lg px-3 py-1 text-xs font-bold text-primary ring-1 ring-primary/30 hover:bg-primary/10">باز کردن همه</button>
          <button type="button" onClick={() => setOpen(new Set())} className="rounded-lg px-3 py-1 text-xs font-bold text-primary ring-1 ring-primary/30 hover:bg-primary/10">بستن همه</button>
          <button type="button" disabled={disabled || !value.length} onClick={() => onChange([])} className="rounded-lg px-3 py-1 text-xs font-bold text-red-700 ring-1 ring-red-300 hover:bg-red-50 disabled:opacity-40">لغو همهٔ دسترسی‌ها</button>
        </div>
      </div>

      <div className="space-y-2">
        {groups.map((g) => {
          const keys = g.items.map((i) => i.key);
          const count = keys.filter((k) => value.includes(k)).length;
          const isOpen = opened.has(g.key);
          const view = viewKeyOf(g);
          const hasAction = g.items.some((i) => i.key !== view && value.includes(i.key));
          return (
            <section key={g.key} className={`rounded-2xl ring-1 ${count ? "bg-white ring-primary/30" : "bg-white ring-primary/10"}`}>
              <div className="flex items-center gap-3 px-4 py-3">
                <input
                  type="checkbox" aria-label={`انتخاب همهٔ دسترسی‌های «${g.label}»`} disabled={disabled}
                  checked={count === keys.length} ref={(el) => { if (el) el.indeterminate = count > 0 && count < keys.length; }}
                  onChange={(e) => toggleGroup(g, e.target.checked)} className="h-4 w-4 shrink-0 accent-primary"
                />
                <button type="button" onClick={() => toggleOpen(g.key)} aria-expanded={isOpen} className="flex flex-1 items-center justify-between gap-3 text-start">
                  <span className="font-bold text-primary">{g.label}</span>
                  <span className="flex items-center gap-2 text-xs text-ink/60">
                    <span className={`rounded-full px-2.5 py-0.5 font-bold ${count ? "bg-primary text-white" : "bg-primary-tint text-primary"}`}>{formatNumber(count)} از {formatNumber(keys.length)}</span>
                    <span aria-hidden className={`inline-block transition-transform ${isOpen ? "rotate-180" : ""}`}>⌄</span>
                  </span>
                </button>
              </div>
              {isOpen && (
                <ul className="space-y-2 border-t border-primary/10 px-4 py-3">
                  {g.items.map((i) => {
                    const lockedByAction = i.key === view && hasAction; // VIEW stays on while any action of the group is on
                    return (
                      <li key={i.key}>
                        <label className="flex items-start gap-2 text-sm">
                          <input type="checkbox" disabled={disabled || lockedByAction} checked={value.includes(i.key)} onChange={(e) => toggleItem(i.key, e.target.checked)} className="mt-0.5 h-4 w-4 accent-primary" />
                          <span>{i.label}{lockedByAction && <span className="ms-2 text-xs text-ink/50">(لازمهٔ دسترسی‌های دیگر این بخش)</span>}</span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
