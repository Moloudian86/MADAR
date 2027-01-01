import { FormEvent, useState } from "react";
import { useCan } from "../../../auth/AuthContext";
import { Badge, Card, PanelTitle } from "../../../components/panel/PanelUi";
import FormField, { inputClass } from "../../../components/ui/FormField";
import Modal from "../../../components/ui/Modal";
import { EmptyState, ErrorState, Skeleton } from "../../../components/ui/States";
import { useToast } from "../../../components/ui/Toast";
import { FormError } from "../../../lib/api";
import { formatNumber } from "../../../lib/format";
import { useAdminClasses, useClassDetail, useClassTeacherOptions, useClassTeachers, useSaveClassTeachers, useHomeroomAllSubjects, useDeleteClass, useMoveStudent, useSaveClass, useGradeLabel, useGradeChoices } from "../../../hooks/usePanelApi";
import { AdminClassRow } from "../../../panelTypes";

const th = "px-4 py-3 text-start text-xs font-bold text-ink/60";
const td = "px-4 py-3 text-sm";
const btn = "rounded-lg px-3 py-1.5 text-xs font-bold ring-1 ring-primary/20 hover:bg-primary/5";
const errText = (e: unknown, fallback: string) => (e instanceof FormError ? e.message : fallback);

/** The school year the new class defaults to (Persian calendar year, e.g. 1405-1406). */
function defaultYear() {
  const y = Number(new Intl.DateTimeFormat("en-u-ca-persian", { year: "numeric" }).format(new Date()).replace(/\D/g, ""));
  return `${y}-${y + 1}`;
}

