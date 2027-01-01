import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Info, Loader2, X } from "lucide-react";
import { ButtonHTMLAttributes, createContext, ReactNode, useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import type { Tone } from "../lib/fa";
import { ApiRequestError, FieldError } from "../lib/api";
import type { PageMeta } from "../lib/types";
import { faNumber } from "../lib/fa";

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(" ");
export const errorText = (e: unknown) => (e instanceof ApiRequestError ? e.message : e instanceof Error ? e.message : "خطای ناشناخته");

/* ---------- buttons ---------- */
type Variant = "primary" | "secondary" | "danger" | "ghost";
const VARIANT: Record<Variant, string> = {
  primary: "bg-lagoon text-white hover:bg-lagoon-dark disabled:bg-lagoon/50",
  secondary: "bg-white text-navy border border-line hover:bg-ivory-deep disabled:opacity-50",
  danger: "bg-ember text-white hover:bg-ember-dark disabled:bg-ember/50",
  ghost: "text-navy hover:bg-ivory-deep disabled:opacity-50",
};
export function Button({ variant = "primary", loading, className, children, disabled, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean }) {
  return (
    <button {...p} disabled={disabled || loading} className={cx("inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition disabled:cursor-not-allowed", VARIANT[variant], className)}>
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

/* ---------- containers ---------- */
export const Card = ({ children, className }: { children: ReactNode; className?: string }) => <section className={cx("rounded-2xl border border-line bg-white p-5 shadow-sm", className)}>{children}</section>;
export const PageTitle = ({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) => (
  <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
    <div><h1 className="text-2xl font-extrabold text-navy">{title}</h1>{subtitle && <p className="mt-1 text-sm text-mist">{subtitle}</p>}</div>
    {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
  </div>
);

const TONE: Record<Tone, string> = { gray: "bg-gray-100 text-gray-700", green: "bg-emerald-50 text-emerald-700", orange: "bg-ember-tint text-ember-dark", red: "bg-red-50 text-red-700", blue: "bg-blue-50 text-blue-700", teal: "bg-lagoon-tint text-lagoon-dark" };
export const Badge = ({ tone = "gray", children }: { tone?: Tone; children: ReactNode }) => <span className={cx("inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold", TONE[tone])}>{children}</span>;

export const Spinner = ({ label = "در حال بارگذاری…" }: { label?: string }) => (
  <div className="flex items-center justify-center gap-2 py-10 text-mist" role="status"><Loader2 className="h-5 w-5 animate-spin" aria-hidden />{label}</div>
);
export const ErrorBox = ({ error, onRetry }: { error: unknown; onRetry?: () => void }) => (
  <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
    <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden /><span className="flex-1">{errorText(error)}</span>
    {onRetry && <Button variant="secondary" onClick={onRetry}>تلاش دوباره</Button>}
  </div>
);
export const EmptyState = ({ icon, title, text, action }: { icon?: ReactNode; title: string; text?: string; action?: ReactNode }) => (
  <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line bg-ivory/60 px-6 py-10 text-center">
    {icon && <div className="text-mist" aria-hidden>{icon}</div>}
    <p className="font-bold text-navy">{title}</p>
    {text && <p className="max-w-md text-sm text-mist">{text}</p>}
    {action && <div className="mt-2">{action}</div>}
  </div>
);

/* ---------- form fields ---------- */
export const inputClass = "w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm text-ink placeholder:text-gray-400 focus:border-lagoon focus:outline-none disabled:bg-gray-50";
export function Field({ label, error, hint, required, children }: { label: string; error?: string; hint?: string; required?: boolean; children: (id: string, invalid: boolean) => ReactNode }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-bold text-navy">{label}{required && <span className="text-ember" aria-hidden> *</span>}</label>
      {children(id, !!error)}
      {error ? <p role="alert" className="mt-1 text-xs font-medium text-red-700">{error}</p> : hint ? <p className="mt-1 text-xs text-mist">{hint}</p> : null}
    </div>
  );
}
/** Server validation errors ({field, message}[]) -> { field: message } */
export const fieldErrors = (e: unknown): Record<string, string> => (e instanceof ApiRequestError && e.errors ? Object.fromEntries(e.errors.map((x: FieldError) => [x.field, x.message])) : {});

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
      className={cx("relative h-6 w-11 shrink-0 rounded-full transition", checked ? "bg-lagoon" : "bg-gray-300", disabled && "opacity-50")}>
      <span className={cx("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", checked ? "right-0.5" : "right-[1.375rem]")} />
    </button>
  );
}

/* ---------- modal ---------- */
export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); prev?.focus?.(); };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy/60 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} className={cx("max-h-[90vh] w-full overflow-auto rounded-2xl bg-white p-6 shadow-xl animate-rise", wide ? "max-w-2xl" : "max-w-md")}>
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 id={titleId} className="text-lg font-extrabold text-navy">{title}</h2>
          <button type="button" onClick={onClose} aria-label="بستن" className="rounded-lg p-1 text-mist hover:bg-ivory-deep"><X className="h-5 w-5" aria-hidden /></button>
        </div>
        <div>{children}</div>
        {footer && <div className="mt-6 flex flex-wrap justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmDialog({ title, text, confirmLabel, danger, loading, error, onConfirm, onClose, children }: { title: string; text?: string; confirmLabel: string; danger?: boolean; loading?: boolean; error?: unknown; onConfirm: () => void; onClose: () => void; children?: ReactNode }) {
  return (
    <Modal title={title} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>انصراف</Button><Button variant={danger ? "danger" : "primary"} loading={loading} onClick={onConfirm}>{confirmLabel}</Button></>}>
      {text && <p className="text-sm text-ink">{text}</p>}
      {children}
      {error ? <div className="mt-3"><ErrorBox error={error} /></div> : null}
    </Modal>
  );
}

