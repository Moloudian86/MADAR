import { FormEvent, useState } from "react";
import { useCan } from "../../../auth/AuthContext";
import { Badge, Card, PanelTitle } from "../../../components/panel/PanelUi";
import FormField, { inputClass } from "../../../components/ui/FormField";
import Modal from "../../../components/ui/Modal";
import { EmptyState, ErrorState, Skeleton } from "../../../components/ui/States";
import { useToast } from "../../../components/ui/Toast";
import { useAdminGradeLevels, useDeleteGradeLevel, useReorderGradeLevels, useSaveGradeLevel } from "../../../hooks/usePanelApi";
import { AdminGradeLevel } from "../../../panelTypes";

const th = "px-4 py-3 text-start text-xs font-bold text-ink/60";
const td = "px-4 py-3 text-sm";
const btn = "rounded-lg px-3 py-1.5 text-xs font-bold ring-1 ring-primary/20 hover:bg-primary/5 disabled:opacity-50";
const msg = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

function GradeModal({ grade, onClose }: { grade: AdminGradeLevel | null; onClose: () => void }) {
  const save = useSaveGradeLevel();
  const toast = useToast();
  const [name, setName] = useState(grade?.name ?? "");
  const [isActive, setIsActive] = useState(grade?.isActive ?? true);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (!name.trim()) { setError("نام پایه را وارد کنید"); return; }
    try {
      await save.mutateAsync({ id: grade?.id, body: { name: name.trim(), isActive } });
      toast("success", grade ? "پایه ذخیره شد" : "پایه اضافه شد");
      onClose();
    } catch (err) {
      setError(msg(err, "ذخیره انجام نشد"));
    }
  }

  return (
    <Modal title={grade ? "ویرایش پایه" : "پایهٔ جدید"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <FormField id="gl-name" label="نام پایه" required hint="مثلاً: اول، هفتم، دهم">
          <input id="gl-name" value={name} onChange={(e) => setName(e.target.value)} className={inputClass(false)} maxLength={60} autoFocus />
        </FormField>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> فعال (برای کلاس و ثبت‌نام جدید قابل انتخاب باشد)
        </label>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl px-5 py-2.5 text-sm font-bold ring-1 ring-primary/20">انصراف</button>
          <button disabled={save.isPending} className="rounded-xl bg-primary px-6 py-2.5 text-sm font-bold text-white hover:bg-primary/90 disabled:opacity-60">{save.isPending ? "در حال ذخیره…" : "ذخیره"}</button>
        </div>
      </form>
    </Modal>
  );
}

const usageText = (u: AdminGradeLevel["usage"]) =>
  [u.classes && `${u.classes} کلاس`, u.students && `${u.students} دانش‌آموز`, u.subjects && `${u.subjects} درس`, u.enrollments && `${u.enrollments} ثبت‌نام`].filter(Boolean).join("، ") || "بدون اطلاعات وابسته";

/**
 * «مدیریت پایه‌های تحصیلی»: the school defines its own grades (add / rename / order / deactivate / delete).
 * A grade with classes, students, subjects or enrollment requests is never deleted (the server refuses and says why); deactivate it instead.
 */
export default function AdminGradeLevels() {
  const can = useCan();
  const { data, isLoading, isError, refetch } = useAdminGradeLevels();
  const save = useSaveGradeLevel();
  const reorder = useReorderGradeLevels();
  const del = useDeleteGradeLevel();
  const toast = useToast();
  const [editing, setEditing] = useState<AdminGradeLevel | "new" | null>(null);

  async function toggle(g: AdminGradeLevel) {
    try { await save.mutateAsync({ id: g.id, body: { isActive: !g.isActive } }); toast("success", g.isActive ? "پایه غیرفعال شد" : "پایه فعال شد"); } catch (err) { toast("error", msg(err, "تغییر وضعیت انجام نشد")); }
  }
  async function move(index: number, by: -1 | 1) {
    if (!data) return;
    const ids = data.map((g) => g.id);
    [ids[index], ids[index + by]] = [ids[index + by], ids[index]];
    try { await reorder.mutateAsync(ids); } catch (err) { toast("error", msg(err, "ذخیرهٔ ترتیب انجام نشد")); }
  }
  async function remove(g: AdminGradeLevel) {
    if (!window.confirm(`پایهٔ «${g.name}» حذف شود؟ (فقط پایهٔ بدون اطلاعات وابسته حذف می‌شود)`)) return;
    try { await del.mutateAsync(g.id); toast("success", "پایه حذف شد"); } catch (err) { toast("error", msg(err, "حذف انجام نشد")); }
  }

  return (
    <>
      <PanelTitle title="مدیریت پایه‌های تحصیلی" subtitle={data ? `${data.length} پایه` : "پایه‌های مدرسه را خودتان تعریف کنید"} action={can("CLASSES_CREATE") ? <button onClick={() => setEditing("new")} className="rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white hover:bg-primary/90">+ پایهٔ جدید</button> : undefined} />
      {isLoading ? <Skeleton className="h-64" /> : isError || !data ? <ErrorState onRetry={() => refetch()} /> : !data.length ? <EmptyState>هنوز پایه‌ای تعریف نشده است. با «پایهٔ جدید» شروع کنید.</EmptyState> : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[640px]">
            <thead><tr className="border-b border-primary/10"><th className={th}>ترتیب</th><th className={th}>نام پایه</th><th className={th}>وضعیت</th><th className={th}>اطلاعات وابسته</th><th className={th}></th></tr></thead>
            <tbody>
              {data.map((g, i) => (
                <tr key={g.id} className="border-b border-primary/5 last:border-0">
                  <td className={`${td} whitespace-nowrap`}>
                    {can("CLASSES_EDIT") && <>
                      <button className={btn} aria-label={`بالا بردن پایهٔ ${g.name}`} disabled={i === 0 || reorder.isPending} onClick={() => move(i, -1)}>▲</button>
                      <button className={`${btn} ms-1`} aria-label={`پایین بردن پایهٔ ${g.name}`} disabled={i === data.length - 1 || reorder.isPending} onClick={() => move(i, 1)}>▼</button>
                    </>}
                    <span className="ms-2 text-ink/60">{i + 1}</span>
                  </td>
                  <td className={`${td} font-bold`}>{g.name}</td>
                  <td className={td}><Badge className={g.isActive ? "bg-ok/15 text-emerald-700" : "bg-red-100 text-red-700"}>{g.isActive ? "فعال" : "غیرفعال"}</Badge></td>
                  <td className={`${td} text-ink/70`}>{usageText(g.usage)}</td>
                  <td className={`${td} whitespace-nowrap`}>
                    {can("CLASSES_EDIT") && <button className={btn} onClick={() => setEditing(g)}>ویرایش</button>}
                    {can("CLASSES_EDIT") && <button className={`${btn} ms-2`} disabled={save.isPending} onClick={() => toggle(g)}>{g.isActive ? "غیرفعال کردن" : "فعال کردن"}</button>}
                    {can("CLASSES_DELETE") && <button className={`${btn} ms-2 text-red-700`} disabled={del.isPending} onClick={() => remove(g)}>حذف</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {editing && <GradeModal grade={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
