import { FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import { SubjectBack, SubjectCards, useSubjectParam } from "../../../components/panel/SubjectCards";
import { Badge, Card, PanelTitle } from "../../../components/panel/PanelUi";
import FormField, { inputClass } from "../../../components/ui/FormField";
import JalaliDateSelect from "../../../components/ui/JalaliDateSelect";
import { EmptyState, ErrorState, Skeleton } from "../../../components/ui/States";
import { useToast } from "../../../components/ui/Toast";
import { useCreateTeacherExam, useDeleteTeacherExam, useTeacherClasses, useTeacherExams } from "../../../hooks/usePanelApi";
import { FormError } from "../../../lib/api";
import { formatDate, formatNumber, formatTime } from "../../../lib/format";
import { todayIso } from "../../../lib/jalali";
import { EXAM_KIND_LABEL, EXAM_PHASE_LABEL, EXAM_PHASE_STYLE } from "../../../lib/labels";
import { ExamKind } from "../../../panelTypes";
import ClassPicker from "./ClassPicker";

export default function TeacherExams() {
  const exams = useTeacherExams();
  const classes = useTeacherClasses();
  const create = useCreateTeacherExam();
  const remove = useDeleteTeacherExam();
  const toast = useToast();
  const [subjectParam, setSubjectParam] = useSubjectParam();
  // the subject cards come from the exams the API returned
  const subjectCards = new Map<number, { subjectId: number; name: string; count: number; sheets: number }>();
  for (const e of exams.data ?? []) {
    const c = subjectCards.get(e.subjectId) ?? { subjectId: e.subjectId, name: e.subject, count: 0, sheets: 0 };
    c.count += 1;
    c.sheets += e.submittedCount;
    subjectCards.set(e.subjectId, c);
  }
  const chosen = subjectParam === null ? null : subjectCards.get(subjectParam) ?? null;
  const items = chosen ? (exams.data ?? []).filter((e) => e.subjectId === chosen.subjectId) : [];

  const [pickedClass, setPickedClass] = useState<number | null>(null);
  const [pickedSubject, setPickedSubject] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<ExamKind>("MULTIPLE_CHOICE");
  const [examDate, setExamDate] = useState(todayIso());
  const [startTime, setStart] = useState("08:00");
  const [endTime, setEnd] = useState("09:00");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");

  const cls = classes.data?.find((c) => c.id === pickedClass) ?? classes.data?.[0];
  const subjectId = cls?.subjects.find((s) => s.id === pickedSubject)?.id ?? cls?.subjects[0]?.id ?? null;

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault();
    if (!cls || subjectId === null) return;
    setError("");
    if (title.trim().length < 3) return setError("عنوان آزمون را بنویسید (حداقل ۳ حرف)");
    if (endTime <= startTime) return setError("ساعت پایان باید بعد از ساعت شروع باشد");
    try {
      await create.mutateAsync({ classId: cls.id, subjectId, title: title.trim(), kind, examDate, startTime, endTime, description: description.trim() || null });
      toast("success", kind === "MULTIPLE_CHOICE" ? "آزمون ثبت شد؛ حالا سؤال‌ها را از دکمهٔ «مدیریت» اضافه کنید" : "آزمون ثبت شد");
      setTitle(""); setDescription("");
    } catch (err) { setError(err instanceof FormError ? err.message : "ثبت آزمون انجام نشد"); }
  }

  async function onDelete(id: number) {
    if (!window.confirm("این آزمون با همهٔ سؤال‌ها و پاسخ‌های دانش‌آموزان برای همیشه حذف شود؟")) return;
    try { await remove.mutateAsync(id); toast("success", "آزمون حذف شد"); } catch (err) { toast("error", err instanceof FormError ? err.message : "حذف انجام نشد"); }
  }

  return (
    <>
      <PanelTitle title="آزمون‌ها" subtitle="آزمون تستی یا تشریحی برای کلاس‌ها و درس‌های خودتان بسازید و پاسخ‌ها را ببینید." />
      {classes.data?.length ? (
        <form onSubmit={onSubmit} noValidate className="mb-8 space-y-4 rounded-2xl bg-white p-5 ring-1 ring-primary/10">
          <h2 className="font-extrabold text-primary">آزمون جدید</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="ex-class" label="کلاس"><ClassPicker id="ex-class" classes={classes.data} value={cls?.id ?? null} onChange={(id) => { setPickedClass(id); setPickedSubject(null); }} /></FormField>
            <FormField id="ex-subject" label="درس">
              <select id="ex-subject" value={subjectId ?? ""} onChange={(e) => setPickedSubject(Number(e.target.value))} className={`${inputClass(false)} appearance-none`}>
                {cls?.subjects.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
              </select>
            </FormField>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="ex-title" label="عنوان آزمون" required><input id="ex-title" className={inputClass(false)} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} /></FormField>
            <FormField id="ex-kind" label="نوع آزمون">
              <select id="ex-kind" value={kind} onChange={(e) => setKind(e.target.value as ExamKind)} className={`${inputClass(false)} appearance-none`}>
                <option value="MULTIPLE_CHOICE">تستی (پاسخ آنلاین، تصحیح خودکار)</option>
                <option value="DESCRIPTIVE">تشریحی (دانش‌آموز فایل پاسخ می‌فرستد)</option>
              </select>
            </FormField>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div><span className="mb-1.5 block text-sm font-bold text-primary">تاریخ آزمون</span><JalaliDateSelect label="تاریخ آزمون" value={examDate} onChange={setExamDate} /></div>
            <FormField id="ex-start" label="ساعت شروع" required><input id="ex-start" type="time" dir="ltr" value={startTime} onChange={(e) => setStart(e.target.value)} className={inputClass(false)} /></FormField>
            <FormField id="ex-end" label="ساعت پایان" required><input id="ex-end" type="time" dir="ltr" value={endTime} onChange={(e) => setEnd(e.target.value)} className={inputClass(false)} /></FormField>
          </div>
          <FormField id="ex-desc" label="توضیحات (اختیاری)"><textarea id="ex-desc" rows={2} maxLength={500} className={inputClass(false)} value={description} onChange={(e) => setDescription(e.target.value)} /></FormField>
          <p className="text-xs text-ink/60">دانش‌آموز فقط بین ساعت شروع و پایان (به وقت ایران، بر اساس ساعت سرور) می‌تواند آزمون را ارسال کند.</p>
          {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
          {!cls?.subjects.length ? <p className="text-sm text-red-600">شما در این کلاس درسی تدریس نمی‌کنید.</p> : <button disabled={create.isPending} className="rounded-xl bg-primary px-7 py-3 font-bold text-white hover:bg-primary/90 disabled:opacity-60">{create.isPending ? "در حال ثبت..." : "ثبت آزمون"}</button>}
        </form>
      ) : null}

      <h2 className="mb-3 text-lg font-extrabold text-primary">آزمون‌های شما</h2>
      {exams.isLoading ? <Skeleton className="h-40" /> : exams.isError || !exams.data ? <ErrorState onRetry={() => exams.refetch()} /> : !exams.data.length ? <EmptyState>هنوز آزمونی برای کلاس‌ها یا درس‌های شما ثبت نشده است.</EmptyState> : !chosen ? (
        <SubjectCards
          onSelect={setSubjectParam}
          cards={[...subjectCards.values()].sort((a, b) => a.name.localeCompare(b.name, "fa")).map((c) => ({ id: c.subjectId, name: c.name, lines: [`${formatNumber(c.count)} آزمون`, `${formatNumber(c.sheets)} پاسخ دریافت‌شده`] }))}
        />
      ) : (
        <>
        <SubjectBack name={chosen.name} onBack={() => setSubjectParam(null)} />
        <ul className="space-y-3">
          {items.map((e) => (
            <li key={e.id}>
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-extrabold">{e.title ?? `امتحان ${e.subject}`}</h3>
                    <p className="mt-1 text-sm text-ink/65">{e.subject} — {e.className} — {formatDate(e.examDate)} · <span dir="ltr">{formatTime(e.startTime)} – {formatTime(e.endTime)}</span></p>
                    <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink/65">
                      <Badge className={EXAM_PHASE_STYLE[e.phase]}>{EXAM_PHASE_LABEL[e.phase]}</Badge>
                      {e.kind ? <Badge className="bg-primary-tint text-primary">{EXAM_KIND_LABEL[e.kind]}</Badge> : <span>فقط زمان‌بندی</span>}
                      {e.kind && <span>{formatNumber(e.questionCount)} سؤال</span>}
                      {e.kind && <span>{formatNumber(e.submittedCount)} از {formatNumber(e.studentCount)} دانش‌آموز ارسال کرده‌اند</span>}
                    </p>
                  </div>
                  {e.canManage ? (
                    <div className="flex gap-2">
                      <Link to={String(e.id)} className="rounded-lg px-3 py-1.5 text-xs font-bold text-primary ring-1 ring-primary/30 hover:bg-primary/10">مدیریت</Link>
                      <button onClick={() => onDelete(e.id)} disabled={remove.isPending} className="rounded-lg px-3 py-1.5 text-xs font-bold text-red-600 ring-1 ring-red-300 hover:bg-red-50 disabled:opacity-60">حذف</button>
                    </div>
                  ) : <span className="text-xs text-ink/50">فقط مشاهده</span>}
                </div>
              </Card>
            </li>
          ))}
        </ul>
        </>
      )}
    </>
  );
}