/** Create / edit one class. */
function ClassFormModal({ cls, onClose }: { cls: AdminClassRow | null; onClose: () => void }) {
  const gradeName = useGradeLabel();
  const grades = useGradeChoices(cls?.gradeLevel);
  const save = useSaveClass();
  const teachers = useClassTeacherOptions();
  const toast = useToast();
  const [name, setName] = useState(cls?.name ?? "");
  const [gradeLevel, setGradeLevel] = useState<number>(cls?.gradeLevel ?? 0);
  const [academicYear, setAcademicYear] = useState(cls?.academicYear ?? defaultYear());
  const [teacherId, setTeacherId] = useState<number | null>(cls?.homeroomTeacherId ?? null);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (!gradeLevel) { setError("پایهٔ کلاس را انتخاب کنید"); return; }
    try {
      await save.mutateAsync({ id: cls?.id, input: { name: name.trim(), gradeLevel, academicYear: academicYear.trim(), homeroomTeacherId: teacherId } });
      toast("success", cls ? "کلاس ذخیره شد" : "کلاس ایجاد شد");
      onClose();
    } catch (err) {
      setError(errText(err, "ذخیره انجام نشد"));
    }
  }

  return (
    <Modal title={cls ? "ویرایش کلاس" : "کلاس جدید"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <FormField id="cl-name" label="نام کلاس" required hint="مثلاً: ششم الف"><input id="cl-name" value={name} onChange={(e) => setName(e.target.value)} className={inputClass(false)} maxLength={60} /></FormField>
        <FormField id="cl-grade" label="پایه" required>
          <select id="cl-grade" value={gradeLevel} onChange={(e) => setGradeLevel(Number(e.target.value))} className={inputClass(false)}>
            <option value={0} disabled>— پایه را انتخاب کنید —</option>
            {grades.data?.map((g) => <option key={g.level} value={g.level}>{g.name}{g.isActive ? "" : " (غیرفعال)"}</option>)}
          </select>
        </FormField>
        <FormField id="cl-year" label="سال تحصیلی" required hint="به صورت ۱۴۰۵-۱۴۰۶ (دو سال پشت‌سرهم)"><input id="cl-year" dir="ltr" value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} className={inputClass(false)} /></FormField>
        <FormField id="cl-teacher" label="معلم کلاس">
          <select id="cl-teacher" value={teacherId ?? ""} onChange={(e) => setTeacherId(e.target.value ? Number(e.target.value) : null)} className={inputClass(false)}>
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

/** Put a student in a class / move him to another class (only classes of his own grade are offered). */
export function MoveStudentModal({ student, onClose }: { student: { id: number; name: string; gradeLevel: number; classId: number | null; className: string | null }; onClose: () => void }) {
  const gradeName = useGradeLabel();
  const classes = useAdminClasses(); // ALL classes: the ones of another grade are shown too, but disabled, so the admin sees WHY
  const sameGrade = classes.data?.filter((c) => c.gradeLevel === student.gradeLevel) ?? [];
  const move = useMoveStudent();
  const toast = useToast();
  const [target, setTarget] = useState<number | null>(student.classId);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await move.mutateAsync({ studentId: student.id, classId: target });
      toast("success", target === null ? "دانش‌آموز از کلاس خارج شد" : "کلاس دانش‌آموز ثبت شد");
      onClose();
    } catch (err) {
      setError(errText(err, "تغییر کلاس انجام نشد"));
    }
  }

  return (
    <Modal title={student.classId ? "تغییر کلاس دانش‌آموز" : "اختصاص به کلاس"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm"><span className="font-bold">{student.name}</span> — پایهٔ {gradeName(student.gradeLevel)}</p>
        <p className="text-sm text-ink/70">کلاس فعلی: <span className="font-bold text-ink">{student.className ?? "ندارد"}</span></p>
        <FormField id="mv-class" label="انتقال به">
          {classes.isLoading ? <Skeleton className="h-11" /> : (
            <select id="mv-class" value={target ?? ""} onChange={(e) => setTarget(e.target.value ? Number(e.target.value) : null)} className={inputClass(false)}>
              <option value="">— بدون کلاس —</option>
              {classes.data?.map((c) => {
                const ok = c.gradeLevel === student.gradeLevel;
                return <option key={c.id} value={c.id} disabled={!ok}>{c.name} ({c.academicYear}){ok ? "" : ` — پایهٔ ${gradeName(c.gradeLevel)}، مناسب این دانش‌آموز نیست`}</option>;
              })}
            </select>
          )}
        </FormField>
        {classes.isError && <p role="alert" className="text-xs font-medium text-red-600">دریافت لیست کلاس‌ها انجام نشد: {classes.error instanceof Error ? classes.error.message : "خطای نامشخص"}</p>}
        {classes.isSuccess && !sameGrade.length && <p className="text-xs text-ink/70">{classes.data.length ? `هیچ کلاسی با پایهٔ ${gradeName(student.gradeLevel)} وجود ندارد (کلاس‌های موجود پایهٔ دیگری دارند). از بخش «کلاس‌ها» پایهٔ کلاس را اصلاح کنید یا کلاس جدیدی با همین پایه بسازید.` : "هنوز کلاسی ساخته نشده است. ابتدا از بخش «کلاس‌ها» یک کلاس بسازید."}</p>}
        {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl px-5 py-2.5 text-sm font-bold ring-1 ring-primary/20">انصراف</button>
          <button disabled={move.isPending || target === student.classId} className="rounded-xl bg-primary px-6 py-2.5 text-sm font-bold text-white hover:bg-primary/90 disabled:opacity-60">{move.isPending ? "در حال ذخیره…" : "ثبت"}</button>
        </div>
      </form>
    </Modal>
  );
}

/** One class: its teacher and its students (with a "change class" action on each). */
function ClassDetailModal({ id, onClose }: { id: number; onClose: () => void }) {
  const gradeName = useGradeLabel();
  const { data, isLoading, isError, refetch } = useClassDetail(id);
  const [moving, setMoving] = useState<{ id: number; name: string; gradeLevel: number; classId: number | null; className: string | null } | null>(null);
  const can = useCan();
  return (
    <Modal title={data ? `کلاس ${data.name}` : "کلاس"} onClose={onClose}>
      {isLoading ? <Skeleton className="h-40" /> : isError || !data ? <ErrorState onRetry={() => refetch()} /> : (
        <>
          <div className="mb-4 space-y-1 text-sm">
            <p>پایه: <b>{gradeName(data.gradeLevel)}</b> · سال تحصیلی: <b dir="ltr">{data.academicYear}</b></p>
            <p>معلم کلاس: <b>{data.homeroomTeacher ?? "تعیین نشده"}</b></p>
            <p>تعداد دانش‌آموزان: <b>{formatNumber(data.studentCount)}</b></p>
          </div>
          {!data.students.length ? <EmptyState>هنوز دانش‌آموزی در این کلاس نیست. از صفحهٔ «دانش‌آموزان» می‌توانید دانش‌آموز اضافه کنید.</EmptyState> : (
            <ol className="divide-y divide-primary/10 rounded-2xl ring-1 ring-primary/10">
              {data.students.map((s, i) => (
                <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                  <span><span className="text-ink/50">{formatNumber(i + 1)}. </span><b>{s.firstName} {s.lastName}</b> <span dir="ltr" className="font-mono text-xs text-ink/55">{s.studentCode}</span>{!s.isActive && <Badge className="ms-2 bg-red-100 text-red-700">غیرفعال</Badge>}</span>
                  {can("CLASSES_EDIT") && <button className={btn} onClick={() => setMoving({ id: s.id, name: `${s.firstName} ${s.lastName}`, gradeLevel: s.gradeLevel, classId: data.id, className: data.name })}>تغییر کلاس</button>}
                </li>
              ))}
            </ol>
          )}
          <ClassTeachersSection classId={data.id} />
          {moving && <MoveStudentModal student={moving} onClose={() => setMoving(null)} />}
        </>
      )}
    </Modal>
  );
}


/** معلمان دروس: teacher of each subject of this class, without needing timetable hours. */
function ClassTeachersSection({ classId }: { classId: number }) {
  const can = useCan();
  const q = useClassTeachers(classId);
  const teachers = useClassTeacherOptions();
  const save = useSaveClassTeachers();
  const homeroomAll = useHomeroomAllSubjects();
  const toast = useToast();
  const [draft, setDraft] = useState<Record<number, number | null>>({});
  if (q.isLoading) return <Skeleton className="mt-4 h-32" />;
  if (q.isError || !q.data) return <p className="mt-4 text-sm text-red-700">دریافت معلمان دروس انجام نشد.</p>;
  const valueOf = (subjectId: number, teacherId: number | null) => (subjectId in draft ? draft[subjectId] : teacherId);
  const dirty = q.data.subjects.some((x) => valueOf(x.subjectId, x.teacherId) !== x.teacherId);
  async function submit() {
    try {
      await save.mutateAsync({ id: classId, assignments: q.data!.subjects.map((x) => ({ subjectId: x.subjectId, teacherId: valueOf(x.subjectId, x.teacherId) })) });
      setDraft({}); toast("success", "معلمان دروس ذخیره شد");
    } catch (err) { toast("error", errText(err, "ذخیره انجام نشد")); }
  }
  async function allHomeroom() {
    try { await homeroomAll.mutateAsync(classId); setDraft({}); toast("success", "معلم کلاس، معلم همهٔ درس‌ها شد"); }
    catch (err) { toast("error", errText(err, "انجام نشد")); }
  }
  return (
    <div className="mt-5">
      <h3 className="mb-1 font-extrabold">معلمان دروس</h3>
      <p className="mb-3 text-xs text-ink/65">برای هر درس معلمش را انتخاب کنید؛ نیازی به ساعت برنامهٔ هفتگی نیست. در دبستان که یک معلم همهٔ درس‌ها را می‌دهد، دکمهٔ زیر را بزنید.</p>
      {!q.data.subjects.length ? <EmptyState>برای این پایه هنوز درسی تعریف نشده است؛ از بخش «درس‌ها» اضافه کنید.</EmptyState> : (
        <ul className="divide-y divide-primary/10 rounded-2xl ring-1 ring-primary/10">
          {q.data.subjects.map((x) => (
            <li key={x.subjectId} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
              <b>{x.title}</b>
              <select aria-label={`معلم ${x.title}`} disabled={!can("CLASSES_EDIT")} value={valueOf(x.subjectId, x.teacherId) ?? ""}
                onChange={(e) => setDraft((d) => ({ ...d, [x.subjectId]: e.target.value ? Number(e.target.value) : null }))}
                className="w-52 rounded-lg px-2 py-1.5 text-sm ring-1 ring-primary/20 focus:outline-none focus:ring-2 focus:ring-primary-soft">
                <option value="">— بدون معلم —</option>
                {teachers.data?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </li>
          ))}
        </ul>
      )}
      {can("CLASSES_EDIT") && q.data.subjects.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button disabled={!dirty || save.isPending} onClick={submit} className="rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white hover:bg-primary/90 disabled:opacity-50">{save.isPending ? "در حال ذخیره…" : "ذخیرهٔ معلمان دروس"}</button>
          <button disabled={!q.data.homeroomTeacherId || homeroomAll.isPending} onClick={allHomeroom} className="rounded-xl px-5 py-2.5 text-sm font-bold ring-1 ring-primary/25 hover:bg-primary/5 disabled:opacity-50">معلم کلاس، معلم همهٔ درس‌هاست</button>
        </div>
      )}
      {!q.data.homeroomTeacherId && <p className="mt-2 text-xs text-ink/60">برای دکمهٔ «معلم همهٔ درس‌ها» ابتدا معلم کلاس را تعیین کنید.</p>}
    </div>
  );
}

/** Admin: the classes of the school. */
export default function AdminClasses() {
  const gradeName = useGradeLabel();
  const can = useCan();
  const { data, isLoading, isError, refetch } = useAdminClasses();
  const del = useDeleteClass();
  const toast = useToast();
  const [editing, setEditing] = useState<AdminClassRow | "new" | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);

  async function remove(c: AdminClassRow) {
    if (!window.confirm(`کلاس «${c.name}» حذف شود؟ (فقط کلاس خالی حذف می‌شود)`)) return;
    try { await del.mutateAsync(c.id); toast("success", "کلاس حذف شد"); } catch (err) { toast("error", errText(err, "حذف انجام نشد")); }
  }

  return (
    <>
      <PanelTitle title="کلاس‌ها" subtitle={data ? `${formatNumber(data.length)} کلاس` : undefined} action={can("CLASSES_CREATE") ? <button onClick={() => setEditing("new")} className="rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white hover:bg-primary/90">+ کلاس جدید</button> : undefined} />
      {isLoading ? <Skeleton className="h-64" /> : isError || !data ? <ErrorState onRetry={() => refetch()} /> : !data.length ? <EmptyState>هنوز کلاسی ساخته نشده است.</EmptyState> : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[680px]">
            <thead><tr className="border-b border-primary/10"><th className={th}>نام کلاس</th><th className={th}>پایه</th><th className={th}>سال تحصیلی</th><th className={th}>معلم کلاس</th><th className={th}>دانش‌آموزان</th><th className={th}></th></tr></thead>
            <tbody>
              {data.map((c) => (
                <tr key={c.id} className="border-b border-primary/5 last:border-0">
                  <td className={`${td} font-bold`}>{c.name}</td>
                  <td className={td}>{gradeName(c.gradeLevel)}</td>
                  <td className={td}><span dir="ltr">{c.academicYear}</span></td>
                  <td className={td}>{c.homeroomTeacher ?? "—"}</td>
                  <td className={td}>{formatNumber(c.studentCount)}</td>
                  <td className={`${td} whitespace-nowrap`}>
                    <div className="flex gap-1.5">
                      <button className={btn} onClick={() => setViewing(c.id)}>دانش‌آموزان و معلمان دروس</button>
                      {can("CLASSES_EDIT") && <button className={btn} onClick={() => setEditing(c)}>ویرایش</button>}
                      {can("CLASSES_DELETE") && <button className={`${btn} text-red-700`} onClick={() => remove(c)}>حذف</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {editing && <ClassFormModal cls={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {viewing !== null && <ClassDetailModal id={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}
