import { FormEvent, useState } from "react";
import { Link, useParams } from "react-router-dom";
import FormField, { inputClass } from "../../../components/ui/FormField";
import { useToast } from "../../../components/ui/Toast";
import { SubjectBack, SubjectCards, SubjectGate, gradeLines, useSubjectParam } from "../../../components/panel/SubjectCards";
import { useAuth } from "../../../auth/AuthContext";
import { useDeleteSubmission, useSubmitHomework, useGradeLabel } from "../../../hooks/usePanelApi";
import { HomeworkItem } from "../../../panelTypes";
import Chips from "../../../components/ui/Chips";
import { EmptyState, ErrorState, Skeleton } from "../../../components/ui/States";
import { Badge, Card, PanelTitle, PlannedFeature, StatCard } from "../../../components/panel/PanelUi";
import { useOverview } from "../../../components/panel/OverviewContext";
import WeeklySchedule from "../../../components/panel/WeeklySchedule";
import { useLatestNews } from "../../../hooks/useApi";
import { formatDate, formatNumber, formatTime } from "../../../lib/format";
import { ATTENDANCE_LABEL, ATTENDANCE_STYLE, EXAM_LABEL, LEVEL_LABEL, formatScore, SUBMISSION_LABEL, SUBMISSION_STYLE } from "../../../lib/labels";

// These pages are used by BOTH the student panel and the parent panel (the parent sees his child's data).

export function ProfilePage() {
  const gradeName = useGradeLabel();
  const { student } = useOverview();
  const rows: [string, string][] = [
    ["نام و نام خانوادگی", `${student.firstName} ${student.lastName}`],
    ["کد ملی", formatTime(student.nationalCode)],
    ["تاریخ تولد", formatDate(student.birthDate)],
    ["پایهٔ تحصیلی", `پایهٔ ${gradeName(student.gradeLevel)}`],
    ["نام والد", student.fatherName],
    ["کلاس", student.class ? `${student.class.name} (${student.class.academicYear})` : "هنوز به کلاسی اختصاص داده نشده"],
    ["معلم کلاس", student.class?.homeroomTeacher ?? "—"],
  ];
  return (
    <>
      <PanelTitle title="پروفایل" />
      <Card>
        <dl className="grid gap-5 sm:grid-cols-2">
          {rows.map(([k, v]) => (
            <div key={k}><dt className="text-sm text-ink/60">{k}</dt><dd className="mt-1 font-bold">{v}</dd></div>
          ))}
        </dl>
      </Card>
    </>
  );
}

export function SchedulePage() {
  const { schedule, student } = useOverview();
  return (
    <>
      <PanelTitle title="برنامهٔ هفتگی" subtitle={student.class ? `کلاس ${student.class.name}` : undefined} />
      {!student.class ? <EmptyState>هنوز کلاسی برای این دانش‌آموز تعیین نشده است؛ پس از اختصاص به کلاس، برنامهٔ هفتگی اینجا نمایش داده می‌شود.</EmptyState> : <WeeklySchedule lessons={schedule.map((s) => ({ id: s.id, weekday: s.weekday, startTime: s.startTime, endTime: s.endTime, title: s.subject, detail: s.teacher }))} />}
    </>
  );
}

