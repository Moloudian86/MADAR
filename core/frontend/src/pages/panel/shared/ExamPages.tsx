import { FormEvent, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../../../auth/AuthContext";
import { useOverview } from "../../../components/panel/OverviewContext";
import { Badge, Card, PanelTitle } from "../../../components/panel/PanelUi";
import { SubjectBack, SubjectCards, useSubjectParam } from "../../../components/panel/SubjectCards";
import { useToast } from "../../../components/ui/Toast";
import { EmptyState, ErrorState, Skeleton } from "../../../components/ui/States";
import { useExamDetail, useSubmitChoices, useSubmitExamFile } from "../../../hooks/usePanelApi";
import { formatDate, formatNumber, formatTime } from "../../../lib/format";
import { EXAM_KIND_LABEL, EXAM_PHASE_LABEL, EXAM_PHASE_STYLE, EXAM_STATUS_LABEL, EXAM_STATUS_STYLE } from "../../../lib/labels";
import { ExamItem, ExamQuestionResult } from "../../../panelTypes";

// Exam pages shared by the student panel and the parent panel (the parent only reads the results).

const MAX_FILE = 10 * 1024 * 1024;
const examTitle = (e: { title: string | null; subject: string }) => e.title ?? `امتحان ${e.subject}`;

/** Exams: first the SUBJECT cards (from the API), a click shows only the exams of that subject, each with its state. */
export function ExamsPage() {
  const { exams, examSubjects, student } = useOverview();
  const [subjectId, setSubjectId] = useSubjectParam();
  const chosen = subjectId === null ? null : examSubjects.find((c) => c.subjectId === subjectId) ?? null;
  const items = chosen ? exams.filter((e) => e.subjectId === chosen.subjectId) : [];
  return (
    <>
      <PanelTitle title="آزمون‌ها" subtitle={student.class ? `کلاس ${student.class.name}` : undefined} />
      {!student.class ? <EmptyState>هنوز کلاسی برای این دانش‌آموز تعیین نشده است.</EmptyState> : !exams.length ? <EmptyState>هنوز آزمونی برای این کلاس ثبت نشده است.</EmptyState> : !chosen ? (
        <SubjectCards
          onSelect={setSubjectId}
          cards={examSubjects.map((c) => ({
            id: c.subjectId,
            name: c.subject,
            lines: [`${formatNumber(c.total)} آزمون`, ...(c.pendingGrading ? [`${formatNumber(c.pendingGrading)} در انتظار تصحیح`] : [])],
            alert: c.notTaken,
            alertLabel: "آزمون شرکت‌نکرده",
          }))}
        />
      ) : (
        <>
          <SubjectBack name={chosen.subject} onBack={() => setSubjectId(null)} />
          <ul className="grid gap-3 sm:grid-cols-2">
            {items.map((e) => (
              <li key={e.id}>
                <Card>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    {e.kind ? <Link to={String(e.id)} className="font-extrabold text-primary hover:underline">{examTitle(e)}</Link> : <span className="font-extrabold text-primary">{examTitle(e)}</span>}
                    <Badge className={EXAM_PHASE_STYLE[e.phase]}>{EXAM_PHASE_LABEL[e.phase]}</Badge>
                  </div>
                  <p className="mt-2 text-sm">{formatDate(e.examDate)} · <span dir="ltr">{formatTime(e.startTime)} – {formatTime(e.endTime)}</span></p>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink/65">
                    {e.kind ? <Badge className="bg-primary-tint text-primary">{EXAM_KIND_LABEL[e.kind]}</Badge> : <span>فقط زمان‌بندی (آزمون آنلاین ندارد)</span>}
                    <Badge className={EXAM_STATUS_STYLE[e.status]}>{EXAM_STATUS_LABEL[e.status]}</Badge>
                    {e.kind === "MULTIPLE_CHOICE" && e.submission?.score != null && <span className="font-bold text-emerald-700">نمره: {formatNumber(e.submission.score)} / {formatNumber(e.submission.maxScore)}</span>}
                  </p>
                  {e.description && <p className="mt-2 text-xs text-ink/65">{e.description}</p>}
                </Card>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function ResultView({ result, submission, title }: { result: ExamQuestionResult[]; submission: { totalCount: number | null; correctCount: number | null; wrongCount: number | null; blankCount: number | null; percent: number | null; score: number | null; maxScore: number }; title: string }) {
  const text = (q: ExamQuestionResult, id: number | null) => q.options.find((o) => o.id === id)?.text ?? null;
  return (
    <>
      <Card className="mt-4">
        <h2 className="font-extrabold text-primary">{title}</h2>
        {submission.score !== null && <p className="mt-2 text-2xl font-extrabold text-primary" aria-label="نمره">نمره: {formatNumber(submission.score)} / {formatNumber(submission.maxScore)}</p>}
        <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
          <div><dt className="text-ink/60">تعداد سؤال</dt><dd className="font-bold">{formatNumber(submission.totalCount ?? 0)}</dd></div>
          <div><dt className="text-ink/60">صحیح</dt><dd className="font-bold text-emerald-700">{formatNumber(submission.correctCount ?? 0)}</dd></div>
          <div><dt className="text-ink/60">غلط</dt><dd className="font-bold text-red-600">{formatNumber(submission.wrongCount ?? 0)}</dd></div>
          <div><dt className="text-ink/60">بدون پاسخ</dt><dd className="font-bold">{formatNumber(submission.blankCount ?? 0)}</dd></div>
          <div><dt className="text-ink/60">درصد</dt><dd className="font-bold text-primary">{formatNumber(submission.percent ?? 0)}٪</dd></div>
        </dl>
      </Card>
      <ol className="mt-4 space-y-3">
        {result.map((q, i) => (
          <li key={q.id}>
            <Card>
              <p className="font-bold">سؤال {formatNumber(i + 1)}: {q.text}</p>
              <p className="mt-2 text-sm">پاسخ شما: <b>{q.selectedOptionId === null ? "بدون پاسخ" : text(q, q.selectedOptionId)}</b></p>
              <p className="mt-1 text-sm">{q.isCorrect === null ? "⚪ بدون پاسخ" : q.isCorrect ? "✅ صحیح" : "❌ غلط"}</p>
              {q.isCorrect !== true && <p className="mt-1 text-sm text-ink/80">پاسخ صحیح: <b>{text(q, q.correctOptionId)}</b></p>}
            </Card>
          </li>
        ))}
      </ol>
    </>
  );
}

/** One exam: before it starts (information), while it is open (questions / upload), after sending (result). */
export function ExamDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const { student } = useOverview();
  const isStudent = user?.role === "STUDENT";
  const examId = Number(id);
  const { data, isLoading, isError, error, refetch } = useExamDetail(Number.isInteger(examId) ? examId : null, isStudent ? null : student.id);
  const sendChoices = useSubmitChoices();
  const sendFile = useSubmitExamFile();
  const toast = useToast();
  const [picked, setPicked] = useState<Record<number, number>>({});
  const [file, setFile] = useState<File | null>(null);
  const [message, setMessage] = useState("");

  const back = <Link to=".." relative="path" className="text-sm font-bold text-primary hover:underline">بازگشت به آزمون‌ها</Link>;
  if (isLoading) return <Skeleton className="h-64" />;
  if (isError || !data) return <><PanelTitle title="آزمون" action={back} /><ErrorState message={(error as Error | null)?.message} onRetry={() => refetch()} /></>;
  const { exam, submission, questions, result } = data;

  async function onSendChoices() {
    setMessage("");
    const answered = Object.keys(picked).length;
    const total = questions?.length ?? 0;
    if (!window.confirm(answered < total ? `${formatNumber(total - answered)} سؤال بدون پاسخ است. آزمون ارسال شود؟ بعد از ارسال نمی‌توانید پاسخ‌ها را تغییر دهید.` : "آزمون ارسال شود؟ بعد از ارسال نمی‌توانید پاسخ‌ها را تغییر دهید.")) return;
    try {
      await sendChoices.mutateAsync({ id: exam.id, answers: Object.entries(picked).map(([q, o]) => ({ questionId: Number(q), optionId: o })) });
      toast("success", "پاسخ‌های آزمون ثبت شد");
    } catch (err) { setMessage(err instanceof Error ? err.message : "ارسال انجام نشد"); }
  }

  async function onSendFile(ev: FormEvent) {
    ev.preventDefault();
    setMessage("");
    if (!file) return setMessage("فایل پاسخ (PDF یا تصویر) را انتخاب کنید");
    if (file.size > MAX_FILE) return setMessage("حجم فایل نباید بیشتر از ۱۰ مگابایت باشد");
    try { await sendFile.mutateAsync({ id: exam.id, file }); toast("success", "فایل پاسخ ثبت شد"); setFile(null); } catch (err) { setMessage(err instanceof Error ? err.message : "ارسال انجام نشد"); }
  }

  return (
    <>
      <PanelTitle title={examTitle(exam)} subtitle={`${exam.subject} — ${exam.className}`} action={back} />
      <Card>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Badge className={EXAM_PHASE_STYLE[exam.phase]}>{EXAM_PHASE_LABEL[exam.phase]}</Badge>
          {exam.kind && <Badge className="bg-primary-tint text-primary">آزمون {EXAM_KIND_LABEL[exam.kind]}</Badge>}
          <span>{formatDate(exam.examDate)} · <span dir="ltr">{formatTime(exam.startTime)} – {formatTime(exam.endTime)}</span></span>
        </div>
        {exam.description && <p className="mt-3 text-sm text-ink/80">{exam.description}</p>}
        {!submission && exam.phase === "UPCOMING" && <p className="mt-3 text-sm text-ink/70">آزمون هنوز شروع نشده است؛ سؤال‌ها در زمان آزمون نمایش داده می‌شود.</p>}
        {!submission && exam.phase === "CLOSED" && <p className="mt-3 text-sm font-bold text-red-600">زمان آزمون تمام شده و پاسخی ارسال نشده است.</p>}
      </Card>

      {/* test exam, before sending: the questions (the server sends them only while the exam is open, and never with the answers) */}
      {isStudent && !submission && exam.kind === "MULTIPLE_CHOICE" && questions && (
        <>
          <ol className="mt-4 space-y-3">
            {questions.map((q, i) => (
              <li key={q.id}>
                <Card>
                  <p className="font-bold">سؤال {formatNumber(i + 1)}: {q.text}</p>
                  <div role="radiogroup" aria-label={`سؤال ${i + 1}`} className="mt-3 space-y-2">
                    {q.options.map((o) => (
                      <label key={o.id} className={`flex cursor-pointer items-center gap-3 rounded-xl px-4 py-2.5 text-sm ring-1 ${picked[q.id] === o.id ? "bg-primary-tint ring-primary" : "ring-primary/15 hover:bg-primary/5"}`}>
                        <input type="radio" name={`q${q.id}`} checked={picked[q.id] === o.id} onChange={() => setPicked((p) => ({ ...p, [q.id]: o.id }))} />
                        {o.text}
                      </label>
                    ))}
                  </div>
                </Card>
              </li>
            ))}
          </ol>
          {message && <p role="alert" className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{message}</p>}
          <button onClick={onSendChoices} disabled={sendChoices.isPending} className="mt-4 rounded-xl bg-primary px-7 py-3 font-bold text-white hover:bg-primary/90 disabled:opacity-60">{sendChoices.isPending ? "در حال ارسال..." : "ارسال آزمون"}</button>
        </>
      )}
      {isStudent && !submission && exam.kind === "MULTIPLE_CHOICE" && exam.phase === "OPEN" && questions?.length === 0 && <EmptyState>این آزمون هنوز سؤالی ندارد.</EmptyState>}

      {/* test exam, after sending */}
      {submission && exam.kind === "MULTIPLE_CHOICE" && result && <ResultView result={result} submission={submission} title={examTitle(exam)} />}

      {/* descriptive exam: the questions (only text), then the answer file */}
      {exam.kind === "DESCRIPTIVE" && (
        <>
          {questions && questions.length > 0 && (
            <Card className="mt-4">
              <h2 className="font-extrabold text-primary">سؤال‌ها</h2>
              <ol className="mt-3 space-y-3">
                {questions.map((q, i) => <li key={q.id} className="text-sm leading-7"><b>سؤال {formatNumber(i + 1)}:</b> {q.text}</li>)}
              </ol>
              {isStudent && !submission && <p className="mt-3 text-xs text-ink/60">پاسخ همهٔ سؤال‌ها را در یک فایل (PDF یا تصویر) بفرستید.</p>}
            </Card>
          )}
          {submission && (
            <Card className="mt-4">
              <h2 className="font-extrabold text-primary">فایل پاسخ ثبت‌شده</h2>
              <p className="mt-1 text-xs text-ink/60">زمان ارسال: {formatDate(submission.submittedAt)}</p>
              <p className="mt-2 text-sm"><a href={isStudent ? `/api/v1/panel/student/exams/${exam.id}/file` : `/api/v1/panel/parent/children/${student.id}/exams/${exam.id}/file`} target="_blank" rel="noreferrer" className="font-bold text-primary underline">📎 {submission.fileName}</a></p>
              <p className="mt-2 text-xs text-ink/60">نمره‌دهی آزمون تشریحی در این مرحله انجام نمی‌شود؛ معلم پاسخ شما را مشاهده می‌کند.</p>
            </Card>
          )}
          {isStudent && exam.phase === "OPEN" && (
            <form onSubmit={onSendFile} noValidate className="mt-4 space-y-4 rounded-2xl bg-white p-5 ring-1 ring-primary/10">
              <h2 className="font-extrabold text-primary">{submission ? "جایگزینی فایل پاسخ (تا پایان آزمون)" : "ارسال فایل پاسخ"}</h2>
              <input type="file" aria-label="فایل پاسخ" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block text-sm" />
              <p className="text-xs text-ink/55">PDF یا تصویر (JPG، PNG، WebP)، حداکثر ۱۰ مگابایت.</p>
              {message && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{message}</p>}
              <button disabled={sendFile.isPending} className="rounded-xl bg-primary px-7 py-3 font-bold text-white hover:bg-primary/90 disabled:opacity-60">{sendFile.isPending ? "در حال ارسال..." : "ارسال فایل"}</button>
            </form>
          )}
        </>
      )}
      {!isStudent && !submission && <p className="mt-4 text-xs text-ink/55">والدین فقط نتیجهٔ آزمون فرزند را می‌بینند و سؤال‌ها را نمی‌بینند.</p>}
    </>
  );
}
