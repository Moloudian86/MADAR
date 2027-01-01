import { useRef, useState } from "react";
import { uploadImage, FormError } from "../../lib/api";

/** Picture chooser for the admin forms. Uses the existing /uploads system: the file is stored on the server, the form keeps only its address. */
export default function ImageField({ label, value, onChange }: { label: string; value: string | null; onChange: (url: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function pick(file: File | undefined) {
    if (!file) return;
    setError("");
    if (file.size > 5 * 1024 * 1024) return setError("حجم تصویر نباید بیشتر از ۵ مگابایت باشد");
    setBusy(true);
    try { onChange(await uploadImage(file)); } catch (err) { setError(err instanceof FormError ? err.message : "آپلود انجام نشد"); } finally { setBusy(false); if (input.current) input.current.value = ""; }
  }

  return (
    <div>
      <p className="mb-1.5 text-sm font-bold text-primary">{label}</p>
      <div className="flex flex-wrap items-center gap-3">
        {value ? <img src={value} alt="" className="h-20 w-28 rounded-xl object-cover ring-1 ring-primary/15" /> : <div className="grid h-20 w-28 place-items-center rounded-xl bg-primary-tint/60 text-xs text-ink/50">بدون تصویر</div>}
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label={label} onChange={(e) => void pick(e.target.files?.[0])} />
        <button type="button" disabled={busy} onClick={() => input.current?.click()} className="rounded-lg px-3 py-1.5 text-xs font-bold text-primary ring-1 ring-primary/30 hover:bg-primary/10 disabled:opacity-50">{busy ? "در حال آپلود..." : value ? "تغییر تصویر" : "انتخاب تصویر"}</button>
        {value && <button type="button" onClick={() => onChange(null)} className="text-xs text-red-600 hover:underline">حذف تصویر</button>}
      </div>
      {error && <p role="alert" className="mt-1 text-xs font-medium text-red-600">{error}</p>}
    </div>
  );
}
