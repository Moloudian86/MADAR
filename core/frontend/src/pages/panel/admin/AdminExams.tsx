import { FormEvent, useState } from "react";
import { useCan } from "../../../auth/AuthContext";
import { Card, PanelTitle } from "../../../components/panel/PanelUi";
import FormField, { inputClass } from "../../../components/ui/FormField";
import JalaliDateSelect from "../../../components/ui/JalaliDateSelect";
import Modal from "../../../components/ui/Modal";
import { EmptyState, ErrorState, Skeleton } from "../../../components/ui/States";
import { useToast } from "../../../components/ui/Toast";
import { formatDate, formatTime } from "../../../lib/format";
import { todayIso } from "../../../lib/jalali";
import { useAdminClasses, useAdminExams, useAdminSubjects, useDeleteExam, useSaveExam } from "../../../hooks/usePanelApi";
import { ExamRow } from "../../../panelTypes";

const th = "px-4 py-3 text-start text-xs font-bold text-ink/60";
const td = "px-4 py-3 text-sm";
const btn = "rounded-lg px-3 py-1.5 text-xs font-bold ring-1 ring-primary/20 hover:bg-primary/5";
const msg = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/** Add / edit one exam. The server checks every rule (subject active + allowed for the grade, times, clashes) and its message is shown. */
function ExamModal({ exam, defaultClassId, onClose }: { exam: ExamRow | null; defaultClassId: number | null; onClose: () => void }) {
  const classes = useAdminClasses();
  const subjects = useAdminSubjects();
  const save = useSaveExam();
  const toast = useToast();
  const [classId, setClassId] = useState<number>(exam?.classId ?? defaultClassId ?? 0);
  const [subjectId, setSubjectId] = useState<number>(exam?.subjectId ?? 0);
  const [examDate, setExamDate] = useState(exam?.examDate ?? todayIso());
  const [startTime, setStart] = useState(exam?.startTime ?? "08:00");
  const [endTime, setEnd] = useState(exam?.endTime ?? "09:30");
  const [description, setDescription] = useState(exam?.description ?? "");
  const [error, setError] = useState("");
  const grade = classes.data?.find((c) => c.id === classId)?.gradeLevel;
  const usable = subjects.data?.filter((s) => (s.gradeLevel === null || grade === undefined || s.gradeLevel === grade) && (s.isActive || s.id === exam?.subjectId)) ?? [];

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (!classId) { setError("کلاس را انتخاب کنید"); return; }
    if (!subjectId) { setError("درس را انتخاب کنید"); return; }
    if (endTime <= startTime) { setError("ساعت پایان باید بعد از ساعت شروع باشد"); return; }
    try {
      const common = { subjectId, examDate, startTime, endTime, description: description.trim() || null };
      await save.mutateAsync({ id: exam?.id, body: exam ? common : { classId, ...common } });
      toast("success", exam ? "امتحان ذخیره شد" : "امتحان ثبت شد");
      onClose();
    } catch (err) {
      setError(msg(err, "ذخیره انجام نشد"));
    }
  }

  return (
    <Modal title={exam ? "ویرایش امتحان" : "امتحان جدید"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <FormField id="ex-class" label="کلاس" required hint={exam ? "کلاس امتحان قابل تغییر نیست؛ در صورت نیاز آن را حذف و دوباره ثبت کنید." : undefined}>
          <select id="ex-class" value={classId} disabled={!!exam} onChange={(e) => { setClassId(Number(e.target.value)); setSubjectId(0); }} className={inputClass(false)}>
            <option value={0} disabled>— انتخاب کلاس —</option>
            {classes.data?.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.academicYear})</option>)}
          </select>
        </FormField>
        <FormField id="ex-subject" label="درس" required>
          <select id="ex-subject" value={subjectId} onChange={(e) => setSubjectId(Number(e.target.value))} className={inputClass(false)}>
            <option value={0} disabled>— انتخاب درس —</option>
            {usable.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
        </FormField>
        <div><p className="mb-1.5 text-sm font-bold text-primary">تاریخ امتحان</p><JalaliDateSelect label="تاریخ امتحان" value={examDate} onChange={setExamDate} /></div>
        <div className="grid grid-cols-2 gap-3">
          <FormField id="ex-start" label="ساعت شروع" required><input id="ex-start" type="time" dir="ltr" value={startTime} onChange={(e) => setStart(e.target.value)} className={inputClass(false)} /></FormField>
          <FormField id="ex-end" label="ساعت پایان" required><input id="ex-end" type="time" dir="ltr" value={endTime} onChange={(e) => setEnd(e.target.value)} className={inputClass(false)} /></FormField>
        </div>
        <FormField id="ex-desc" label="توضیح" hint="اختیاری"><textarea id="ex-desc" rows={3} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass(false)} /></FormField>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl px-5 py-2.5 text-sm font-bold ring-1 ring-primary/20">انصراف</button>
          <button disabled={save.isPending} className="rounded-xl bg-primary px-6 py-2.5 text-sm font-bold text-white hover:bg-primary/90 disabled:opacity-60">{save.isPending ? "در حال ذخیره…" : "ذخیره"}</button>
        </div>
      </form>
    </Modal>
  );
}