export function GradesPage() {
  const { grades, gradeSubjects, gradingMode } = useOverview();
  const [term, setTerm] = useState("1");
  const [subject, setSubject] = useSubjectParam();
  // only the subject chosen (if any); the term filter and the table are unchanged
  const list = grades.filter((g) => String(g.term) === term && g.subjectId === subject);
  if (gradingMode === "OFF") return (<><PanelTitle title="نمرات" /><EmptyState>ارزشیابی برای این مدرسه غیرفعال است.</EmptyState></>);
  return (
    <>
      <PanelTitle title={gradingMode === "DESCRIPTIVE" ? "ارزشیابی" : "نمرات"} subtitle={gradingMode === "DESCRIPTIVE" ? "ارزشیابی توصیفی: خیلی خوب، خوب، قابل قبول، نیازمند تلاش." : "نمره‌ها از ۲۰ هستند."} />
      <SubjectGate cards={gradeSubjects.map((x) => ({ id: x.subjectId, name: x.subject, lines: gradeLines(x) }))} subject={subject} onSubject={setSubject} noCards="هنوز درسی برای این دانش‌آموز تعریف نشده است.">
      <div className="mb-4"><Chips label="انتخاب نیمسال" active={term} onChange={setTerm} items={[{ value: "1", label: "نیمسال اول" }, { value: "2", label: "نیمسال دوم" }]} /></div>
      {!list.length ? <EmptyState>برای این درس در این نیمسال هنوز نمره‌ای ثبت نشده است.</EmptyState> : (
        <div className="overflow-x-auto rounded-2xl bg-white ring-1 ring-primary/10">
          <table className="w-full min-w-[28rem] text-sm">
            <thead className="bg-primary-tint text-primary"><tr><th className="p-3 text-start">درس</th><th className="p-3 text-start">نوع</th><th className="p-3 text-start">نمره</th><th className="p-3 text-start">تاریخ ثبت</th></tr></thead>
            <tbody>
              {list.map((g) => (
                <tr key={g.id} className="border-t border-primary/10">
                  <td className="p-3 font-bold">{g.subject}</td><td className="p-3">{g.title ?? EXAM_LABEL[g.examType]}{g.examId !== null && <span className="ms-2 rounded-full bg-primary-tint px-2 py-0.5 text-xs text-primary">آزمون آنلاین</span>}</td>
                  <td className="p-3 font-bold">{g.level ? LEVEL_LABEL[g.level] : formatScore(g.score)}{g.examId !== null && g.score !== null && " / ۲۰"}</td><td className="p-3 text-ink/65">{formatDate(g.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </SubjectGate>
    </>
  );
}

export function ReportCardPage() {
  const { reportCard, student, gradingMode } = useOverview();
  if (gradingMode === "OFF") return (<><PanelTitle title="کارنامه" /><EmptyState>ارزشیابی و کارنامه برای این مدرسه غیرفعال است.</EmptyState></>);
  return (
    <>
      <PanelTitle title="کارنامه" subtitle={`${student.firstName} ${student.lastName} — میانگین نمره‌ها در هر درس`} />
      {!reportCard.subjects.length ? <EmptyState>هنوز نمره‌ای برای ساخت کارنامه ثبت نشده است.</EmptyState> : (
        <>
          <div className="panel-stagger mb-4 grid gap-4 sm:grid-cols-2">
            <StatCard label="معدل نیمسال اول" value={formatScore(reportCard.term1Average)} tone="ok" />
            <StatCard label="معدل نیمسال دوم" value={formatScore(reportCard.term2Average)} />
          </div>
          <div className="overflow-x-auto rounded-2xl bg-white ring-1 ring-primary/10">
            <table className="w-full min-w-[24rem] text-sm">
              <thead className="bg-primary-tint text-primary"><tr><th className="p-3 text-start">درس</th><th className="p-3 text-start">نیمسال اول</th><th className="p-3 text-start">نیمسال دوم</th></tr></thead>
              <tbody>
                {reportCard.subjects.map((r) => (
                  <tr key={r.subject} className="border-t border-primary/10">
                    <td className="p-3 font-bold">{r.subject}</td><td className="p-3">{formatScore(r.term1)}</td><td className="p-3">{formatScore(r.term2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

/** Where the files of one homework are downloaded: the student's own route, or the parent's route for his child. */
const useHomeworkUrls = () => {
  const { user } = useAuth();
  const { student } = useOverview();
  const root = user?.role === "PARENT" ? `/api/v1/panel/parent/children/${student.id}/homeworks` : "/api/v1/panel/student/homeworks";
  return { isStudent: user?.role === "STUDENT", attachment: (id: number) => `${root}/${id}/attachment`, answer: (id: number) => `/api/v1/panel/student/homeworks/${id}/submission/file` };
};

const deadlineText = (h: HomeworkItem) => `${formatDate(h.dueDate)} (تا پایان روز)`;

/** Homework: first the SUBJECT cards (from the API), a click shows only the homework of that subject. */
export function HomeworkPage() {
  const { homeworks, homeworkSubjects, student } = useOverview();
  const [subjectId, setSubjectId] = useSubjectParam();
  const totalPending = homeworkSubjects.reduce((n, p) => n + (p.pending ?? 0), 0);
  const chosen = subjectId === null ? null : homeworkSubjects.find((c) => c.subjectId === subjectId) ?? null;
  const items = chosen ? homeworks.filter((h) => h.subjectId === chosen.subjectId) : [];
  return (
    <>
      <PanelTitle title="تکالیف" subtitle={student.class ? `کلاس ${student.class.name}` : undefined} />
      {!student.class ? <EmptyState>هنوز کلاسی برای این دانش‌آموز تعیین نشده است؛ پس از اختصاص به کلاس، تکالیف اینجا نمایش داده می‌شود.</EmptyState> : !homeworks.length ? <EmptyState>تکلیفی ثبت نشده است.</EmptyState> : !chosen ? (
        <>
          {totalPending > 0 && <p role="status" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm font-bold text-red-700">🔴 {formatNumber(totalPending)} تکلیف هنوز پاسخ داده نشده است.</p>}
          <SubjectCards
            onSelect={setSubjectId}
            cards={homeworkSubjects.map((c) => ({ id: c.subjectId, name: c.subject, lines: [`${formatNumber(c.total)} تکلیف`], alert: c.pending, alertLabel: "تکلیف بی‌پاسخ" }))}
          />
        </>
      ) : (
        <>
          <SubjectBack name={chosen.subject} onBack={() => setSubjectId(null)} />
          <ul className="space-y-3">
            {items.map((h) => (
              <li key={h.id}>
                <Card>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <Link to={String(h.id)} className="font-extrabold text-primary hover:underline">{h.title}</Link>
                      {h.teacher && <p className="mt-1 text-sm text-ink/65">{h.teacher}</p>}
                    </div>
                    <Badge className={SUBMISSION_STYLE[h.status]}>{SUBMISSION_LABEL[h.status]}</Badge>
                  </div>
                  {h.description && <p className="mt-3 line-clamp-2 text-sm leading-7 text-ink/80">{h.description}</p>}
                  <p className={`mt-2 text-xs ${h.pastDeadline && h.requiresSubmission ? "font-bold text-red-600" : "text-ink/60"}`}>{h.pastDeadline ? "مهلت تمام شده: " : "مهلت: "}{deadlineText(h)}{h.hasAttachment && " · دارای فایل پیوست"}</p>
                </Card>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

/** One homework: the text, the teacher's file, the deadline, the state of this student, and (for the student only) the answer form. */
export function HomeworkDetailPage() {
  const { id } = useParams();
  const { homeworks } = useOverview();
  const urls = useHomeworkUrls();
  const submit = useSubmitHomework();
  const del = useDeleteSubmission();
  const toast = useToast();
  const h = homeworks.find((x) => String(x.id) === id);
  const [note, setNote] = useState(h?.submission?.note ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  if (!h) return <><PanelTitle title="تکلیف" /><EmptyState>این تکلیف پیدا نشد. <Link to=".." relative="path" className="text-primary underline">بازگشت به تکالیف</Link></EmptyState></>;

  const locked = !!h.submission && h.pastDeadline; // an existing answer cannot be changed after the deadline

  async function onDelete() {
    if (!window.confirm("پاسخ شما (و فایل آن) حذف شود؟")) return;
    try { await del.mutateAsync(h!.id); toast("success", "پاسخ حذف شد"); setNote(""); setFile(null); } catch (err) { setError(err instanceof Error ? err.message : "حذف انجام نشد"); }
  }

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault();
    setError("");
    if (!file && !note.trim()) return setError("یک فایل یا توضیح برای پاسخ وارد کنید");
    if (file && file.size > 10 * 1024 * 1024) return setError("حجم فایل نباید بیشتر از ۱۰ مگابایت باشد");
    try {
      await submit.mutateAsync({ id: h!.id, note: note.trim(), file });
      toast("success", "پاسخ ثبت شد");
      setFile(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "ارسال انجام نشد");
    }
  }

  return (
    <>
      <PanelTitle title={h.title} subtitle={`${h.subject}${h.teacher ? ` — ${h.teacher}` : ""}`} action={<Link to=".." relative="path" className="text-sm font-bold text-primary hover:underline">بازگشت به تکالیف</Link>} />
      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <Badge className={SUBMISSION_STYLE[h.status]}>{SUBMISSION_LABEL[h.status]}</Badge>
          <span className={`text-sm ${h.pastDeadline ? "font-bold text-red-600" : "text-ink/70"}`}>{h.pastDeadline ? "مهلت تمام شده: " : "مهلت تحویل: "}{deadlineText(h)}</span>
        </div>
        {h.description ? <p className="mt-4 whitespace-pre-line text-sm leading-7 text-ink/85">{h.description}</p> : <p className="mt-4 text-sm text-ink/55">توضیحاتی ثبت نشده است.</p>}
        {h.hasAttachment && <p className="mt-4 text-sm"><a href={urls.attachment(h.id)} target="_blank" rel="noreferrer" className="font-bold text-primary underline">📎 {h.attachmentName ?? "فایل پیوست تکلیف"}</a></p>}
      </Card>

      {h.submission && (
        <Card className="mt-4">
          <h2 className="font-extrabold text-primary">پاسخ ثبت‌شده</h2>
          <p className="mt-1 text-xs text-ink/60">زمان ارسال: {formatDate(h.submission.submittedAt)}</p>
          {h.submission.note && <p className="mt-3 whitespace-pre-line text-sm leading-7">{h.submission.note}</p>}
          {h.submission.fileName && urls.isStudent && <p className="mt-3 text-sm"><a href={urls.answer(h.id)} target="_blank" rel="noreferrer" className="font-bold text-primary underline">📎 {h.submission.fileName}</a></p>}
          {h.submission.fileName && !urls.isStudent && <p className="mt-3 text-sm text-ink/70">فایل ارسال‌شده: {h.submission.fileName}</p>}
          {urls.isStudent && !h.pastDeadline && <button type="button" onClick={onDelete} disabled={del.isPending} className="mt-4 rounded-lg px-3 py-1.5 text-xs font-bold text-red-600 ring-1 ring-red-300 hover:bg-red-50 disabled:opacity-60">{del.isPending ? "در حال حذف..." : "حذف پاسخ"}</button>}
        </Card>
      )}

      {!h.requiresSubmission && <p className="mt-4 rounded-xl bg-primary-tint px-4 py-3 text-sm text-ink/70">این تکلیف نیاز به ارسال پاسخ ندارد؛ فقط آن را بخوانید و انجام دهید.</p>}
      {urls.isStudent && h.requiresSubmission && (locked ? (
        <p className="mt-4 rounded-xl bg-primary-tint px-4 py-3 text-sm text-ink/70">مهلت تحویل تمام شده و پاسخ شما قابل تغییر نیست.</p>
      ) : (
        <form onSubmit={onSubmit} noValidate className="mt-4 space-y-4 rounded-2xl bg-white p-5 ring-1 ring-primary/10">
          <h2 className="font-extrabold text-primary">{h.submission ? "ویرایش پاسخ (تا پایان مهلت)" : "ارسال پاسخ"}</h2>
          {h.pastDeadline && <p className="rounded-xl bg-accent/15 px-4 py-2 text-sm text-accent-dark">مهلت تمام شده است؛ پاسخ شما «دیر تحویل داده» ثبت می‌شود و بعد از ارسال قابل تغییر نیست.</p>}
          <FormField id="hw-file" label="فایل پاسخ (PDF یا تصویر، حداکثر ۱۰ مگابایت)" hint={h.submission?.fileName ? "اگر فایل جدید انتخاب کنید جایگزین فایل قبلی می‌شود." : undefined}>
            <input id="hw-file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className={inputClass(false)} />
          </FormField>
          <FormField id="hw-note" label="توضیح کوتاه (اختیاری)"><textarea id="hw-note" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass(false)} /></FormField>
          {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
          <button disabled={submit.isPending} className="rounded-xl bg-primary px-7 py-3 font-bold text-white hover:bg-primary/90 disabled:opacity-60">{submit.isPending ? "در حال ارسال..." : h.submission ? "ذخیرهٔ تغییرات" : "ارسال پاسخ"}</button>
        </form>
      ))}
      {!urls.isStudent && <p className="mt-4 text-xs text-ink/55">والدین فقط می‌توانند تکلیف و وضعیت تحویل را ببینند.</p>}
    </>
  );
}

export function AttendancePage() {
  const { attendance } = useOverview();
  const s = attendance.summary;
  return (
    <>
      <PanelTitle title="حضور و غیاب" subtitle="آخرین روزهای ثبت‌شده" />
      <div className="panel-stagger mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="حاضر" value={formatNumber(s.present)} tone="ok" />
        <StatCard label="غایب" value={formatNumber(s.absent)} tone="red" />
        <StatCard label="تأخیر" value={formatNumber(s.late)} tone="warm" />
        <StatCard label="غیبت موجه" value={formatNumber(s.excused)} />
      </div>
      {!attendance.records.length ? <EmptyState>هنوز حضور و غیابی ثبت نشده است.</EmptyState> : (
        <ul className="divide-y divide-primary/10 rounded-2xl bg-white ring-1 ring-primary/10">
          {attendance.records.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span>{formatDate(r.date)}</span>
              <span className="flex items-center gap-3">{r.note && <span className="text-xs text-ink/55">{r.note}</span>}<Badge className={ATTENDANCE_STYLE[r.status]}>{ATTENDANCE_LABEL[r.status]}</Badge></span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** School announcements = the public news list (same database table as the website). */
export function AnnouncementsPage() {
  const { data, isLoading, isError, refetch } = useLatestNews(10);
  return (
    <>
      <PanelTitle title="اطلاعیه‌ها" subtitle="آخرین اخبار و اطلاعیه‌های مدرسه" />
      {isLoading ? <Skeleton className="h-40" /> : isError ? <ErrorState onRetry={() => refetch()} /> : !data?.length ? <EmptyState>اطلاعیه‌ای وجود ندارد.</EmptyState> : (
        <ul className="space-y-3">
          {data.map((n) => (
            <li key={n.id}>
              <Link to={`/news/${n.slug}`} className="block rounded-2xl bg-white p-5 ring-1 ring-primary/10 transition hover:ring-primary/30">
                <div className="flex flex-wrap items-center gap-2 text-xs text-ink/60"><Badge className="bg-primary-tint text-primary">{n.category.name}</Badge>{formatDate(n.publishedAt)}</div>
                <h2 className="mt-2 font-extrabold">{n.title}</h2><p className="mt-1 text-sm leading-7 text-ink/70">{n.summary}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export const MessagesPage = () => <PlannedFeature title="پیام‌ها" text="گفت‌وگو بین معلم، دانش‌آموز و والدین به یک جدول پیام در دیتابیس نیاز دارد و در مرحلهٔ «پیام‌رسانی» اضافه می‌شود." />;
