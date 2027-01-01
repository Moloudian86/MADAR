import { useContext, useMemo } from "react";
import { OverviewContext } from "../../../components/panel/OverviewContext";
import { SubjectGate, categoryCards, emptyCategoryText, useSubjectParam, videoLines } from "../../../components/panel/SubjectCards";
import { Card, PanelTitle } from "../../../components/panel/PanelUi";
import AparatPlayer from "../../../components/panel/AparatPlayer";
import { EmptyState, ErrorState, Skeleton } from "../../../components/ui/States";
import { studentBase, useStudentVideos, useSubjectCategories } from "../../../hooks/usePanelApi";
import { formatDate } from "../../../lib/format";

/** Published recorded lessons of the student's OWN class (the server decides which; nothing is filtered here), grouped by lesson. */
export default function StudentVideoLibrary() {
  const childId = useContext(OverviewContext)?.student.id ?? null; // parent view: the chosen child's videos
  const q = useStudentVideos(childId);
  const [subject, setSubject] = useSubjectParam();
  const categories = useSubjectCategories(["panel", "videos"], `${studentBase(childId)}/video-library/subject-categories`);
  const groups = useMemo(() => {
    const m = new Map<string, NonNullable<typeof q.data>>();
    for (const v of (q.data ?? []).filter((x) => subject === null || x.subjectId === subject)) m.set(v.subjectTitle, [...(m.get(v.subjectTitle) ?? []), v]);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "fa"));
  }, [q.data, subject]);

  if (q.isLoading) return <Skeleton className="h-64" />;
  if (q.isError) return <ErrorState onRetry={() => q.refetch()} />;
  return (
    <>
      <PanelTitle title="فیلم‌های آموزشی" subtitle="فیلم کلاس‌های ضبط‌شدهٔ کلاس، به تفکیک درس. فیلم‌ها از آپارات پخش می‌شوند." />
      <SubjectGate cards={categoryCards(categories.data, videoLines)} subject={subject} onSubject={setSubject} loading={categories.isLoading} noCards="هنوز درسی برای این کلاس تعریف نشده است.">
      {!groups.length ? <EmptyState>{emptyCategoryText}</EmptyState> : (
        <div className="space-y-8">
          {groups.map(([subject, items]) => (
            <section key={subject} aria-label={subject}>
              <div className="grid gap-4 md:grid-cols-2">
                {items.map((v) => (
                  <Card key={v.id} className="space-y-3">
                    <AparatPlayer hash={v.aparatHash} title={v.title} />
                    <div>
                      <h3 className="break-words font-bold text-primary">{v.title}</h3>
                      <p className="mt-0.5 text-xs text-ink/60">{formatDate(v.createdAt)}</p>
                      {v.description && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-ink/80">{v.description}</p>}
                    </div>
                  </Card>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
      </SubjectGate>
    </>
  );
}
