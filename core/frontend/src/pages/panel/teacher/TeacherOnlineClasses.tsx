import { useState } from "react";
import { Badge, Card, PanelTitle } from "../../../components/panel/PanelUi";
import FormField, { inputClass } from "../../../components/ui/FormField";
import Modal from "../../../components/ui/Modal";
import Pagination from "../../../components/ui/Pagination";
import { EmptyState, ErrorState, Skeleton } from "../../../components/ui/States";
import { useToast } from "../../../components/ui/Toast";
import { SubjectGate, categoryCards, emptyCategoryText, onlineLines, useSubjectParam } from "../../../components/panel/SubjectCards";
import { useJoinTeacherOnlineSession, useSubjectCategories, useTeacherClasses, useTeacherOnlineSessions } from "../../../hooks/usePanelApi";
import { formatDate, formatTime } from "../../../lib/format";
import { todayIso } from "../../../lib/jalali";
import { OnlineJoinInfo, OnlinePlatform, OnlineSessionRow } from "../../../panelTypes";

const msg = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
const tehranMoment = new Intl.DateTimeFormat("fa-IR", { timeZone: "Asia/Tehran", weekday: "long", hour: "2-digit", minute: "2-digit" });
const PLATFORM: Record<OnlinePlatform, string> = { SKYROOM: "اسکای‌روم", FANOTECH: "فن‌آوا‌تک", OTHER: "سایر" };
const platformName = (p: OnlinePlatform, label: string | null) => (p === "OTHER" ? label || PLATFORM.OTHER : PLATFORM[p]);

/** What the teacher can see: only API-backed views of "my sessions". The list is cut by the server (his sessions only). */
type View = "upcoming" | "all" | "done" | "cancelled";
const VIEWS: { key: View; label: string }[] = [
  { key: "upcoming", label: "پیش‌رو" },
  { key: "done", label: "برگزارشده" },
  { key: "cancelled", label: "لغوشده" },
  { key: "all", label: "همه" },
];

/** The state text and the button come from what the SERVER says (status, phase, canJoin); the time window is never recomputed here. */
function stateOf(s: OnlineSessionRow): { badge: { label: string; cls: string }; note: string | null; enabled: boolean } {
  if (s.status === "CANCELLED") return { badge: { label: "لغو شده", cls: "bg-red-50 text-red-700" }, note: s.cancelReason, enabled: false };
  if (s.status === "COMPLETED") return { badge: { label: "برگزار شد", cls: "bg-emerald-50 text-emerald-700" }, note: null, enabled: false };
  if (s.canJoin) return { badge: { label: "ورود ممکن است", cls: "bg-emerald-50 text-emerald-700" }, note: null, enabled: true };
  if (s.phase === "ENDED") return { badge: { label: "زمان جلسه پایان یافته", cls: "bg-slate-100 text-slate-600" }, note: null, enabled: false };
  if (s.phase === "UPCOMING") return { badge: { label: "هنوز زمان ورود نرسیده", cls: "bg-sky-50 text-sky-700" }, note: s.joinOpensAt ? `ورود از ${tehranMoment.format(new Date(s.joinOpensAt))} باز می‌شود` : null, enabled: false };
  if (s.roomActive === false) return { badge: { label: "ورود ممکن نیست", cls: "bg-amber-50 text-amber-800" }, note: "اتاق این جلسه غیرفعال است؛ با مدیر مدرسه تماس بگیرید", enabled: false };
  if (s.roomId === null) return { badge: { label: "ورود ممکن نیست", cls: "bg-amber-50 text-amber-800" }, note: "برای این جلسه اتاقی ثبت نشده است؛ با مدیر مدرسه تماس بگیرید", enabled: false };
  return { badge: { label: "ورود ممکن نیست", cls: "bg-amber-50 text-amber-800" }, note: "با مدیر مدرسه تماس بگیرید", enabled: false };
}

/** Shown only after the server handed out the link. It is a plain https link opened in a new tab without access to this page. */
function JoinDialog({ info, onClose }: { info: OnlineJoinInfo; onClose: () => void }) {
  const safe = /^https:\/\//i.test(info.joinUrl);
  return (
    <Modal title="ورود به کلاس آنلاین" onClose={onClose}>
      <div className="space-y-4">
        <p className="font-bold text-primary">{info.title}</p>
        {info.accessNote && (
          <div className="rounded-xl bg-primary/5 px-4 py-3 text-sm">
            <p className="font-bold text-primary">رمز / توضیح ورود</p>
            <p className="mt-1 whitespace-pre-wrap break-words" dir="auto">{info.accessNote}</p>
          </div>
        )}
        {info.platform === "SKYROOM" && info.personalized === false && (
          <p className="rounded-xl bg-amber-50 px-4 py-2 text-xs text-amber-800">ورود اختصاصی برای این اتاق فعال نیست؛ لینک عمومی اتاق باز می‌شود و ممکن است نام خود را بخواهد. به مدیر مدرسه اطلاع دهید.</p>
        )}
        <p className="text-xs text-ink/60">اتاق تا {tehranMoment.format(new Date(info.closesAt))} باز است.</p>
        {safe ? (
          <a href={info.joinUrl} target="_blank" rel="noopener noreferrer" onClick={onClose} className="block rounded-xl bg-primary px-6 py-3 text-center text-sm font-bold text-white hover:bg-primary/90">ورود به کلاس</a>
        ) : (
          <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">لینک این جلسه امن (https) نیست و باز نمی‌شود؛ به مدیر مدرسه اطلاع دهید.</p>
        )}
        <button type="button" onClick={onClose} className="w-full rounded-xl px-5 py-2.5 text-sm font-bold ring-1 ring-primary/20">بستن</button>
      </div>
    </Modal>
  );
}

