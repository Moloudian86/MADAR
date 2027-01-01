import { EmptyState } from "../ui/States";
import { formatDate, formatTime } from "../../lib/format";
import { ExamRow } from "../../panelTypes";

/** Read-only exam timetable (student, parent and teacher panels): one card per exam, in date order. */
export default function ExamList({ exams, showClass = false, empty }: { exams: ExamRow[]; showClass?: boolean; empty: string }) {
  if (!exams.length) return <EmptyState>{empty}</EmptyState>;
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {exams.map((e) => (
        <li key={e.id} className="rounded-2xl bg-white p-4 ring-1 ring-primary/10">
          <p className="font-extrabold text-primary">{e.subject}</p>
          <p className="mt-1 text-sm">{formatDate(e.examDate)}</p>
          <p className="text-sm text-ink/70" dir="ltr">{formatTime(e.startTime)} – {formatTime(e.endTime)}</p>
          {showClass && <p className="mt-1 text-xs font-bold text-ink/60">{e.className}</p>}
          {e.description && <p className="mt-2 text-xs text-ink/65">{e.description}</p>}
        </li>
      ))}
    </ul>
  );
}