/** «برنامهٔ امتحانات». Needs MANAGE_EXAMS (the server checks it). */
export default function AdminExams() {
  const can = useCan();
  const classes = useAdminClasses();
  const [classId, setClassId] = useState<number | null>(null);
  const { data, isLoading, isError, refetch } = useAdminExams(classId);
  const del = useDeleteExam();
  const toast = useToast();
  const [editing, setEditing] = useState<ExamRow | "new" | null>(null);

  async function remove(e: ExamRow) {
    if (!window.confirm(`امتحان «${e.subject}» (${e.className}) حذف شود؟`)) return;
    try { await del.mutateAsync(e.id); toast("success", "امتحان حذف شد"); } catch (err) { toast("error", msg(err, "حذف انجام نشد")); }
  }

  return (
    <>
      <PanelTitle title="برنامهٔ امتحانات" subtitle={data ? `${data.length} امتحان` : undefined} action={can("EXAMS_CREATE") ? <button onClick={() => setEditing("new")} className="rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white hover:bg-primary/90">+ امتحان جدید</button> : undefined} />
      <div className="mb-5 max-w-sm">
        <FormField id="exf-class" label="نمایش امتحانات کلاس">
          <select id="exf-class" value={classId ?? ""} onChange={(e) => setClassId(e.target.value ? Number(e.target.value) : null)} className={inputClass(false)}>
            <option value="">همهٔ کلاس‌ها</option>
            {classes.data?.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.academicYear})</option>)}
          </select>
        </FormField>
      </div>
      {isLoading ? <Skeleton className="h-64" /> : isError || !data ? <ErrorState onRetry={() => refetch()} /> : !data.length ? <EmptyState>امتحانی ثبت نشده است.</EmptyState> : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[640px]">
            <thead><tr className="border-b border-primary/10"><th className={th}>تاریخ</th><th className={th}>ساعت</th><th className={th}>کلاس</th><th className={th}>درس</th><th className={th}>توضیح</th><th className={th}></th></tr></thead>
            <tbody>
              {data.map((e) => (
                <tr key={e.id} className="border-b border-primary/5 last:border-0">
                  <td className={td}>{formatDate(e.examDate)}</td>
                  <td className={td}><span dir="ltr">{formatTime(e.startTime)} – {formatTime(e.endTime)}</span></td>
                  <td className={td}>{e.className}</td>
                  <td className={`${td} font-bold`}>{e.subject}</td>
                  <td className={`${td} text-ink/65`}>{e.description ?? "—"}</td>
                  <td className={`${td} whitespace-nowrap`}>
                    {can("EXAMS_EDIT") && <button className={btn} onClick={() => setEditing(e)}>ویرایش</button>}
                    {can("EXAMS_DELETE") && <button className={`${btn} ms-2 text-red-700`} onClick={() => remove(e)}>حذف</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {editing && <ExamModal exam={editing === "new" ? null : editing} defaultClassId={classId} onClose={() => setEditing(null)} />}
    </>
  );
}
