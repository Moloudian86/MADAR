import { FormEvent, useState } from "react";
import FormField, { inputClass } from "../../../components/ui/FormField";
import JalaliDateSelect from "../../../components/ui/JalaliDateSelect";
import { EmptyState, ErrorState, Skeleton } from "../../../components/ui/States";
import { useToast } from "../../../components/ui/Toast";
import { SubjectBack, SubjectCards, useSubjectParam } from "../../../components/panel/SubjectCards";
import Modal from "../../../components/ui/Modal";
import { Badge, Card, PanelTitle } from "../../../components/panel/PanelUi";
import { useCreateHomework, useDeleteHomework, useHomeworkAttachment, useHomeworkSubmissions, useTeacherClasses, useTeacherHomeworks, useUpdateHomework } from "../../../hooks/usePanelApi";
import { FormError } from "../../../lib/api";
import { formatDate, formatNumber } from "../../../lib/format";
import { SUBMISSION_LABEL, SUBMISSION_STYLE } from "../../../lib/labels";
import { TeacherHomework as HomeworkRow } from "../../../panelTypes";
import { todayIso } from "../../../lib/jalali";
import ClassPicker from "./ClassPicker";

const FILE_ACCEPT = "application/pdf,image/jpeg,image/png,image/webp";
const MAX_FILE = 10 * 1024 * 1024;
const smallBtn = "rounded-lg px-3 py-1.5 text-xs font-bold ring-1 ring-primary/30 text-primary hover:bg-primary/10 disabled:opacity-60";

/** Edit one homework: text, deadline and the attachment (private file: PDF or picture, up to 10 MB). */
function EditModal({ hw, onClose }: { hw: HomeworkRow; onClose: () => void }) {
  const update = useUpdateHomework();
  const attach = useHomeworkAttachment();
  const toast = useToast();
  const [title, setTitle] = useState(hw.title);
  const [description, setDescription] = useState(hw.description ?? "");
  const [dueDate, setDueDate] = useState(hw.dueDate.slice(0, 10));
  const [needs, setNeeds] = useState(hw.requiresSubmission);
  const [error, setError] = useState("");

  async function save(ev: FormEvent) {
    ev.preventDefault();
    setError("");
    if (title.trim().length < 3) return setError("عنوان باید حداقل ۳ حرف باشد");
    try {
      await update.mutateAsync({ id: hw.id, body: { title: title.trim(), description: description.trim() || null, dueDate, requiresSubmission: needs } });
      toast("success", "تکلیف ذخیره شد");
      onClose();
    } catch (err) { setError(err instanceof FormError ? err.message : "ذخیره انجام نشد"); }
  }
  async function changeFile(file: File | null) {
    setError("");
    if (file && file.size > MAX_FILE) return setError("حجم فایل نباید بیشتر از ۱۰ مگابایت باشد");
    try { await attach.mutateAsync({ id: hw.id, file }); toast("success", file ? "فایل پیوست ذخیره شد" : "فایل پیوست حذف شد"); } catch (err) { setError(err instanceof FormError ? err.message : "انجام نشد"); }
  }

  return (
    <Modal title="ویرایش تکلیف" onClose={onClose}>
      <form onSubmit={save} noValidate className="space-y-4">
        <p className="text-xs text-ink/60">{hw.className} — {hw.subject} (کلاس و درس قابل تغییر نیستند)</p>
        <FormField id="ehw-title" label="عنوان" required><input id="ehw-title" className={inputClass(false)} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} /></FormField>
        <FormField id="ehw-desc" label="توضیحات"><textarea id="ehw-desc" rows={3} maxLength={2000} className={inputClass(false)} value={description} onChange={(e) => setDescription(e.target.value)} /></FormField>
        <div className="max-w-xs"><span className="mb-1.5 block text-sm font-bold text-primary">مهلت تحویل</span><JalaliDateSelect label="مهلت تحویل" value={dueDate} onChange={setDueDate} /></div>
        <label className="flex items-center gap-2 text-sm font-bold text-primary"><input type="checkbox" checked={needs} onChange={(e) => setNeeds(e.target.checked)} />نیاز به ارسال پاسخ دارد</label>
        <div className="rounded-xl bg-primary-tint/50 p-3">
          <p className="mb-2 text-sm font-bold text-primary">فایل پیوست</p>
          {hw.hasAttachment && (
            <p className="mb-2 flex flex-wrap items-center gap-3 text-sm">
              <a href={`/api/v1/panel/teacher/homeworks/${hw.id}/attachment`} target="_blank" rel="noreferrer" className="font-bold text-primary underline">📎 {hw.attachmentName}</a>
              <button type="button" disabled={attach.isPending} onClick={() => changeFile(null)} className="text-xs text-red-600 hover:underline">حذف فایل</button>
            </p>
          )}
          <input type="file" aria-label="انتخاب فایل پیوست" accept={FILE_ACCEPT} disabled={attach.isPending} onChange={(e) => { const f = e.target.files?.[0]; if (f) void changeFile(f); e.target.value = ""; }} className="text-xs" />
          <p className="mt-1 text-xs text-ink/55">{attach.isPending ? "در حال آپلود..." : "PDF، JPG، PNG یا WebP — حداکثر ۱۰ مگابایت. فایل جدید جایگزین فایل قبلی می‌شود."}</p>
        </div>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl px-5 py-2.5 text-sm font-bold ring-1 ring-primary/20">بستن</button>
          <button disabled={update.isPending} className="rounded-xl bg-primary px-6 py-2.5 text-sm font-bold text-white hover:bg-primary/90 disabled:opacity-60">{update.isPending ? "در حال ذخیره…" : "ذخیره"}</button>
        </div>
      </form>
    </Modal>
  );
}

