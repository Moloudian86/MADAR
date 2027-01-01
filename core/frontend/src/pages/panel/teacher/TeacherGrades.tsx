import { useState } from "react";
import Chips from "../../../components/ui/Chips";
import { EmptyState, ErrorState, Skeleton } from "../../../components/ui/States";
import { useToast } from "../../../components/ui/Toast";
import { SubjectGate, useSubjectParam } from "../../../components/panel/SubjectCards";
import { PanelTitle } from "../../../components/panel/PanelUi";
import { useClassGrades, useSaveGradesBatch, useTeacherClasses } from "../../../hooks/usePanelApi";
import { FormError } from "../../../lib/api";
import { EXAM_LABEL, EXAM_ORDER, LEVEL_LABEL, LEVEL_ORDER } from "../../../lib/labels";
import { normalizeDigits } from "../../../lib/validators";
import { formatNumber } from "../../../lib/format";
import { DescriptiveLevel, ExamType, GradeSheetRow } from "../../../panelTypes";
import ClassPicker from "./ClassPicker";

const parseScore = (text: string): number | null | "bad" => {
  const raw = normalizeDigits(text.trim()).replace("٫", ".").replace(",", ".");
  if (raw === "") return null; // empty
  const n = Number(raw);
  return Number.isNaN(n) || n < 0 || n > 20 ? "bad" : n;
};

/**
 * The score table with ONE save button. Typing only changes a draft; nothing is sent until «ثبت نمرات» is pressed, and then only the cells
 * that really changed. A cell that had a saved score and was cleared is a DELETE request (confirmed first); a cell that was empty and stays empty is ignored.
 * Enter never submits: it moves to the same box of the next student. If saving fails, every typed value stays in the boxes.
 */