/** «کلاس‌های آنلاین» in the teacher panel: sees only his own sessions and enters through the safe join URL. No create / edit / cancel / complete. */
export default function TeacherOnlineClasses() {
  const toast = useToast();
  const classes = useTeacherClasses();
  const join = useJoinTeacherOnlineSession();
  const [view, setView] = useState<View>("upcoming");
  const [classId, setClassId] = useState<number | null>(null);
  const [subject, setSubject] = useSubjectParam();
  const categories = useSubjectCategories(["panel", "teacher", "online-sessions"], "/panel/teacher/online-sessions/subject-categories", classId);
  const [page, setPage] = useState(1);
  const [info, setInfo] = useState<OnlineJoinInfo | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const params = {
    page, classId, subjectId: subject,
    status: (view === "upcoming" ? "SCHEDULED" : view === "done" ? "COMPLETED" : view === "cancelled" ? "CANCELLED" : "") as "SCHEDULED" | "COMPLETED" | "CANCELLED" | "",
    from: view === "upcoming" ? todayIso() : "",
    order: (view === "upcoming" ? "asc" : "desc") as "asc" | "desc",
  };
  const { data, isLoading, isError, refetch } = useTeacherOnlineSessions(params);
  const sessions = data?.data;

  async function enter(s: OnlineSessionRow) {
    setBusyId(s.id);
    try {
      setInfo(await join.mutateAsync(s.id));
    } catch (err) {
      toast("error", msg(err, "ورود به کلاس انجام نشد"));
      refetch(); // the state may have changed (window closed, session cancelled)
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <PanelTitle title="کلاس‌های آنلاین" subtitle="جلسه‌های آنلاین کلاس‌های شما؛ ورود فقط در بازهٔ مجاز ممکن است." />
      <div role="group" aria-label="نمایش جلسه‌ها" className="mb-4 flex flex-wrap gap-2">
        {VIEWS.map((v) => (
          <button key={v.key} aria-pressed={view === v.key} onClick={() => { setView(v.key); setPage(1); }}
            className={`rounded-full px-4 py-2 text-sm font-bold ring-1 ${view === v.key ? "bg-primary text-white ring-primary" : "bg-white text-primary ring-primary/20 hover:bg-primary/5"}`}>{v.label}</button>
        ))}
      </div>
      <div className="mb-5 max-w-xs">
        <FormField id="tc-class" label="کلاس">
          <select id="tc-class" value={classId ?? ""} onChange={(e) => { setClassId(e.target.value ? Number(e.target.value) : null); setPage(1); }} className={inputClass(false)}>
            <option value="">همهٔ کلاس‌های من</option>
            {classes.data?.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.academicYear})</option>)}
          </select>
        </FormField>
      </div>

      <SubjectGate cards={categoryCards(categories.data, onlineLines)} subject={subject} onSubject={(id) => { setSubject(id); setPage(1); }} loading={categories.isLoading} noCards="هنوز درسی در کلاسی به شما اختصاص داده نشده است.">
      {isLoading ? <Skeleton className="h-64" /> : isError || !sessions ? <ErrorState onRetry={() => refetch()} /> : !sessions.length ? <EmptyState>{emptyCategoryText}</EmptyState> : (
        <ul className="grid gap-4 md:grid-cols-2">
          {sessions.map((s) => {
            const st = stateOf(s);
            return (
              <li key={s.id}>
                <Card className="flex h-full flex-col gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-extrabold text-primary">{s.title}</p>
                      <p className="mt-0.5 text-sm text-ink/65">{s.className}{s.subject ? ` · ${s.subject.title}` : ""}</p>
                    </div>
                    <Badge className={st.badge.cls}>{st.badge.label}</Badge>
                  </div>
                  <p className="text-sm text-ink/80">
                    {formatDate(s.tehran.date)} · <span dir="ltr">{formatTime(s.tehran.startTime)} – {formatTime(s.tehran.endTime)}</span> · {platformName(s.platform, s.platformLabel)}
                  </p>
                  {s.description && <p className="text-sm text-ink/65">{s.description}</p>}
                  {st.note && <p className="text-xs text-ink/60">{st.note}</p>}
                  {s.status === "SCHEDULED" && (
                    <button disabled={!st.enabled || busyId !== null} onClick={() => enter(s)}
                      className="mt-auto rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50">
                      {busyId === s.id ? "در حال دریافت لینک…" : "ورود به کلاس"}
                    </button>
                  )}
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      <Pagination meta={data?.meta} onPage={setPage} />
      </SubjectGate>
      {info && <JoinDialog info={info} onClose={() => setInfo(null)} />}
    </>
  );
}
