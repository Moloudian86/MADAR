import { useMemo, useState } from "react";
import { useCan } from "../../../auth/AuthContext";
import { SubjectGate, categoryCards, emptyCategoryText, videoLines } from "../../../components/panel/SubjectCards";
import { PanelTitle } from "../../../components/panel/PanelUi";
import { VideoFormModal, VideoManageList } from "../../../components/panel/VideoManage";
import { inputClass } from "../../../components/ui/FormField";
import { ErrorState, Skeleton } from "../../../components/ui/States";
import { useAdminVideos, useSubjectCategories, useVideoOptions } from "../../../hooks/usePanelApi";

const BASE = "/panel/admin/video-library";

/** Admin: all videos of the school, with filters (class / teacher / lesson / status / title), register, edit, publish / hide, delete. */
export default function AdminVideoLibrary() {
  const can = useCan();
  const options = useVideoOptions();
  const [classId, setClassId] = useState<number | null>(null);
  const [teacherId, setTeacherId] = useState<number | null>(null);
  const [subjectId, setSubjectId] = useState<number | null>(null);
  const [status, setStatus] = useState<"" | "true" | "false">("");
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const videos = useAdminVideos({ classId, teacherId, subjectId, status, q });

  const categories = useSubjectCategories(["panel", "videos"], `${BASE}/subject-categories`, classId); // follows the class filter
  const lessons = useMemo(() => {
    const subjects = new Map<number, string>(); const teachers = new Map<number, string>();
    for (const c of options.data ?? []) for (const s of c.subjects) { subjects.set(s.id, s.title); if (s.teacherId && s.teacherName) teachers.set(s.teacherId, s.teacherName); }
    return { subjects: [...subjects], teachers: [...teachers] };
  }, [options.data]);

  if (options.isLoading) return <Skeleton className="h-64" />;
  if (options.isError) return <ErrorState onRetry={() => options.refetch()} />;
  const classes = options.data ?? [];
  const sel = "rounded-xl bg-white px-3 py-2.5 text-sm ring-1 ring-primary/20";
  const num = (v: string) => (v ? Number(v) : null);

  return (
    <>
      <PanelTitle
        title="مدیریت کتابخانه فیلم‌ها"
        subtitle="فیلم‌های ضبط‌شدهٔ کلاس‌ها که در آپارات میزبانی می‌شوند. در سایت مدرسه فقط شناسهٔ فیلم و اطلاعات متنی نگهداری می‌شود."
        action={can("VIDEO_LIBRARY_CREATE") && <button type="button" onClick={() => setAdding(true)} className="rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white hover:bg-primary/90">ثبت فیلم جدید</button>}
      />
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <select aria-label="فیلتر کلاس" value={classId ?? ""} onChange={(e) => setClassId(num(e.target.value))} className={sel}><option value="">همهٔ کلاس‌ها</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select aria-label="فیلتر معلم" value={teacherId ?? ""} onChange={(e) => setTeacherId(num(e.target.value))} className={sel}><option value="">همهٔ معلم‌ها</option>{lessons.teachers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
        <select aria-label="فیلتر درس" value={subjectId ?? ""} onChange={(e) => setSubjectId(num(e.target.value))} className={sel}><option value="">همهٔ درس‌ها</option>{lessons.subjects.map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select>
        <select aria-label="فیلتر وضعیت" value={status} onChange={(e) => setStatus(e.target.value as "" | "true" | "false")} className={sel}><option value="">همهٔ وضعیت‌ها</option><option value="true">منتشرشده</option><option value="false">منتشر نشده</option></select>
        <input aria-label="جستجوی عنوان" placeholder="جستجوی عنوان…" value={q} onChange={(e) => setQ(e.target.value)} className={inputClass(false)} />
      </div>
      <SubjectGate cards={categoryCards(categories.data, videoLines)} subject={subjectId} onSubject={setSubjectId} loading={categories.isLoading} noCards="هنوز درسی برای نمایش وجود ندارد.">
      {videos.isLoading ? <Skeleton className="h-40" /> : videos.isError ? <ErrorState onRetry={() => videos.refetch()} /> : (
        <VideoManageList base={BASE} videos={videos.data ?? []} classes={classes} showTeacher canEdit={can("VIDEO_LIBRARY_EDIT")} canDelete={can("VIDEO_LIBRARY_DELETE")} emptyText={emptyCategoryText} />
      )}
      </SubjectGate>
      {adding && <VideoFormModal base={BASE} classes={classes.filter((c) => c.subjects.length > 0)} video={null} onClose={() => setAdding(false)} />}
    </>
  );
}