function GradeSheet({ rows, classId, subjectId, term, mode }: { rows: GradeSheetRow[]; classId: number; subjectId: number; term: number; mode: "DESCRIPTIVE" | "NUMERIC" }) {
  const toast = useToast();
  const save = useSaveGradesBatch();
  const [draft, setDraft] = useState<Record<string, string>>({}); // only the boxes the teacher touched
  const [error, setError] = useState<string | null>(null);
  const key = (studentId: number, t: ExamType) => `${studentId}:${t}`;
  const original = (r: GradeSheetRow, t: ExamType) => mode === "DESCRIPTIVE" ? (r.levels[t] ?? "") : (r.scores[t] === undefined ? "" : String(r.scores[t]));
  const valueOf = (r: GradeSheetRow, t: ExamType) => draft[key(r.studentId, t)] ?? original(r, t);

  type Pending = { k: string; studentId: number; examType: ExamType; score: number | null | "bad"; level: DescriptiveLevel | null; label: string };
  const pending: Pending[] = rows.flatMap((r) => EXAM_ORDER.flatMap((t): Pending[] => {
    const k = key(r.studentId, t);
    if (!(k in draft)) return [];
    if (mode === "DESCRIPTIVE") {
      const level = (draft[k] || null) as DescriptiveLevel | null;
      return level === (r.levels[t] ?? null) ? [] : [{ k, studentId: r.studentId, examType: t, score: null, level, label: "" }];
    }
    const parsed = parseScore(draft[k]);
    const before = r.scores[t];
    if (parsed === "bad") return [{ k, studentId: r.studentId, examType: t, score: "bad", level: null, label: `${EXAM_LABEL[t]} ${r.firstName} ${r.lastName}` }];
    if (parsed === null) return before === undefined ? [] : [{ k, studentId: r.studentId, examType: t, score: null, level: null, label: "" }];
    return parsed === before ? [] : [{ k, studentId: r.studentId, examType: t, score: parsed, level: null, label: "" }];
  }));
  const invalid = pending.filter((p) => p.score === "bad");
  const deletions = pending.filter((p) => p.score === null && p.level === null).length;

  async function submit() {
    if (!pending.length || save.isPending) return;
    if (invalid.length) { setError("نمره باید عددی بین ۰ تا ۲۰ باشد؛ خانه‌های قرمز را اصلاح کنید."); return; }
    if (deletions && !window.confirm(`${formatNumber(deletions)} نمرهٔ ثبت‌شده پاک می‌شود. ادامه می‌دهید؟`)) return;
    setError(null);
    try {
      const changes = pending.map((p) => ({ studentId: p.studentId, examType: p.examType, score: p.score as number | null, level: p.level }));
      await save.mutateAsync({ classId, subjectId, term, changes });
      setDraft((d) => { const n = { ...d }; for (const p of pending) delete n[p.k]; return n; }); // the saved values now come from the server
      toast("success", mode === "DESCRIPTIVE" ? "ارزشیابی‌ها ثبت شد" : "نمره‌ها ثبت شد");
    } catch (err) {
      const m = err instanceof FormError ? err.message : "ثبت نمره‌ها انجام نشد";
      setError(m); // the typed values stay in the boxes
      toast("error", m);
    }
  }

  function moveNext(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault(); // never submit / reload on Enter
    const col = e.currentTarget.dataset.col;
    const boxes = [...(e.currentTarget.form?.querySelectorAll<HTMLInputElement>(`input[data-col="${col}"]`) ?? [])];
    boxes[boxes.indexOf(e.currentTarget) + 1]?.focus();
  }

  const button = (
    <button type="submit" disabled={save.isPending || !pending.length} className="rounded-xl bg-primary px-6 py-2.5 text-sm font-bold text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50">
      {save.isPending ? "در حال ثبت..." : "ثبت نمرات"}
    </button>
  );
  const bar = (
    <div className="flex flex-wrap items-center gap-3">
      {button}
      <span aria-live="polite" className="text-sm text-ink/70">
        {pending.length ? `${formatNumber(pending.length)} تغییر ثبت‌نشده${deletions ? ` (${formatNumber(deletions)} حذف)` : ""}` : "تغییری برای ثبت وجود ندارد"}
      </span>
    </div>
  );

  return (
    <form onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
      <div className="mb-3">{bar}</div>
      {error && <p role="alert" className="mb-3 rounded-xl bg-red-50 px-4 py-3 text-sm font-bold text-red-700">{error}</p>}
      <div className="overflow-x-auto rounded-2xl bg-white ring-1 ring-primary/10">
        <table className="w-full min-w-[34rem] text-sm">
          <thead className="bg-primary-tint text-primary"><tr><th className="p-3 text-start">دانش‌آموز</th>{EXAM_ORDER.map((t) => <th key={t} className="p-3 text-center">{EXAM_LABEL[t]}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.studentId} className="border-t border-primary/10">
                <td className="p-3 font-bold">{r.firstName} {r.lastName}</td>
                {EXAM_ORDER.map((t) => {
                  const k = key(r.studentId, t);
                  const changed = pending.find((p) => p.k === k);
                  return (
                    <td key={t} className="p-3 text-center">
                      {mode === "DESCRIPTIVE" ? (
                        <select aria-label={`${EXAM_LABEL[t]} ${r.firstName} ${r.lastName}`} value={valueOf(r, t)} disabled={save.isPending}
                          onChange={(e) => { setDraft((d) => ({ ...d, [k]: e.target.value })); setError(null); }}
                          className={`w-32 rounded-lg px-2 py-1.5 text-center text-sm ring-1 focus:outline-none focus:ring-2 ${changed ? "bg-amber-50 ring-amber-400" : "ring-primary/20 focus:ring-primary-soft"}`}>
                          <option value="">—</option>
                          {LEVEL_ORDER.map((lv) => <option key={lv} value={lv}>{LEVEL_LABEL[lv]}</option>)}
                        </select>
                      ) : (
                      <input
                        aria-label={`${EXAM_LABEL[t]} ${r.firstName} ${r.lastName}`} data-col={t} inputMode="decimal" dir="ltr" placeholder="—" value={valueOf(r, t)} disabled={save.isPending}
                        onChange={(e) => { setDraft((d) => ({ ...d, [k]: e.target.value })); setError(null); }} onKeyDown={moveNext}
                        className={`w-20 rounded-lg px-2 py-1.5 text-center text-sm ring-1 focus:outline-none focus:ring-2 ${changed?.score === "bad" ? "bg-red-50 ring-red-400" : changed ? "bg-amber-50 ring-amber-400" : "ring-primary/20 focus:ring-primary-soft"}`}
                      />)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > 8 && <div className="mt-3">{bar}</div>}
    </form>
  );
}

export default function TeacherGrades() {
  const classes = useTeacherClasses();
  const [pickedClass, setPickedClass] = useState<number | null>(null);
  const [pickedSubject, setPickedSubject] = useSubjectParam(); // the chosen subject card (?subject=)
  const [term, setTerm] = useState("1");

  const cls = classes.data?.find((c) => c.id === pickedClass) ?? classes.data?.[0];
  const classId = cls?.id ?? null;
  const subjectId = cls?.subjects.find((s) => s.id === pickedSubject)?.id ?? null;
  const sheet = useClassGrades(classId, subjectId, Number(term));

  if (classes.isLoading) return <Skeleton className="h-64" />;
  if (classes.isError) return <ErrorState onRetry={() => classes.refetch()} />;
  if (!classes.data?.length) return <EmptyState>هنوز کلاسی به شما اختصاص داده نشده است.</EmptyState>;

  return (
    <>
      <PanelTitle title="ثبت نمره" subtitle="ارزشیابی هر دانش‌آموز را وارد کنید و در پایان روی «ثبت نمرات» بزنید. خالی‌کردن یک خانهٔ ثبت‌شده یعنی حذف آن پس از ثبت." />
      <div className="mb-5 flex flex-wrap items-end gap-4">
        <div><label htmlFor="class-picker" className="mb-1 block text-sm font-bold text-primary">کلاس</label><ClassPicker classes={classes.data} value={classId} onChange={(id) => { setPickedClass(id); setPickedSubject(null); }} /></div>
        <Chips label="نیمسال" active={term} onChange={setTerm} items={[{ value: "1", label: "نیمسال اول" }, { value: "2", label: "نیمسال دوم" }]} />
      </div>

      {!cls?.subjects.length ? <EmptyState>شما در این کلاس درسی تدریس نمی‌کنید.</EmptyState> : sheet.isError && (sheet.error as Error).message.includes("غیرفعال") ? <EmptyState>ارزشیابی برای این مدرسه غیرفعال است.</EmptyState> : (
        <SubjectGate cards={cls.subjects.map((x) => ({ id: x.id, name: x.title, lines: ["ثبت و ویرایش نمرهٔ دانش‌آموزان"] }))} subject={subjectId} onSubject={setPickedSubject}>
      {sheet.isLoading ? <Skeleton className="h-64" /> : sheet.isError ? <ErrorState message={(sheet.error as Error).message} onRetry={() => sheet.refetch()} /> : !sheet.data?.students.length ? <EmptyState>این کلاس دانش‌آموزی ندارد.</EmptyState> : (
        <GradeSheet key={`${classId}-${subjectId}-${term}`} rows={sheet.data.students} mode={sheet.data.mode} classId={classId!} subjectId={subjectId!} term={Number(term)} />
      )}
        </SubjectGate>
      )}
    </>
  );
}
