import { FormEvent, useState } from "react";
import FormField, { inputClass } from "../ui/FormField";
import Modal from "../ui/Modal";
import { EmptyState } from "../ui/States";
import { useToast } from "../ui/Toast";
import { Badge, Card } from "./PanelUi";
import AparatPlayer from "./AparatPlayer";
import { useDeleteVideo, useSaveVideo } from "../../hooks/usePanelApi";
import { FormError } from "../../lib/api";
import { parseAparatInput } from "../../lib/aparat";
import { formatDate } from "../../lib/format";
import { LessonVideo } from "../../panelTypes";

/** Classes with the lessons that may be chosen (teacher: his own; admin: from the video options). */
export interface ClassOption { id: number; name: string; subjects: { id: number; title: string }[] }

/** Create / edit form. `base` is the API address of the role (admin or teacher); the server decides what is allowed. */
export function VideoFormModal({ base, classes, video, onClose }: { base: string; classes: ClassOption[]; video: LessonVideo | null; onClose: () => void }) {
  const toast = useToast();
  const save = useSaveVideo(base);
  const [title, setTitle] = useState(video?.title ?? "");
  const [description, setDescription] = useState(video?.description ?? "");
  const [classId, setClassId] = useState<number>(video?.classId ?? classes[0]?.id ?? 0);
  const cls = classes.find((c) => c.id === classId) ?? classes[0];
  const [subjectId, setSubjectId] = useState<number>(video?.subjectId ?? cls?.subjects[0]?.id ?? 0);
  const subjectOk = cls?.subjects.some((s) => s.id === subjectId);
  const effectiveSubject = subjectOk ? subjectId : cls?.subjects[0]?.id ?? 0;
  const [aparat, setAparat] = useState(""); // never pre-filled: only the id is stored; leave empty on edit to keep the current video
  const [published, setPublished] = useState(video?.isPublished ?? true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (title.trim().length < 3) errs.title = "عنوان باید حداقل ۳ حرف باشد";
    if (!cls) errs.classId = "کلاس را انتخاب کنید";
    if (cls && !effectiveSubject) errs.subjectId = "درسی برای این کلاس تعریف نشده است";
    if (!video || aparat.trim()) {
      const p = parseAparatInput(aparat);
      if (!p.ok) errs.aparat = p.error;
    }
    setErrors(errs); setFormError(null);
    if (Object.keys(errs).length) return;
    const body = { title: title.trim(), description: description.trim() || null, classId: cls!.id, subjectId: effectiveSubject, isPublished: published, ...(aparat.trim() ? { aparat: aparat.trim() } : {}) };
    try {
      await save.mutateAsync({ id: video?.id, body });
      toast("success", video ? "فیلم ذخیره شد" : published ? "فیلم ثبت و منتشر شد" : "فیلم ثبت شد (منتشر نشده)");
      onClose();
    } catch (err) {
      setFormError(err instanceof FormError || err instanceof Error ? err.message : "ذخیره انجام نشد");
    }
  }

  return (
    <Modal title={video ? "ویرایش فیلم" : "ثبت فیلم جدید"} onClose={onClose}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormField id="vl-title" label="عنوان فیلم" required error={errors.title}>
          <input id="vl-title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} className={inputClass(!!errors.title)} />
        </FormField>
        <FormField id="vl-desc" label="توضیحات">
          <textarea id="vl-desc" rows={3} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass(false)} />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="vl-class" label="کلاس" required error={errors.classId}>
            <select id="vl-class" value={cls?.id ?? ""} onChange={(e) => setClassId(Number(e.target.value))} className={`${inputClass(!!errors.classId)} appearance-none`}>
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </FormField>
          <FormField id="vl-subject" label="درس" required error={errors.subjectId}>
            <select id="vl-subject" value={effectiveSubject || ""} onChange={(e) => setSubjectId(Number(e.target.value))} className={`${inputClass(!!errors.subjectId)} appearance-none`}>
              {cls?.subjects.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
            </select>
          </FormField>
        </div>
        <FormField id="vl-aparat" label="لینک فیلم آپارات یا کد جاسازی (Embed) رسمی" required={!video} error={errors.aparat}
          hint={video ? "برای نگه‌داشتن فیلم فعلی خالی بگذارید؛ برای تعویض، لینک یا کد جدید را بچسبانید." : "ابتدا فیلم را خودتان در آپارات بارگذاری کنید؛ سپس لینک آن (aparat.com/v/...) یا کد iframe را اینجا بچسبانید."}>
          <textarea id="vl-aparat" rows={3} dir="ltr" value={aparat} onChange={(e) => setAparat(e.target.value)} placeholder="https://www.aparat.com/v/xxxxx" className={inputClass(!!errors.aparat)} />
        </FormField>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={published} onChange={(e) => setPublished(e.target.checked)} className="h-4 w-4" />
          منتشر شود (دانش‌آموزان کلاس بلافاصله ببینند)
        </label>
        {formError && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{formError}</p>}
        <div className="flex gap-3">
          <button type="submit" disabled={save.isPending} className="rounded-xl bg-primary px-6 py-3 text-sm font-bold text-white hover:bg-primary/90 disabled:opacity-60">
            {save.isPending ? "در حال ذخیره…" : video ? "ذخیرهٔ تغییرات" : published ? "ثبت و انتشار" : "ثبت"}
          </button>
          <button type="button" onClick={onClose} className="rounded-xl px-5 py-3 text-sm font-bold text-primary ring-1 ring-primary/20">انصراف</button>
        </div>
      </form>
    </Modal>
  );
}