/* ---------- toasts ---------- */
type ToastTone = "ok" | "error" | "info";
const ToastCtx = createContext<(msg: string, tone?: ToastTone) => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; msg: string; tone: ToastTone }[]>([]);
  const show = useCallback((msg: string, tone: ToastTone = "ok") => {
    const id = Date.now() + Math.random();
    setItems((l) => [...l, { id, msg, tone }]);
    setTimeout(() => setItems((l) => l.filter((x) => x.id !== id)), 4500);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div className="fixed bottom-4 left-4 z-[60] flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} role="status" className={cx("flex items-start gap-2 rounded-xl px-4 py-3 text-sm font-medium text-white shadow-lg animate-rise", t.tone === "error" ? "bg-red-700" : t.tone === "info" ? "bg-navy" : "bg-lagoon-dark")}>
            {t.tone === "error" ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> : t.tone === "info" ? <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}{t.msg}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ---------- pagination ---------- */
export function Pagination({ meta, onPage }: { meta: PageMeta; onPage: (p: number) => void }) {
  if (meta.totalPages <= 1) return <p className="mt-3 text-xs text-mist">{faNumber(meta.total)} مورد</p>;
  return (
    <nav className="mt-4 flex items-center justify-between gap-3" aria-label="صفحه‌بندی">
      <p className="text-xs text-mist">{faNumber(meta.total)} مورد · صفحهٔ {faNumber(meta.page)} از {faNumber(meta.totalPages)}</p>
      <div className="flex gap-2">
        <Button variant="secondary" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}><ChevronRight className="h-4 w-4" aria-hidden />قبلی</Button>
        <Button variant="secondary" disabled={meta.page >= meta.totalPages} onClick={() => onPage(meta.page + 1)}>بعدی<ChevronLeft className="h-4 w-4" aria-hidden /></Button>
      </div>
    </nav>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { key: T; label: string }[]; value: T; onChange: (k: T) => void }) {
  return (
    <div role="tablist" className="mb-5 flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map((t) => (
        <button key={t.key} role="tab" aria-selected={value === t.key} type="button" onClick={() => onChange(t.key)}
          className={cx("whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-bold transition", value === t.key ? "border-lagoon text-lagoon-dark" : "border-transparent text-mist hover:text-navy")}>{t.label}</button>
      ))}
    </div>
  );
}
