import { FormEvent, useState } from "react";
import { useCan } from "../../../auth/AuthContext";
import { Card, PanelTitle } from "../../../components/panel/PanelUi";
import ImageField from "../../../components/panel/ImageField";
import FormField, { inputClass } from "../../../components/ui/FormField";
import Modal from "../../../components/ui/Modal";
import Pagination from "../../../components/ui/Pagination";
import { EmptyState, ErrorState, Skeleton } from "../../../components/ui/States";
import { useToast } from "../../../components/ui/Toast";
import { useGalleryCategories } from "../../../hooks/useApi";
import { useAdminGallery, useDeleteGalleryImage, useSaveGalleryImage } from "../../../hooks/usePanelApi";
import { FormError } from "../../../lib/api";
import { formatNumber } from "../../../lib/format";
import { GalleryImage } from "../../../types";

const btn = "rounded-lg px-3 py-1.5 text-xs font-bold text-primary ring-1 ring-primary/30 hover:bg-primary/10 disabled:opacity-50";

function ImageForm({ image, onClose }: { image: GalleryImage | null; onClose: () => void }) {
  const { data: categories } = useGalleryCategories();
  const save = useSaveGalleryImage();
  const toast = useToast();
  const [title, setTitle] = useState(image?.title ?? "");
  const [description, setDescription] = useState(image?.description ?? "");
  const [imageUrl, setImageUrl] = useState<string | null>(image?.imageUrl ?? null);
  const [categoryId, setCategoryId] = useState(image ? String(image.category.id) : "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const e: Record<string, string> = {};
    if (title.trim().length < 2) e.title = "عنوان باید حداقل ۲ حرف باشد";
    if (!imageUrl) e.imageUrl = "تصویر را انتخاب کنید";
    if (!categoryId) e.categoryId = "دسته‌بندی را انتخاب کنید";
    setErrors(e); setFormError("");
    if (Object.keys(e).length) return;
    try {
      await save.mutateAsync({ id: image?.id, body: { title: title.trim(), description: description.trim() || null, imageUrl: imageUrl!, categoryId: Number(categoryId), sortOrder: 0 } });
      toast("success", image ? "تصویر ذخیره شد" : "تصویر اضافه شد");
      onClose();
    } catch (err) {
      if (err instanceof FormError) { setErrors(err.fields); if (!Object.keys(err.fields).length) setFormError(err.message); } else setFormError("ذخیره انجام نشد");
    }
  }

  return (
    <Modal title={image ? "ویرایش تصویر" : "تصویر جدید"} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <ImageField label="تصویر" value={imageUrl} onChange={setImageUrl} />
        {errors.imageUrl && <p role="alert" className="text-xs font-medium text-red-600">{errors.imageUrl}</p>}
        <FormField id="g-title" label="عنوان" required error={errors.title}><input id="g-title" className={inputClass(!!errors.title)} value={title} onChange={(e) => setTitle(e.target.value)} /></FormField>
        <FormField id="g-desc" label="توضیح" error={errors.description}><textarea id="g-desc" rows={3} className={inputClass(!!errors.description)} value={description} onChange={(e) => setDescription(e.target.value)} /></FormField>
        <FormField id="g-cat" label="دسته‌بندی" required error={errors.categoryId}>
          <select id="g-cat" className={inputClass(!!errors.categoryId)} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">انتخاب کنید</option>
            {(categories ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </FormField>
        {formError && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{formError}</p>}
        <button disabled={save.isPending} className="rounded-xl bg-primary px-7 py-2.5 font-bold text-white hover:bg-primary/90 disabled:opacity-60">{save.isPending ? "در حال ذخیره..." : "ذخیره"}</button>
      </form>
    </Modal>
  );
}

/** «مدیریت گالری» (ADMIN only; the server checks it). */
export default function AdminGallery() {
  const can = useCan();
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<GalleryImage | "new" | null>(null);
  const { data, isLoading, isError, refetch } = useAdminGallery(page);
  const del = useDeleteGalleryImage();
  const toast = useToast();

  async function remove(g: GalleryImage) {
    if (!window.confirm(`تصویر «${g.title}» برای همیشه حذف شود؟`)) return;
    try { await del.mutateAsync(g.id); toast("success", "تصویر حذف شد"); } catch (err) { toast("error", err instanceof FormError ? err.message : "حذف انجام نشد"); }
  }

  return (
    <>
      <PanelTitle title="مدیریت گالری" subtitle={data?.meta ? `${formatNumber(data.meta.total)} تصویر` : undefined} action={can("GALLERY_CREATE") ? <button onClick={() => setEditing("new")} className="rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white hover:bg-primary/90">+ تصویر جدید</button> : undefined} />
      {isLoading ? <Skeleton className="h-64" /> : isError || !data ? <ErrorState onRetry={() => refetch()} /> : !data.data.length ? <EmptyState>تصویری ثبت نشده است.</EmptyState> : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {data.data.map((g) => (
              <Card key={g.id} className="overflow-hidden p-0">
                <img src={g.imageUrl} alt={g.title} className="h-40 w-full object-cover" loading="lazy" />
                <div className="space-y-1 p-3">
                  <p className="font-bold">{g.title}</p>
                  <p className="text-xs text-ink/60">{g.category.name}</p>
                  <div className="flex gap-2 pt-1.5">
                    {can("GALLERY_EDIT") && <button onClick={() => setEditing(g)} className={btn}>ویرایش</button>}
                    {can("GALLERY_DELETE") && <button onClick={() => remove(g)} disabled={del.isPending} className="rounded-lg px-3 py-1.5 text-xs font-bold text-red-700 ring-1 ring-red-300 hover:bg-red-50 disabled:opacity-50">حذف</button>}
                  </div>
                </div>
              </Card>
            ))}
          </div>
          <Pagination meta={data.meta} onPage={setPage} />
        </>
      )}
      {editing !== null && <ImageForm image={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