/** The list of videos with the actions (watch / edit / publish-hide / delete). Used by the admin and the teacher pages. */
export function VideoManageList({ base, videos, classes, showTeacher, canEdit = true, canDelete = true, emptyText = "فیلمی ثبت نشده است." }: { emptyText?: string; base: string; videos: LessonVideo[]; classes: ClassOption[]; showTeacher: boolean; canEdit?: boolean; canDelete?: boolean }) {
  const toast = useToast();
  const save = useSaveVideo(base);
  const remove = useDeleteVideo(base);
  const [editing, setEditing] = useState<LessonVideo | null>(null);
  const [watching, setWatching] = useState<LessonVideo | null>(null);

  async function toggle(v: LessonVideo) {
    try { await save.mutateAsync({ id: v.id, body: { isPublished: !v.isPublished } }); toast("success", v.isPublished ? "فیلم از دید دانش‌آموزان پنهان شد" : "فیلم منتشر شد"); }
    catch (err) { toast("error", err instanceof Error ? err.message : "انجام نشد"); }
  }
  async function del(v: LessonVideo) {
    if (!window.confirm(`فیلم «${v.title}» از کتابخانهٔ مدرسه حذف شود؟ (فایل فیلم در آپارات باقی می‌ماند)`)) return;
    try { await remove.mutateAsync(v.id); toast("success", "فیلم حذف شد"); } catch (err) { toast("error", err instanceof Error ? err.message : "حذف انجام نشد"); }
  }

  if (!videos.length) return <EmptyState>{emptyText}</EmptyState>;
  const btn = "rounded-lg px-3 py-1.5 text-xs font-bold ring-1 ring-primary/20 text-primary hover:bg-primary/5";
  return (
    <>
      <ul className="space-y-3">
        {videos.map((v) => (
          <li key={v.id}>
            <Card className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="break-words font-bold text-primary">{v.title}</h3>
                  <Badge className={v.isPublished ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}>{v.isPublished ? "منتشرشده" : "منتشر نشده"}</Badge>
                </div>
                <p className="mt-1 text-xs text-ink/65">{v.className} · {v.subjectTitle}{showTeacher && ` · ${v.teacherName ?? "بدون معلم"}`} · {formatDate(v.createdAt)}</p>
                {v.description && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-ink/80">{v.description}</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btn} onClick={() => setWatching(v)}>مشاهده</button>
                {canEdit && <button type="button" className={btn} onClick={() => setEditing(v)}>ویرایش</button>}
                {canEdit && <button type="button" className={btn} disabled={save.isPending} onClick={() => toggle(v)}>{v.isPublished ? "پنهان کردن" : "انتشار"}</button>}
                {canDelete && <button type="button" className="rounded-lg px-3 py-1.5 text-xs font-bold text-red-700 ring-1 ring-red-200 hover:bg-red-50" onClick={() => del(v)}>حذف</button>}
              </div>
            </Card>
          </li>
        ))}
      </ul>
      {editing && <VideoFormModal base={base} classes={classes} video={editing} onClose={() => setEditing(null)} />}
      {watching && <Modal title={watching.title} onClose={() => setWatching(null)}><AparatPlayer hash={watching.aparatHash} title={watching.title} autoLoad /></Modal>}
    </>
  );
}