/** The students of the class with their state, and the files they sent. */
function SubmissionsModal({ hw, onClose }: { hw: HomeworkRow; onClose: () => void }) {
  const { data, isLoading, isError, refetch } = useHomeworkSubmissions(hw.id);
  return (
    <Modal title={`پاسخ‌ها — ${hw.title}`} onClose={onClose}>
      {isLoading ? <Skeleton className="h-40" /> : isError || !data ? <ErrorState onRetry={() => refetch()} /> : !data.students.length ? <EmptyState>در این کلاس دانش‌آموزی نیست.</EmptyState> : (
        <ul className="divide-y divide-primary/10 rounded-2xl ring-1 ring-primary/10">
          {data.students.map((s) => (
            <li key={s.studentId} className="space-y-1 px-4 py-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold">{s.firstName} {s.lastName}</span>
                <Badge className={SUBMISSION_STYLE[s.status]}>{SUBMISSION_LABEL[s.status]}</Badge>
              </div>
              {s.submittedAt && <p className="text-xs text-ink/60">زمان ارسال: {formatDate(s.submittedAt)}</p>}
              {s.note && <p className="whitespace-pre-line text-ink/80">{s.note}</p>}
              {s.hasFile && <a href={`/api/v1/panel/teacher/homeworks/${hw.id}/submissions/${s.studentId}/file`} target="_blank" rel="noreferrer" className="text-xs font-bold text-primary underline">📎 {s.fileName}</a>}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

export default function TeacherHomework() {
  const classes = useTeacherClasses();
  const list = useTeacherHomeworks();
  const create = useCreateHomework();
  const remove = useDeleteHomework();
  const update = useUpdateHomework();
  const attach = useHomeworkAttachment();
  const [file, setFile] = useState<File | null>(null);
  const [editing, setEditing] = useState<HomeworkRow | null>(null);
  const [viewing, setViewing] = useState<HomeworkRow | null>(null);
  const toast = useToast();
  const [subjectParam, setSubjectParam] = useSubjectParam();
  // the subject cards come from the homework the API returned (nothing is typed in here)
  const subjectCards = new Map<number, { subjectId: number; name: string; count: number; answers: number }>();
  for (const h of list.data ?? []) {
    const c = subjectCards.get(h.subjectId) ?? { subjectId: h.subjectId, name: h.subject, count: 0, answers: 0 };
    c.count += 1;
    c.answers += h.submittedCount + h.lateCount;
    subjectCards.set(h.subjectId, c);
  }
  const chosen = subjectParam === null ? null : subjectCards.get(subjectParam) ?? null;
  const items = chosen ? (list.data ?? []).filter((h) => h.subjectId === chosen.subjectId) : [];

  const [pickedClass, setPickedClass] = useState<number | null>(null);
  const [pickedSubject, setPickedSubject] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [dueDate, setDueDate] = useState(todayIso());
  const [needsAnswer, setNeedsAnswer] = useState(true);
  const [error, setError] = useState("");

  const cls = classes.data?.find((c) => c.id === pickedClass) ?? classes.data?.[0];
  const subjectId = cls?.subjects.find((s) => s.id === pickedSubject)?.id ?? cls?.subjects[0]?.id ?? null;

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault();
    if (!cls || subjectId === null) return;
    if (title.trim().length < 3) return setError("عنوان تکلیف را بنویسید (حداقل ۳ حرف)");
    setError("");
    try {
      if (file && file.size > MAX_FILE) return setError("حجم فایل نباید بیشتر از ۱۰ مگابایت باشد");
      const created = await create.mutateAsync({ classId: cls.id, subjectId, title: title.trim(), description: description.trim() || undefined, dueDate, requiresSubmission: needsAnswer });
      let attachFailed = false;
      if (file) { try { await attach.mutateAsync({ id: created.data.id, file }); } catch { attachFailed = true; } }
      if (attachFailed) toast("error", "تکلیف ثبت شد ولی فایل پیوست ذخیره نشد؛ از دکمهٔ «ویرایش» دوباره آپلود کنید");
      else toast("success", "تکلیف ثبت شد");
      setTitle(""); setDescription(""); setFile(null);
    } catch (err) {
      toast("error", err instanceof FormError ? err.message : "ثبت تکلیف انجام نشد");
    }
  }

  async function onToggle(h: HomeworkRow) {
    try { await update.mutateAsync({ id: h.id, body: { isActive: !h.isActive } }); toast("success", h.isActive ? "تکلیف غیرفعال شد (دانش‌آموزان آن را نمی‌بینند)" : "تکلیف فعال شد"); } catch (err) { toast("error", err instanceof FormError ? err.message : "انجام نشد"); }
  }

  async function onDelete(id: number) {
    if (!window.confirm("این تکلیف با همهٔ پاسخ‌ها و فایل‌های آن برای همیشه حذف شود؟ (برای پنهان کردن موقت، «غیرفعال کردن» را بزنید)")) return;
    try { await remove.mutateAsync(id); toast("success", "تکلیف حذف شد"); } catch (err) { toast("error", err instanceof FormError ? err.message : "حذف انجام نشد"); }
  }

  if (classes.isLoading) return <Skeleton className="h-64" />;
  if (classes.isError) return <ErrorState onRetry={() => classes.refetch()} />;
  if (!classes.data?.length) return <EmptyState>هنوز کلاسی به شما اختصاص داده نشده است.</EmptyState>;

  return (
    <>
      <PanelTitle title="تکالیف" subtitle="تکلیف جدید برای کلاس بفرستید؛ دانش‌آموزان و والدین آن را در پنل خود می‌بینند." />
      <form onSubmit={onSubmit} noValidate className="mb-8 space-y-4 rounded-2xl bg-white p-5 ring-1 ring-primary/10">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="hw-class" label="کلاس"><ClassPicker id="hw-class" classes={classes.data} value={cls?.id ?? null} onChange={(id) => { setPickedClass(id); setPickedSubject(null); }} /></FormField>
          <FormField id="hw-subject" label="درس">
            <select id="hw-subject" value={subjectId ?? ""} onChange={(e) => setPickedSubject(Number(e.target.value))} className={`${inputClass(false)} appearance-none`}>
              {cls?.subjects.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
            </select>
          </FormField>
        </div>
        <FormField id="hw-title" label="عنوان تکلیف" required error={error}><input id="hw-title" className={inputClass(!!error)} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} /></FormField>
        <FormField id="hw-desc" label="توضیحات (اختیاری)"><textarea id="hw-desc" rows={3} maxLength={2000} className={inputClass(false)} value={description} onChange={(e) => setDescription(e.target.value)} /></FormField>
        <div className="max-w-xs"><span className="mb-1.5 block text-sm font-bold text-primary">مهلت تحویل</span><JalaliDateSelect label="مهلت تحویل" value={dueDate} onChange={setDueDate} /></div>
        <fieldset>
          <legend className="mb-1.5 text-sm font-bold text-primary">آیا این تکلیف نیاز به ارسال پاسخ دارد؟</legend>
          <div className="flex gap-6 text-sm">
            <label className="flex items-center gap-2"><input type="radio" name="hw-needs" checked={needsAnswer} onChange={() => setNeedsAnswer(true)} />بله</label>
            <label className="flex items-center gap-2"><input type="radio" name="hw-needs" checked={!needsAnswer} onChange={() => setNeedsAnswer(false)} />خیر (فقط مطالعه / انجام در کلاس)</label>
          </div>
        </fieldset>
        <FormField id="hw-file" label="فایل پیوست (اختیاری)" hint="PDF یا تصویر، حداکثر ۱۰ مگابایت"><input id="hw-file" key={String(file)} type="file" accept={FILE_ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)} className={inputClass(false)} /></FormField>
        {!cls?.subjects.length ? <p className="text-sm text-red-600">شما در این کلاس درسی تدریس نمی‌کنید.</p> : (
          <button type="submit" disabled={create.isPending || attach.isPending} className="rounded-xl bg-primary px-7 py-3 font-bold text-white hover:bg-primary/90 disabled:opacity-60">{create.isPending ? "در حال ثبت..." : "ثبت تکلیف"}</button>
        )}
      </form>

      <h2 className="mb-3 text-lg font-extrabold text-primary">تکالیف ثبت‌شده</h2>
      {list.isLoading ? <Skeleton className="h-32" /> : list.isError ? <ErrorState onRetry={() => list.refetch()} /> : !list.data?.length ? <EmptyState>هنوز تکلیفی ثبت نکرده‌اید.</EmptyState> : !chosen ? (
        <SubjectCards
          onSelect={setSubjectParam}
          cards={[...subjectCards.values()].sort((a, b) => a.name.localeCompare(b.name, "fa")).map((c) => ({ id: c.subjectId, name: c.name, lines: [`${formatNumber(c.count)} تکلیف`, `${formatNumber(c.answers)} پاسخ دریافت‌شده`] }))}
        />
      ) : (
        <>
        <SubjectBack name={chosen.name} onBack={() => setSubjectParam(null)} />
        <ul className="space-y-3">
          {items.map((h) => (
            <li key={h.id}>
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-extrabold">{h.title} {!h.isActive && <Badge className="ms-2 bg-ink/10 text-ink/70">غیرفعال</Badge>}</h3>
                    <p className="mt-1 text-sm text-ink/65">{h.className} — {h.subject} — مهلت: {formatDate(h.dueDate)}</p>
                    <p className="mt-1 text-xs text-ink/60">{h.requiresSubmission ? <>{formatNumber(h.submittedCount + h.lateCount)} از {formatNumber(h.studentCount)} دانش‌آموز تحویل داده‌اند{h.lateCount > 0 && ` (${formatNumber(h.lateCount)} دیر)`}</> : "نیاز به ارسال پاسخ ندارد"}{h.hasAttachment && ` · 📎 ${h.attachmentName}`}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => setViewing(h)} className={smallBtn}>پاسخ‌ها</button>
                    <button onClick={() => setEditing(h)} className={smallBtn}>ویرایش</button>
                    <button onClick={() => onToggle(h)} disabled={update.isPending} className={smallBtn}>{h.isActive ? "غیرفعال کردن" : "فعال کردن"}</button>
                    <button onClick={() => onDelete(h.id)} disabled={remove.isPending} className="rounded-lg px-3 py-1.5 text-xs font-bold text-red-600 ring-1 ring-red-300 hover:bg-red-50 disabled:opacity-60">حذف</button>
                  </div>
                </div>
                {h.description && <p className="mt-2 text-sm leading-7 text-ink/80">{h.description}</p>}
              </Card>
            </li>
          ))}
        </ul>
        </>
      )}
      {editing && <EditModal hw={editing} onClose={() => setEditing(null)} />}
      {viewing && <SubmissionsModal hw={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}
