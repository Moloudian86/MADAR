import { FormEvent, useState } from "react";
import { useCan } from "../../../auth/AuthContext";
import { Card, PanelTitle } from "../../../components/panel/PanelUi";
import FormField, { inputClass } from "../../../components/ui/FormField";
import Modal from "../../../components/ui/Modal";
import { EmptyState, ErrorState, Skeleton } from "../../../components/ui/States";
import { useToast } from "../../../components/ui/Toast";
import { FormError } from "../../../lib/api";
import { formatTime } from "../../../lib/format";
import { WEEKDAY_LABEL, WEEKDAY_ORDER } from "../../../lib/labels";
import { useAdminClasses, useClassSchedule, useClassTeacherOptions, useDeleteSession, useSaveSession, useScheduleSubjects, useGradeLabel } from "../../../hooks/usePanelApi";
import { ScheduleSession, Weekday } from "../../../panelTypes";

const btn = "rounded-lg px-2.5 py-1 text-xs font-bold ring-1 ring-primary/20 hover:bg-primary/5";
const errText = (e: unknown, fallback: string) => (e instanceof FormError || e instanceof Error ? e.message : fallback);

/** Add / edit ONE lesson of a class. The backend checks every rule (times, clashes ...) and its message is shown as it is. */
function SessionModal({ classId, gradeLevel, session, onClose }: { classId: number; gradeLevel: number; session: ScheduleSession | null; onClose: () => void }) {
  const subjects = useScheduleSubjects();
  const teachers = useClassTeacherOptions();
  const save = useSaveSession();
  const toast = useToast();
  const [weekday, setWeekday] = useState<Weekday>(session?.weekday ?? "SATURDAY");
  const [startTime, setStart] = useState(session?.startTime ?? "08:00");
  const [endTime, setEnd] = useState(session?.endTime ?? "09:00");
  const [subjectId, setSubjectId] = useState<number>(session?.subjectId ?? 0);
  const [teacherId, setTeacherId] = useState<number | null>(session?.teacherId ?? null);
  const [error, setError] = useState("");
  const usable = subjects.data?.filter((s) => (s.gradeLevel === null || s.gradeLevel === gradeLevel) && (s.isActive || s.id === session?.subjectId)) ?? [];

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (!subjectId) { setError("درس را انتخاب کنید"); return; }
    if (endTime <= startTime) { setError("ساعت پایان باید بعد از ساعت شروع باشد"); return; }
    try {
      await save.mutateAsync({ classId, id: session?.id, input: { weekday, startTime, endTime, subjectId, teacherId } });
      toast("success", session ? "جلسه ذخیره شد" : "جلسه به برنامه اضافه شد");
      onClose();
    } catch (err) {
      setError(errText(err, "ذخیره انجام نشد"));
    }
  }

  return (
    <Modal title={session ? "ویرایش جلسه" : "جلسهٔ جدید"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <FormField id="se-day" label="روز هفته" required>
          <select id="se-day" value={weekday} onChange={(e) => setWeekday(e.target.value as Weekday)} className={inputClass(false)}>
            {WEEKDAY_ORDER.map((d) => <option key={d} value={d}>{WEEKDAY_LABEL[d]}</option>)}
          </select>
        </FormField>
        <div className="grid grid-cols-2 gap-3">
          <FormField id="se-start" label="ساعت شروع" required><input id="se-start" type="time" dir="ltr" value={startTime} onChange={(e) => setStart(e.target.value)} className={inputClass(false)} /></FormField>
          <FormField id="se-end" label="ساعت پایان" required><input id="se-end" type="time" dir="ltr" value={endTime} onChange={(e) => setEnd(e.target.value)} className={inputClass(false)} /></FormField>
        </div>
        <FormField id="se-subject" label="درس" required>
          {subjects.isLoading ? <Skeleton className="h-11" /> : (
            <select id="se-subject" value={subjectId} onChange={(e) => setSubjectId(Number(e.target.value))} className={inputClass(false)}>
              <option value={0} disabled>— درس را انتخاب کنید —</option>
              {usable.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
            </select>
          )}
        </FormField>
        {subjects.isSuccess && !usable.length && <p className="text-xs text-ink/70">برای این پایه درسی در سیستم ثبت نشده است.</p>}
        <FormField id="se-teacher" label="معلم">
          <select id="se-teacher" value={teacherId ?? ""} onChange={(e) => setTeacherId(e.target.value ? Number(e.target.value) : null)} className={inputClass(false)}>
            <option value="">— بدون معلم —</option>
            {teachers.data?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </FormField>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl px-5 py-2.5 text-sm font-bold ring-1 ring-primary/20">انصراف</button>
          <button disabled={save.isPending} className="rounded-xl bg-primary px-6 py-2.5 text-sm font-bold text-white hover:bg-primary/90 disabled:opacity-60">{save.isPending ? "در حال ذخیره…" : "ذخیره"}</button>
        </div>
      </form>
    </Modal>
  );
}

/** Admin: the weekly timetable of one class, as one column per school day. */
export default function AdminSchedule() {
  const gradeName = useGradeLabel();
  const can = useCan();
  const classes = useAdminClasses();
  const [classId, setClassId] = useState<number | null>(null);
  const schedule = useClassSchedule(classId);
  const del = useDeleteSession();
  const toast = useToast();
  const [editing, setEditing] = useState<ScheduleSession | "new" | null>(null);

  async function remove(s: ScheduleSession) {
    if (!window.confirm(`جلسهٔ «${s.subject}» (${WEEKDAY_LABEL[s.weekday]}) از برنامه حذف شود؟`)) return;
    try { await del.mutateAsync(s.id); toast("success", "جلسه حذف شد"); } catch (err) { toast("error", errText(err, "حذف انجام نشد")); }
  }

  const data = schedule.data;
  return (
    <>
      <PanelTitle
        title="برنامهٔ هفتگی کلاس‌ها"
        subtitle={data ? `${data.class.name} · پایهٔ ${gradeName(data.class.gradeLevel)} · ${data.sessions.length} جلسه` : "یک کلاس را انتخاب کنید"}
        action={classId !== null && data && can("SCHEDULE_EDIT") ? <button onClick={() => setEditing("new")} className="rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white hover:bg-primary/90">+ جلسهٔ جدید</button> : undefined}
      />
      {classes.isLoading ? <Skeleton className="h-12" /> : classes.isError || !classes.data ? <ErrorState onRetry={() => classes.refetch()} /> : !classes.data.length ? <EmptyState>هنوز کلاسی ساخته نشده است. ابتدا از بخش «کلاس‌ها» یک کلاس بسازید.</EmptyState> : (
        <div className="mb-5 max-w-sm">
          <FormField id="sc-class" label="کلاس">
            <select id="sc-class" value={classId ?? ""} onChange={(e) => setClassId(e.target.value ? Number(e.target.value) : null)} className={inputClass(false)}>
              <option value="">— انتخاب کلاس —</option>
              {classes.data.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.academicYear})</option>)}
            </select>
          </FormField>
        </div>
      )}
      {classId !== null && (schedule.isLoading ? <Skeleton className="h-64" /> : schedule.isError || !data ? <ErrorState onRetry={() => schedule.refetch()} /> : !data.sessions.length ? <EmptyState>برای این کلاس هنوز برنامه‌ای ثبت نشده است.</EmptyState> : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
          {WEEKDAY_ORDER.map((day) => (
            <Card key={day} className="p-3">
              <h2 className="mb-2 border-b border-primary/10 pb-2 text-center font-extrabold text-primary">{WEEKDAY_LABEL[day]}</h2>
              <ul className="space-y-2">
                {data.sessions.filter((s) => s.weekday === day).map((s) => (
                  <li key={s.id} className="rounded-xl bg-primary-tint/60 px-3 py-2 text-sm">
                    <p className="text-xs font-bold text-ink/60" dir="ltr">{formatTime(s.startTime)} – {formatTime(s.endTime)}</p>
                    <p className="font-bold">{s.subject}</p>
                    <p className="text-xs text-ink/65">{s.teacher ?? "بدون معلم"}</p>
                    <div className="mt-1.5 flex gap-1.5">
                      {can("SCHEDULE_EDIT") && <button className={btn} onClick={() => setEditing(s)}>ویرایش</button>}
                      {can("SCHEDULE_DELETE") && <button className={`${btn} text-red-700`} onClick={() => remove(s)}>حذف</button>}
                    </div>
                  </li>
                ))}
                {!data.sessions.some((s) => s.weekday === day) && <li className="py-3 text-center text-xs text-ink/40">—</li>}
              </ul>
            </Card>
          ))}
        </div>
      ))}
      {editing && classId !== null && data && <SessionModal classId={classId} gradeLevel={data.class.gradeLevel} session={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
