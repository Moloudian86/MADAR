import { FormEvent, useState } from "react";
import { useCan } from "../../../auth/AuthContext";
import { Badge, Card, PanelTitle } from "../../../components/panel/PanelUi";
import ImageField from "../../../components/panel/ImageField";
import FormField, { inputClass } from "../../../components/ui/FormField";
import Modal from "../../../components/ui/Modal";
import { EmptyState, ErrorState, Skeleton } from "../../../components/ui/States";
import { useToast } from "../../../components/ui/Toast";
import { AdminFacility, useAdminFacilities, useDeleteFacility, useSaveFacility } from "../../../hooks/usePanelApi";
import { FormError } from "../../../lib/api";

const th = "px-4 py-3 text-start text-xs font-bold text-ink/60";
const td = "px-4 py-3 text-sm";
const btn = "rounded-lg px-3 py-1.5 text-xs font-bold text-primary ring-1 ring-primary/30 hover:bg-primary/10 disabled:opacity-50";

function FacilityForm({ facility, onClose }: { facility: AdminFacility | null; onClose: () => void }) {
  const save = useSaveFacility();
  const toast = useToast();
  const [title, setTitle] = useState(facility?.title ?? "");
  const [description, setDescription] = useState(facility?.description ?? "");
  const [icon, setIcon] = useState(facility?.icon ?? "");
  const [imageUrl, setImageUrl] = useState<string | null>(facility?.imageUrl ?? null);
  const [sortOrder, setSortOrder] = useState(String(facility?.sortOrder ?? 0));
  const [isActive, setIsActive] = useState(facility?.isActive ?? true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const e: Record<string, string> = {};
    if (title.trim().length < 2) e.title = "عنوان باید حداقل ۲ حرف باشد";
    if (description.trim().length < 10) e.description = "توضیح باید حداقل ۱۰ حرف باشد";
    setErrors(e); setFormError("");
    if (Object.keys(e).length) return;
    try {
      await save.mutateAsync({ id: facility?.id, body: { title: title.trim(), description: description.trim(), icon: icon.trim() || null, imageUrl, sortOrder: Math.max(0, Number(sortOrder) || 0), isActive } });
      toast("success", facility ? "امکانات ذخیره شد" : "امکانات اضافه شد");
      onClose();
    } catch (err) {
      if (err instanceof FormError) { setErrors(err.fields); if (!Object.keys(err.fields).length) setFormError(err.message); } else setFormError("ذخیره انجام نشد");
    }
  }

  return (
    <Modal title={facility ? "ویرایش امکانات" : "امکانات جدید"} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <FormField id="f-title" label="عنوان" required error={errors.title}><input id="f-title" className={inputClass(!!errors.title)} value={title} onChange={(e) => setTitle(e.target.value)} /></FormField>
        <FormField id="f-desc" label="توضیح" required error={errors.description}><textarea id="f-desc" rows={4} className={inputClass(!!errors.description)} value={description} onChange={(e) => setDescription(e.target.value)} /></FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="f-icon" label="نام آیکون" hint="اختیاری" error={errors.icon}><input id="f-icon" dir="ltr" className={inputClass(!!errors.icon)} value={icon} onChange={(e) => setIcon(e.target.value)} /></FormField>
          <FormField id="f-order" label="ترتیب نمایش" error={errors.sortOrder}><input id="f-order" type="number" min={0} dir="ltr" className={inputClass(!!errors.sortOrder)} value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} /></FormField>
        </div>
        <ImageField label="تصویر" value={imageUrl} onChange={setImageUrl} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> نمایش در سایت عمومی</label>
        {formError && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{formError}</p>}
        <button disabled={save.isPending} className="rounded-xl bg-primary px-7 py-2.5 font-bold text-white hover:bg-primary/90 disabled:opacity-60">{save.isPending ? "در حال ذخیره..." : "ذخیره"}</button>
      </form>
    </Modal>
  );
}

/** «مدیریت امکانات مدرسه» (ADMIN only; the server checks it). */
export default function AdminFacilities() {
  const can = useCan();
  const [editing, setEditing] = useState<AdminFacility | "new" | null>(null);
  const { data, isLoading, isError, refetch } = useAdminFacilities();
  const del = useDeleteFacility();
  const toast = useToast();

  async function remove(f: AdminFacility) {
    if (!window.confirm(`«${f.title}» برای همیشه حذف شود؟`)) return;
    try { await del.mutateAsync(f.id); toast("success", "حذف شد"); } catch (err) { toast("error", err instanceof FormError ? err.message : "حذف انجام نشد"); }
  }

  return (
    <>
      <PanelTitle title="مدیریت امکانات مدرسه" action={can("FACILITIES_CREATE") ? <button onClick={() => setEditing("new")} className="rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white hover:bg-primary/90">+ امکانات جدید</button> : undefined} />
      {isLoading ? <Skeleton className="h-64" /> : isError || !data ? <ErrorState onRetry={() => refetch()} /> : !data.length ? <EmptyState>امکاناتی ثبت نشده است.</EmptyState> : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[620px]">
            <thead><tr className="border-b border-primary/10"><th className={th}>تصویر</th><th className={th}>عنوان</th><th className={th}>ترتیب</th><th className={th}>وضعیت</th><th className={th}></th></tr></thead>
            <tbody>
              {data.map((f) => (
                <tr key={f.id} className="border-b border-primary/5 last:border-0">
                  <td className={td}>{f.imageUrl ? <img src={f.imageUrl} alt="" className="h-12 w-16 rounded-lg object-cover" /> : "—"}</td>
                  <td className={`${td} font-bold`}>{f.title}</td>
                  <td className={td}>{f.sortOrder}</td>
                  <td className={td}><Badge className={f.isActive ? "bg-ok/15 text-emerald-700" : "bg-red-100 text-red-700"}>{f.isActive ? "نمایش" : "مخفی"}</Badge></td>
                  <td className={`${td} whitespace-nowrap`}>
                    {can("FACILITIES_EDIT") && <button onClick={() => setEditing(f)} className={btn}>ویرایش</button>}
                    {can("FACILITIES_DELETE") && <button onClick={() => remove(f)} disabled={del.isPending} className="ms-2 rounded-lg px-3 py-1.5 text-xs font-bold text-red-700 ring-1 ring-red-300 hover:bg-red-50 disabled:opacity-50">حذف</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {editing !== null && <FacilityForm facility={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
