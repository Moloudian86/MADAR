import { FormEvent, useEffect, useState } from "react";
import { useCan } from "../../../auth/AuthContext";
import { Badge, Card, PanelTitle } from "../../../components/panel/PanelUi";
import ImageField from "../../../components/panel/ImageField";
import FormField, { inputClass } from "../../../components/ui/FormField";
import Chips from "../../../components/ui/Chips";
import Modal from "../../../components/ui/Modal";
import Pagination from "../../../components/ui/Pagination";
import { EmptyState, ErrorState, Skeleton } from "../../../components/ui/States";
import { useToast } from "../../../components/ui/Toast";
import { useNewsCategories } from "../../../hooks/useApi";
import { fetchAdminNews, NewsInput, useAdminNews, useDeleteNews, useSaveNews } from "../../../hooks/usePanelApi";
import { FormError } from "../../../lib/api";
import { formatDate, formatNumber } from "../../../lib/format";
import { AdminNewsRow } from "../../../panelTypes";

const th = "px-4 py-3 text-start text-xs font-bold text-ink/60";
const td = "px-4 py-3 text-sm";
const btn = "rounded-lg px-3 py-1.5 text-xs font-bold text-primary ring-1 ring-primary/30 hover:bg-primary/10 disabled:opacity-50";

type Form = Omit<NewsInput, "categoryId"> & { categoryId: string };
const EMPTY: Form = { title: "", slug: "", summary: "", content: "", imageUrl: null, author: "دفتر مدرسه", categoryId: "", status: "DRAFT" };

