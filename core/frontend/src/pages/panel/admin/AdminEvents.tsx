import { FormEvent, useState } from "react";
import { useCan } from "../../../auth/AuthContext";
import { Card, PanelTitle } from "../../../components/panel/PanelUi";
import ImageField from "../../../components/panel/ImageField";
import FormField, { inputClass } from "../../../components/ui/FormField";
import JalaliDateSelect from "../../../components/ui/JalaliDateSelect";
import Modal from "../../../components/ui/Modal";
import Pagination from "../../../components/ui/Pagination";
import { EmptyState, ErrorState, Skeleton } from "../../../components/ui/States";
import { useToast } from "../../../components/ui/Toast";
import { useEventCategories } from "../../../hooks/useApi";
import { EventInput, useAdminEvents, useDeleteEvent, useSaveEvent } from "../../../hooks/usePanelApi";
import { FormError } from "../../../lib/api";
import { formatDate, formatNumber, formatTime } from "../../../lib/format";
import { todayIso } from "../../../lib/jalali";
import { EventItem } from "../../../types";

const th = "px-4 py-3 text-start text-xs font-bold text-ink/60";
const td = "px-4 py-3 text-sm";
const btn = "rounded-lg px-3 py-1.5 text-xs font-bold text-primary ring-1 ring-primary/30 hover:bg-primary/10 disabled:opacity-50";

type Form = Omit<EventInput, "categoryId"> & { categoryId: string };

function EventForm({ event, onClose }: { event: EventItem | null; onClose: () => void }) {
  const { data: categories } = useEventCategories();
  const save = useSaveEvent();
  const toast = useToast();
  const [f, setF] = useState<Form>(
    event
      ? { title: event.title, description: event.description, imageUrl: event.imageUrl, eventDate: event.eventDate.slice(0, 10), startTime: event.startTime, location: event.location, categoryId: String(event.category.id) }
      : { title: "", description: "", imageUrl: null, eventDate: todayIso(), startTime: "09:00", location: "", categoryId: "" }
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const e: Record<string, string> = {};
    if (f.title.trim().length < 3) e.title = "عنوان باید حداقل ۳ حرف باشد";
    if (f.description.trim().length < 10) e.description = "توضیحات باید حداقل ۱۰ حرف باشد";
    if (f.location.trim().length < 2) e.location = "مکان را وارد کنید";
    if (!f.startTime) e.startTime = "ساعت را وارد کنید";
    if (!f.categoryId) e.categoryId = "دسته‌بندی را انتخاب کنید";
    setErrors(e); setFormError("");
    if (Object.keys(e).length) return;
    try {
      await save.mutateAsync({ id: event?.id, body: { ...f, categoryId: Number(f.categoryId) } });
      toast("success", event ? "رویداد ذخیره شد" : "رویداد ایجاد شد");
      onClose();
    } catch (err) {
      if (err instanceof FormError) { setErrors(err.fields); if (!Object.keys(err.fields).length) setFormError(err.message); } else setFormError("ذخیره انجام نشد");
    }
  }

  return (
    <Modal title={event ? "ویرایش رویداد" : "رویداد جدید"} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <FormField id="e-title" label="عنوان" required error={errors.title}><input id="e-title" className={inputClass(!!errors.title)} value={f.title} onChange={set("title")} /></FormField>
        <FormField id="e-desc" label="توضیحات" required error={errors.description}><textarea id="e-desc" rows={4} className={inputClass(!!errors.description)} value={f.description} onChange={set("description")} /></FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><p className="mb-1.5 text-sm font-bold text-primary">تاریخ برگزاری</p><JalaliDateSelect label="تاریخ برگزاری" value={f.eventDate} onChange={(eventDate) => setF({ ...f, eventDate })} /></div>
          <FormField id="e-time" label="ساعت شروع" required error={errors.startTime}><input id="e-time" type="time" dir="ltr" className={`${inputClass(!!errors.startTime)} text-start`} value={f.startTime} onChange={set("startTime")} /></FormField>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="e-loc" label="مکان" required error={errors.location}><input id="e-loc" className={inputClass(!!errors.location)} value={f.location} onChange={set("location")} /></FormField>
          <FormField id="e-cat" label="دسته‌بندی" required error={errors.categoryId}>
            <select id="e-cat" className={inputClass(!!errors.categoryId)} value={f.categoryId} onChange={set("categoryId")}>
              <option value="">انتخاب کنید</option>
              {(categories ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </FormField>
        </div>
        <ImageField label="تصویر رویداد" value={f.imageUrl} onChange={(imageUrl) => setF({ ...f, imageUrl })} />
        {formError && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{formError}</p>}
        <button disabled={save.isPending} className="rounded-xl bg-primary px-7 py-2.5 font-bold text-white hover:bg-primary/90 disabled:opacity-60">{save.isPending ? "در حال ذخیره..." : "ذخیره"}</button>
      </form>
    </Modal>
  );
}

/** «مدیریت رویدادها». Needs MANAGE_EVENTS (the server checks it on every request). */
export default function AdminEvents() {
  const can = useCan();
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<EventItem | "new" | null>(null);
  const { data, isLoading, isError, refetch } = useAdminEvents(page);
  const del = useDeleteEvent();
  const toast = useToast();

  async function remove(e: EventItem) {
    if (!window.confirm(`رویداد «${e.title}» برای همیشه حذف شود؟`)) return;
    try { await del.mutateAsync(e.id); toast("success", "رویداد حذف شد"); } catch (err) { toast("error", err instanceof FormError ? err.message : "حذف انجام نشد"); }
  }

  return (
    <>
      <PanelTitle title="مدیریت رویدادها" subtitle={data?.meta ? `${formatNumber(data.meta.total)} رویداد` : undefined} action={can("EVENTS_CREATE") ? <button onClick={() => setEditing("new")} className="rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white hover:bg-primary/90">+ رویداد جدید</button> : undefined} />
      {isLoading ? <Skeleton className="h-64" /> : isError || !data ? <ErrorState onRetry={() => refetch()} /> : !data.data.length ? <EmptyState>رویدادی ثبت نشده است.</EmptyState> : (
        <>
          <Card className="overflow-x-auto p-0">
            <table className="w-full min-w-[680px]">
              <thead><tr className="border-b border-primary/10"><th className={th}>عنوان</th><th className={th}>تاریخ</th><th className={th}>ساعت</th><th className={th}>مکان</th><th className={th}>دسته</th><th className={th}></th></tr></thead>
              <tbody>
                {data.data.map((e) => (
                  <tr key={e.id} className="border-b border-primary/5 last:border-0">
                    <td className={`${td} font-bold`}>{e.title}</td>
                    <td className={td}>{formatDate(e.eventDate)}</td>
                    <td className={td}>{formatTime(e.startTime)}</td>
                    <td className={td}>{e.location}</td>
                    <td className={td}>{e.category.name}</td>
                    <td className={`${td} whitespace-nowrap`}>
                      {can("EVENTS_EDIT") && <button onClick={() => setEditing(e)} className={btn}>ویرایش</button>}
                      {can("EVENTS_DELETE") && <button onClick={() => remove(e)} disabled={del.isPending} className="ms-2 rounded-lg px-3 py-1.5 text-xs font-bold text-red-700 ring-1 ring-red-300 hover:bg-red-50 disabled:opacity-50">حذف</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Pagination meta={data.meta} onPage={setPage} />
        </>
      )}
      {editing !== null && <EventForm event={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
