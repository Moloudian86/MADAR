import { useState } from "react";
import { SubjectGate, categoryCards, emptyCategoryText, useSubjectParam, videoLines } from "../../../components/panel/SubjectCards";
import { PanelTitle } from "../../../components/panel/PanelUi";
import { VideoFormModal, VideoManageList } from "../../../components/panel/VideoManage";
import { EmptyState, ErrorState, Skeleton } from "../../../components/ui/States";
import { useSubjectCategories, useTeacherClasses, useTeacherVideos } from "../../../hooks/usePanelApi";

const BASE = "/panel/teacher/video-library";

/** The teacher registers recorded lessons (uploaded by himself to Aparat) for the classes / lessons he teaches, and manages his own videos. */
export default function TeacherVideoLibrary() {
  const classes = useTeacherClasses();
  const videos = useTeacherVideos();
  const [adding, setAdding] = useState(false);
  const [subject, setSubject] = useSubjectParam();
  const categories = useSubjectCategories(["panel", "videos"], `${BASE}/subject-categories`);

  if (classes.isLoading || videos.isLoading) return <Skeleton className="h-64" />;
  if (classes.isError || videos.isError) return <ErrorState onRetry={() => { classes.refetch(); videos.refetch(); }} />;
  const options = (classes.data ?? []).filter((c) => c.subjects.length > 0);
  if (!options.length) return <EmptyState>هنوز درسی در کلاسی به شما اختصاص داده نشده است؛ برای ثبت فیلم با مدیر مدرسه هماهنگ کنید.</EmptyState>;

  return (
    <>
      <PanelTitle
        title="کتابخانه فیلم‌های آموزشی"
        subtitle="فیلم کلاس را خودتان در آپارات بارگذاری کنید و لینک یا کد جاسازی آن را اینجا ثبت کنید. فایل فیلم روی سرور مدرسه ذخیره نمی‌شود."
        action={<button type="button" onClick={() => setAdding(true)} className="rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white hover:bg-primary/90">ثبت فیلم جدید</button>}
      />
      <SubjectGate cards={categoryCards(categories.data, videoLines)} subject={subject} onSubject={setSubject} loading={categories.isLoading} noCards="هنوز درسی در کلاسی به شما اختصاص داده نشده است.">
      <VideoManageList base={BASE} videos={(videos.data ?? []).filter((v) => v.subjectId === subject)} classes={options} showTeacher={false} emptyText={emptyCategoryText} />
      </SubjectGate>
      {adding && <VideoFormModal base={BASE} classes={options} video={null} onClose={() => setAdding(false)} />}
    </>
  );
}