/** Create / edit one news item. The full text is loaded from the server when editing. */
function NewsForm({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { data: categories } = useNewsCategories();
  const save = useSaveNews();
  const toast = useToast();
  const [f, setF] = useState<Form>(EMPTY);
  const [loading, setLoading] = useState(id !== null);
  const [loadError, setLoadError] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");

  useEffect(() => {
    if (id === null) return;
    let alive = true;
    fetchAdminNews(id)
      .then((n) => alive && setF({ title: n.title, slug: n.slug, summary: n.summary, content: n.content, imageUrl: n.imageUrl, author: n.author, categoryId: String(n.categoryId), status: n.status }))
      .catch(() => alive && setLoadError("خبر بارگذاری نشد"))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [id]);
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const e: Record<string, string> = {};
    if (f.title.trim().length < 3) e.title = "عنوان باید حداقل ۳ حرف باشد";
    if (f.summary.trim().length < 10) e.summary = "خلاصه باید حداقل ۱۰ حرف باشد";
    if (f.content.trim().length < 20) e.content = "متن خبر باید حداقل ۲۰ حرف باشد";
    if (f.author.trim().length < 2) e.author = "نویسنده را وارد کنید";
    if (!f.categoryId) e.categoryId = "دسته‌بندی را انتخاب کنید";
    setErrors(e); setFormError("");
    if (Object.keys(e).length) return;
    const { slug, categoryId, ...rest } = f;
    try {
      await save.mutateAsync({ id: id ?? undefined, body: { ...rest, categoryId: Number(categoryId), ...(slug?.trim() ? { slug: slug.trim() } : {}) } });
      toast("success", id ? "خبر ذخیره شد" : "خبر ایجاد شد");
      onClose();
    } catch (err) {
      if (err instanceof FormError) { setErrors(err.fields); if (!Object.keys(err.fields).length) setFormError(err.message); } else setFormError("ذخیره انجام نشد");
    }
  }

  return (
    <Modal title={id ? "ویرایش خبر" : "خبر جدید"} onClose={onClose}>
      {loading ? <Skeleton className="h-64" /> : loadError ? <p role="alert" className="text-red-700">{loadError}</p> : (
        <form onSubmit={submit} noValidate className="space-y-4">
          <FormField id="n-title" label="عنوان" required error={errors.title}><input id="n-title" className={inputClass(!!errors.title)} value={f.title} onChange={set("title")} /></FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="n-cat" label="دسته‌بندی" required error={errors.categoryId}>
              <select id="n-cat" className={inputClass(!!errors.categoryId)} value={f.categoryId} onChange={set("categoryId")}>
                <option value="">انتخاب کنید</option>
                {(categories ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </FormField>
            <FormField id="n-author" label="نویسنده" required error={errors.author}><input id="n-author" className={inputClass(!!errors.author)} value={f.author} onChange={set("author")} /></FormField>
          </div>
          <FormField id="n-summary" label="خلاصه (در کارت خبر دیده می‌شود)" required error={errors.summary}><textarea id="n-summary" rows={2} className={inputClass(!!errors.summary)} value={f.summary} onChange={set("summary")} /></FormField>
          <FormField id="n-content" label="متن کامل خبر" required error={errors.content}><textarea id="n-content" rows={7} className={inputClass(!!errors.content)} value={f.content} onChange={set("content")} /></FormField>
          <ImageField label="تصویر خبر" value={f.imageUrl} onChange={(imageUrl) => setF({ ...f, imageUrl })} />
          <FormField id="n-slug" label="نشانی صفحه (اختیاری، انگلیسی)" error={errors.slug} hint="اگر خالی بماند خودکار ساخته می‌شود. مثل: end-of-term-party">
            <input id="n-slug" dir="ltr" className={`${inputClass(!!errors.slug)} text-start`} value={f.slug ?? ""} onChange={set("slug")} />
          </FormField>
          <FormField id="n-status" label="وضعیت">
            <select id="n-status" className={inputClass(false)} value={f.status} onChange={set("status")}>
              <option value="DRAFT">پیش‌نویس (در سایت دیده نمی‌شود)</option>
              <option value="PUBLISHED">منتشرشده (در سایت دیده می‌شود)</option>
            </select>
          </FormField>
          {formError && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{formError}</p>}
          <button disabled={save.isPending} className="rounded-xl bg-primary px-7 py-2.5 font-bold text-white hover:bg-primary/90 disabled:opacity-60">{save.isPending ? "در حال ذخیره..." : "ذخیره"}</button>
        </form>
      )}
    </Modal>
  );
}

/** «مدیریت اخبار». Needs MANAGE_NEWS (the server checks it on every request). */
export default function AdminNews() {
  const can = useCan();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<"" | "PUBLISHED" | "DRAFT">("");
  const [search, setSearch] = useState("");
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const { data, isLoading, isError, refetch } = useAdminNews({ page, status, search });
  const save = useSaveNews();
  const del = useDeleteNews();
  const toast = useToast();
  const fail = (err: unknown, fallback: string) => toast("error", err instanceof FormError ? err.message : fallback);

  async function toggle(n: AdminNewsRow) {
    const next = n.status === "PUBLISHED" ? "DRAFT" : "PUBLISHED";
    try { await save.mutateAsync({ id: n.id, body: { status: next } }); toast("success", next === "PUBLISHED" ? "خبر منتشر شد" : "خبر به پیش‌نویس برگشت"); } catch (err) { fail(err, "تغییر وضعیت انجام نشد"); }
  }
  async function remove(n: AdminNewsRow) {
    if (!window.confirm(`خبر «${n.title}» برای همیشه حذف شود؟`)) return;
    try { await del.mutateAsync(n.id); toast("success", "خبر حذف شد"); } catch (err) { fail(err, "حذف انجام نشد"); }
  }

  return (
    <>
      <PanelTitle title="مدیریت اخبار" subtitle={data?.meta ? `${formatNumber(data.meta.total)} خبر` : undefined} action={can("NEWS_CREATE") ? <button onClick={() => setEditing("new")} className="rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white hover:bg-primary/90">+ خبر جدید</button> : undefined} />
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <Chips label="وضعیت" active={status} onChange={(v) => { setStatus(v as typeof status); setPage(1); }} items={[{ value: "", label: "همه" }, { value: "PUBLISHED", label: "منتشرشده" }, { value: "DRAFT", label: "پیش‌نویس" }]} />
        <form onSubmit={(e) => { e.preventDefault(); setSearch(text.trim()); setPage(1); }} className="flex gap-2" role="search">
          <input aria-label="جستجو در اخبار" value={text} onChange={(e) => setText(e.target.value)} placeholder="جستجو در عنوان" className={`${inputClass(false)} md:w-64`} />
          <button className="rounded-xl bg-primary px-5 py-2 text-sm font-bold text-white hover:bg-primary/90">جستجو</button>
        </form>
      </div>
      {isLoading ? <Skeleton className="h-64" /> : isError || !data ? <ErrorState onRetry={() => refetch()} /> : !data.data.length ? <EmptyState>خبری پیدا نشد.</EmptyState> : (
        <>
          <Card className="overflow-x-auto p-0">
            <table className="w-full min-w-[720px]">
              <thead><tr className="border-b border-primary/10"><th className={th}>عنوان</th><th className={th}>دسته</th><th className={th}>وضعیت</th><th className={th}>تاریخ انتشار</th><th className={th}></th></tr></thead>
              <tbody>
                {data.data.map((n) => (
                  <tr key={n.id} className="border-b border-primary/5 last:border-0">
                    <td className={`${td} font-bold`}>{n.title}</td>
                    <td className={td}>{n.category.name}</td>
                    <td className={td}><Badge className={n.status === "PUBLISHED" ? "bg-ok/15 text-emerald-700" : "bg-accent/20 text-accent-dark"}>{n.status === "PUBLISHED" ? "منتشرشده" : "پیش‌نویس"}</Badge></td>
                    <td className={td}>{n.publishedAt ? formatDate(n.publishedAt) : "—"}</td>
                    <td className={`${td} whitespace-nowrap`}>
                      {can("NEWS_EDIT") && <button onClick={() => setEditing(n.id)} className={btn}>ویرایش</button>}
                      {can("NEWS_EDIT") && <button onClick={() => toggle(n)} disabled={save.isPending} className={`${btn} ms-2`}>{n.status === "PUBLISHED" ? "برگشت به پیش‌نویس" : "انتشار"}</button>}
                      {can("NEWS_DELETE") && <button onClick={() => remove(n)} disabled={del.isPending} className="ms-2 rounded-lg px-3 py-1.5 text-xs font-bold text-red-700 ring-1 ring-red-300 hover:bg-red-50 disabled:opacity-50">حذف</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Pagination meta={data.meta} onPage={setPage} />
        </>
      )}
      {editing !== null && <NewsForm id={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
