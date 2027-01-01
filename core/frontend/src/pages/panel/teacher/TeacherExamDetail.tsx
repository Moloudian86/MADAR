import { FormEvent, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Badge, Card, PanelTitle } from "../../../components/panel/PanelUi";
import FormField, { inputClass } from "../../../components/ui/FormField";
import JalaliDateSelect from "../../../components/ui/JalaliDateSelect";
import Modal from "../../../components/ui/Modal";
import { EmptyState, ErrorState, Skeleton } from "../../../components/ui/States";
import { useToast } from "../../../components/ui/Toast";
import { useDeleteQuestion, useExamSheets, useExamStudentResult, useReorderQuestions, useSaveQuestion, useTeacherExamDetail, useUpdateTeacherExam } from "../../../hooks/usePanelApi";
import { FormError } from "../../../lib/api";
import { formatDate, formatNumber, formatTime } from "../../../lib/format";
import { EXAM_KIND_LABEL, EXAM_PHASE_LABEL, EXAM_PHASE_STYLE } from "../../../lib/labels";
import { ExamRow, TeacherQuestion } from "../../../panelTypes";

const smallBtn = "rounded-lg px-3 py-1.5 text-xs font-bold ring-1 ring-primary/30 text-primary hover:bg-primary/10 disabled:opacity-60";

function EditExamModal({ exam, onClose }: { exam: ExamRow; onClose: () => void }) {
  const update = useUpdateTeacherExam();
  const toast = useToast();
  const [title, setTitle] = useState(exam.title ?? "");
  const [examDate, setDate] = useState(exam.examDate.slice(0, 10));
  const [startTime, setStart] = useState(exam.startTime);
  const [endTime, setEnd] = useState(exam.endTime);
  const [description, setDescription] = useState(exam.description ?? "");
  const [error, setError] = useState("");
  async function save(ev: FormEvent) {
    ev.preventDefault();
    setError("");
    if (title.trim().length < 3) return setError("عنوان باید حداقل ۳ حرف باشد");
    if (endTime <= startTime) return setError("ساعت پایان باید بعد از ساعت شروع باشد");
    try { await update.mutateAsync({ id: exam.id, body: { title: title.trim(), examDate, startTime, endTime, description: description.trim() || null } }); toast("success", "آزمون ذخیره شد"); onClose(); } catch (err) { setError(err instanceof FormError ? err.message : "ذخیره انجام نشد"); }
  }
  return (
    <Modal title="ویرایش آزمون" onClose={onClose}>
      <form onSubmit={save} noValidate className="space-y-4">
        <p className="text-xs text-ink/60">{exam.className} — {exam.subject} (کلاس، درس و نوع آزمون در اینجا تغییر نمی‌کنند)</p>
        <FormField id="ee-title" label="عنوان" required><input id="ee-title" className={inputClass(false)} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} /></FormField>
        <div className="max-w-xs"><span className="mb-1.5 block text-sm font-bold text-primary">تاریخ</span><JalaliDateSelect label="تاریخ آزمون" value={examDate} onChange={setDate} /></div>
        <div className="grid grid-cols-2 gap-4">
          <FormField id="ee-start" label="ساعت شروع"><input id="ee-start" type="time" dir="ltr" value={startTime} onChange={(e) => setStart(e.target.value)} className={inputClass(false)} /></FormField>
          <FormField id="ee-end" label="ساعت پایان"><input id="ee-end" type="time" dir="ltr" value={endTime} onChange={(e) => setEnd(e.target.value)} className={inputClass(false)} /></FormField>
        </div>
        <FormField id="ee-desc" label="توضیحات"><textarea id="ee-desc" rows={2} maxLength={500} className={inputClass(false)} value={description} onChange={(e) => setDescription(e.target.value)} /></FormField>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl px-5 py-2.5 text-sm font-bold ring-1 ring-primary/20">بستن</button>
          <button disabled={update.isPending} className="rounded-xl bg-primary px-6 py-2.5 text-sm font-bold text-white hover:bg-primary/90 disabled:opacity-60">ذخیره</button>
        </div>
      </form>
    </Modal>
  );
}

