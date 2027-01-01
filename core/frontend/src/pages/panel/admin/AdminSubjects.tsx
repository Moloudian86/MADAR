import { FormEvent, useState } from "react";
import { useCan } from "../../../auth/AuthContext";
import { Badge, Card, PanelTitle } from "../../../components/panel/PanelUi";
import FormField, { inputClass } from "../../../components/ui/FormField";
import Modal from "../../../components/ui/Modal";
import { EmptyState, ErrorState, Skeleton } from "../../../components/ui/States";
import { useToast } from "../../../components/ui/Toast";
import { FormError } from "../../../lib/api";
import { useAdminSubjects, useSaveSubject, useGradeLabel, useGradeChoices } from "../../../hooks/usePanelApi";
import { AdminSubject } from "../../../panelTypes";

const th = "px-4 py-3 text-start text-xs font-bold text-ink/60";
const td = "px-4 py-3 text-sm";
const btn = "rounded-lg px-3 py-1.5 text-xs font-bold ring-1 ring-primary/20 hover:bg-primary/5 disabled:opacity-50";
const msg = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

function SubjectModal({ subject, onClose }: { subject: AdminSubject | null; onClose: () => void }) {
  const gradeName = useGradeLabel();
  const grades = useGradeChoices(subject?.gradeLevel);
  const save = useSaveSubject();
  const toast = useToast();
  const [title, setTitle] = useState(subject?.title ?? "");
  const [grade, setGrade] = useState<string>(subject?.gradeLevel === null || subject === null ? "" : String(subject.gradeLevel));
  const [isActive, setIsActive] = useState(subject?.isActive ?? true);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (title.trim().length < 2) { setError("نام درس باید حداقل ۲ حرف باشد"); return; }
    try {
      await save.mutateAsync({ id: subject?.id, body: { title: title.trim(), gradeLevel: grade ? Number(grade) : null, isActive } });
      toast("success", subject ? "درس ذخیره شد" : "درس ایجاد شد");
      onClose();
    } catch (err) {
      setError(msg(err, "ذخیره انجام نشد"));
    }
  }

  return (
    <Modal title={subject ? "ویرایش درس" : "درس جدید"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <FormField id="sb-title" label="نام درس" required><input id="sb-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} className={inputClass(false)} /></FormField>
        <FormField id="sb-grade" label="پایهٔ مجاز" hint="یا همهٔ پایه‌ها، یا فقط یک پایه">
          <select id="sb-grade" value={grade} onChange={(e) => setGrade(e.target.value)} className={inputClass(false)}>
            <option value="">همهٔ پایه‌ها</option>
            {grades.data?.map((g) => <option key={g.level} value={g.level}>فقط پایهٔ {g.name}{g.isActive ? "" : " (غیرفعال)"}</option>)}
          </select>
        </FormField>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> فعال (برای برنامهٔ جدید و امتحان جدید قابل انتخاب باشد)</label>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl px-5 py-2.5 text-sm font-bold ring-1 ring-primary/20">انصراف</button>
          <button disabled={save.isPending} className="rounded-xl bg-primary px-6 py-2.5 text-sm font-bold text-white hover:bg-primary/90 disabled:opacity-60">{save.isPending ? "در حال ذخیره…" : "ذخیره"}</button>
        </div>
      </form>
    </Modal>
  );
}

/** «مدیریت درس‌ها». Needs MANAGE_SUBJECTS (the server checks it). Subjects are never deleted, only deactivated. */
export default function AdminSubjects() {
  const gradeName = useGradeLabel();
  const can = useCan();
  const { data, isLoading, isError, refetch } = useAdminSubjects();
  const save = useSaveSubject();
  const toast = useToast();
  const [editing, setEditing] = useState<AdminSubject | "new" | null>(null);

  async function toggle(s: AdminSubject) {
    try { await save.mutateAsync({ id: s.id, body: { isActive: !s.isActive } }); toast("success", s.isActive ? "درس غیرفعال شد" : "درس فعال شد"); } catch (err) { toast("error", msg(err, "تغییر وضعیت انجام نشد")); }
  }

  return (
    <>
      <PanelTitle title="مدیریت درس‌ها" subtitle={data ? `${data.length} درس` : undefined} action={can("SUBJECTS_CREATE") ? <button onClick={() => setEditing("new")} className="rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white hover:bg-primary/90">+ درس جدید</button> : undefined} />
      {isLoading ? <Skeleton className="h-64" /> : isError || !data ? <ErrorState onRetry={() => refetch()} /> : !data.length ? <EmptyState>هنوز درسی ثبت نشده است.</EmptyState> : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[560px]">
            <thead><tr className="border-b border-primary/10"><th className={th}>نام درس</th><th className={th}>پایهٔ مجاز</th><th className={th}>وضعیت</th><th className={th}></th></tr></thead>
            <tbody>
              {data.map((s) => (
                <tr key={s.id} className="border-b border-primary/5 last:border-0">
                  <td className={`${td} font-bold`}>{s.title}</td>
                  <td className={td}>{s.gradeLevel === null ? "همهٔ پایه‌ها" : `پایهٔ ${gradeName(s.gradeLevel)}`}</td>
                  <td className={td}><Badge className={s.isActive ? "bg-ok/15 text-emerald-700" : "bg-red-100 text-red-700"}>{s.isActive ? "فعال" : "غیرفعال"}</Badge></td>
                  <td className={`${td} whitespace-nowrap`}>
                    {can("SUBJECTS_EDIT") && <button className={btn} onClick={() => setEditing(s)}>ویرایش</button>}
                    {can("SUBJECTS_EDIT") && <button className={`${btn} ms-2`} disabled={save.isPending} onClick={() => toggle(s)}>{s.isActive ? "غیرفعال کردن" : "فعال کردن"}</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {editing && <SubjectModal subject={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