/** Add / edit one question: text, 2 to 6 options and the ONE correct option. */
function QuestionModal({ examId, kind, question, onClose }: { examId: number; kind: "MULTIPLE_CHOICE" | "DESCRIPTIVE"; question: TeacherQuestion | null; onClose: () => void }) {
  const descriptive = kind === "DESCRIPTIVE";
  const save = useSaveQuestion();
  const toast = useToast();
  const [text, setText] = useState(question?.text ?? "");
  const [options, setOptions] = useState<string[]>(question ? question.options.map((o) => o.text) : ["", "", "", ""]);
  const [correct, setCorrect] = useState(question ? Math.max(0, question.options.findIndex((o) => o.isCorrect)) : 0);
  const [error, setError] = useState("");

  const setOpt = (i: number, v: string) => setOptions((o) => o.map((x, j) => (j === i ? v : x)));
  function removeOpt(i: number) {
    setOptions((o) => o.filter((_, j) => j !== i));
    setCorrect((c) => (c === i ? 0 : c > i ? c - 1 : c));
  }
  async function onSave(ev: FormEvent) {
    ev.preventDefault();
    setError("");
    if (!text.trim()) return setError("متن سؤال را وارد کنید");
    if (descriptive) {
      try {
        await save.mutateAsync({ examId, questionId: question?.id, body: { text: text.trim() } }); // a descriptive question is only its text
        toast("success", "سؤال ذخیره شد");
        onClose();
      } catch (err) { setError(err instanceof FormError ? err.message : "ذخیره انجام نشد"); }
      return;
    }
    const clean = options.map((o) => o.trim());
    if (clean.some((o) => !o)) return setError("متن همهٔ گزینه‌ها را وارد کنید (یا گزینهٔ خالی را حذف کنید)");
    if (clean.length < 2) return setError("هر سؤال حداقل ۲ گزینه لازم دارد");
    try {
      await save.mutateAsync({ examId, questionId: question?.id, body: { text: text.trim(), options: clean, correctIndex: correct } });
      toast("success", "سؤال ذخیره شد");
      onClose();
    } catch (err) { setError(err instanceof FormError ? err.message : "ذخیره انجام نشد"); }
  }
  return (
    <Modal title={question ? "ویرایش سؤال" : "سؤال جدید"} onClose={onClose}>
      <form onSubmit={onSave} noValidate className="space-y-4">
        <FormField id="q-text" label="متن سؤال" required><textarea id="q-text" rows={2} maxLength={1000} className={inputClass(false)} value={text} onChange={(e) => setText(e.target.value)} /></FormField>
        {!descriptive && <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-bold text-primary">گزینه‌ها (گزینهٔ صحیح را با دایره علامت بزنید)</legend>
          {options.map((o, i) => (
            <div key={i} className="flex items-center gap-2">
              <input type="radio" name="correct" aria-label={`گزینهٔ ${i + 1} صحیح است`} checked={correct === i} onChange={() => setCorrect(i)} />
              <input aria-label={`متن گزینهٔ ${i + 1}`} className={inputClass(false)} value={o} maxLength={500} onChange={(e) => setOpt(i, e.target.value)} />
              {options.length > 2 && <button type="button" onClick={() => removeOpt(i)} aria-label={`حذف گزینهٔ ${i + 1}`} className="text-red-600">✕</button>}
            </div>
          ))}
          {options.length < 6 && <button type="button" onClick={() => setOptions((o) => [...o, ""])} className="text-sm font-bold text-primary hover:underline">+ افزودن گزینه</button>}
        </fieldset>}
        {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl px-5 py-2.5 text-sm font-bold ring-1 ring-primary/20">بستن</button>
          <button disabled={save.isPending} className="rounded-xl bg-primary px-6 py-2.5 text-sm font-bold text-white hover:bg-primary/90 disabled:opacity-60">ذخیره</button>
        </div>
      </form>
    </Modal>
  );
}

function StudentResultModal({ examId, student, onClose }: { examId: number; student: { id: number; name: string }; onClose: () => void }) {
  const { data, isLoading, isError, refetch } = useExamStudentResult(examId, student.id);
  return (
    <Modal title={`پاسخ‌های ${student.name}`} onClose={onClose}>
      {isLoading ? <Skeleton className="h-40" /> : isError || !data ? <ErrorState onRetry={() => refetch()} /> : (
        <ol className="space-y-3 text-sm">
          {data.questions.map((q, i) => (
            <li key={q.id} className="rounded-xl bg-primary-tint/50 p-3">
              <p className="font-bold">{formatNumber(i + 1)}. {q.text}</p>
              <p className="mt-1">پاسخ: <b>{q.options.find((o) => o.id === q.selectedOptionId)?.text ?? "بدون پاسخ"}</b> {q.isCorrect === null ? "⚪" : q.isCorrect ? "✅" : "❌"}</p>
              {q.isCorrect !== true && <p className="text-xs text-ink/70">پاسخ صحیح: {q.options.find((o) => o.id === q.correctOptionId)?.text}</p>}
            </li>
          ))}
        </ol>
      )}
    </Modal>
  );
}

export default function TeacherExamDetail() {
  const { id } = useParams();
  const examId = Number(id);
  const detail = useTeacherExamDetail(Number.isInteger(examId) ? examId : null);
  const sheets = useExamSheets(Number.isInteger(examId) ? examId : null);
  const del = useDeleteQuestion();
  const reorder = useReorderQuestions();
  const toast = useToast();
  const [editingExam, setEditingExam] = useState(false);
  const [question, setQuestion] = useState<TeacherQuestion | "new" | null>(null);
  const [viewing, setViewing] = useState<{ id: number; name: string } | null>(null);

  const back = <Link to=".." relative="path" className="text-sm font-bold text-primary hover:underline">بازگشت به آزمون‌ها</Link>;
  if (detail.isLoading) return <Skeleton className="h-64" />;
  if (detail.isError || !detail.data) return <><PanelTitle title="آزمون" action={back} /><ErrorState message={(detail.error as Error | null)?.message} onRetry={() => detail.refetch()} /></>;
  const { exam, questions } = detail.data;
  const locked = (sheets.data?.students ?? []).some((s) => s.submitted); // after the first sheet the questions cannot change
  const fail = (err: unknown) => toast("error", err instanceof FormError ? err.message : "انجام نشد");

  async function move(i: number, dir: -1 | 1) {
    const ids = questions.map((q) => q.id);
    [ids[i], ids[i + dir]] = [ids[i + dir], ids[i]];
    try { await reorder.mutateAsync({ examId: exam.id, ids }); } catch (err) { fail(err); }
  }
  async function onDelete(q: TeacherQuestion) {
    if (!window.confirm("این سؤال حذف شود؟")) return;
    try { await del.mutateAsync({ examId: exam.id, questionId: q.id }); toast("success", "سؤال حذف شد"); } catch (err) { fail(err); }
  }

  return (
    <>
      <PanelTitle title={exam.title ?? `امتحان ${exam.subject}`} subtitle={`${exam.subject} — ${exam.className}`} action={back} />
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <Badge className={EXAM_PHASE_STYLE[exam.phase]}>{EXAM_PHASE_LABEL[exam.phase]}</Badge>
            {exam.kind && <Badge className="bg-primary-tint text-primary">آزمون {EXAM_KIND_LABEL[exam.kind]}</Badge>}
            <span>{formatDate(exam.examDate)} · <span dir="ltr">{formatTime(exam.startTime)} – {formatTime(exam.endTime)}</span></span>
          </div>
          <button onClick={() => setEditingExam(true)} className={smallBtn}>ویرایش آزمون</button>
        </div>
        {exam.description && <p className="mt-3 text-sm text-ink/80">{exam.description}</p>}
      </Card>

      {exam.kind !== null && (
        <section className="mt-6" aria-label="سؤال‌ها">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-extrabold text-primary">سؤال‌ها ({formatNumber(questions.length)})</h2>
            {!locked && <button onClick={() => setQuestion("new")} className="rounded-xl bg-primary px-5 py-2 text-sm font-bold text-white hover:bg-primary/90">+ سؤال جدید</button>}
          </div>
          {locked && <p className="mb-3 rounded-xl bg-accent/15 px-4 py-2 text-sm text-accent-dark">بعضی دانش‌آموزان آزمون را ارسال کرده‌اند؛ سؤال‌ها دیگر قابل تغییر نیستند.</p>}
          {!questions.length ? <EmptyState>هنوز سؤالی ثبت نشده است.</EmptyState> : (
            <ol className="space-y-3">
              {questions.map((q, i) => (
                <li key={q.id}>
                  <Card>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="font-bold">{formatNumber(i + 1)}. {q.text}</p>
                      {!locked && (
                        <div className="flex gap-2">
                          <button disabled={i === 0 || reorder.isPending} onClick={() => move(i, -1)} aria-label="بالا" className={smallBtn}>↑</button>
                          <button disabled={i === questions.length - 1 || reorder.isPending} onClick={() => move(i, 1)} aria-label="پایین" className={smallBtn}>↓</button>
                          <button onClick={() => setQuestion(q)} className={smallBtn}>ویرایش</button>
                          <button onClick={() => onDelete(q)} disabled={del.isPending} className="rounded-lg px-3 py-1.5 text-xs font-bold text-red-600 ring-1 ring-red-300 hover:bg-red-50 disabled:opacity-60">حذف</button>
                        </div>
                      )}
                    </div>
                    {q.options.length > 0 && <ul className="mt-2 space-y-1 text-sm">
                      {q.options.map((o) => <li key={o.id} className={o.isCorrect ? "font-bold text-emerald-700" : "text-ink/80"}>{o.isCorrect ? "✅" : "○"} {o.text}</li>)}
                    </ul>}
                  </Card>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}

      <section className="mt-8" aria-label="پاسخ‌ها">
        <h2 className="mb-3 text-lg font-extrabold text-primary">پاسخ دانش‌آموزان</h2>
        {sheets.isLoading ? <Skeleton className="h-32" /> : sheets.isError || !sheets.data ? <ErrorState onRetry={() => sheets.refetch()} /> : !sheets.data.students.length ? <EmptyState>در این کلاس دانش‌آموزی نیست.</EmptyState> : (
          <ul className="divide-y divide-primary/10 rounded-2xl bg-white ring-1 ring-primary/10">
            {sheets.data.students.map((s) => (
              <li key={s.studentId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                <span className="font-bold">{s.firstName} {s.lastName}</span>
                <span className="flex flex-wrap items-center gap-3">
                  {!s.submitted ? <Badge className="bg-red-100 text-red-700">ارسال نکرده</Badge> : (
                    <>
                      <Badge className="bg-ok/15 text-emerald-700">ارسال شد</Badge>
                      {exam.kind === "MULTIPLE_CHOICE" && <><span>{formatNumber(s.correctCount ?? 0)} صحیح · {formatNumber(s.wrongCount ?? 0)} غلط · {formatNumber(s.blankCount ?? 0)} بدون پاسخ — <b>{formatNumber(s.percent ?? 0)}٪</b></span><button onClick={() => setViewing({ id: s.studentId, name: `${s.firstName} ${s.lastName}` })} className={smallBtn}>جزئیات</button></>}
                      {s.hasFile && <a href={`/api/v1/panel/teacher/exams/${exam.id}/submissions/${s.studentId}/file`} target="_blank" rel="noreferrer" className="text-xs font-bold text-primary underline">📎 {s.fileName}</a>}
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {editingExam && <EditExamModal exam={exam} onClose={() => setEditingExam(false)} />}
      {question && exam.kind && <QuestionModal examId={exam.id} kind={exam.kind} question={question === "new" ? null : question} onClose={() => setQuestion(null)} />}
      {viewing && <StudentResultModal examId={exam.id} student={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}
