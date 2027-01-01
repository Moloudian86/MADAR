import { FormEvent, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useCan } from "../../../auth/AuthContext";
import { Badge, Card, PanelTitle } from "../../../components/panel/PanelUi";
import FormField, { inputClass } from "../../../components/ui/FormField";
import JalaliDateSelect from "../../../components/ui/JalaliDateSelect";
import Modal from "../../../components/ui/Modal";
import Pagination from "../../../components/ui/Pagination";
import { EmptyState, ErrorState, Skeleton } from "../../../components/ui/States";
import { useToast } from "../../../components/ui/Toast";
import { SubjectGate, categoryCards, onlineLines, useSubjectParam } from "../../../components/panel/SubjectCards";
import { useCancelOnlineSession, useCompleteOnlineSession, useOnlineClassLists, useOnlineOptions, loadSkyroomRooms, useOnlineRoom, useOnlineRooms, useOnlineSessions, useSaveOnlineRoom, useSaveOnlineSession, useSetOnlineRoomActive, useSubjectCategories } from "../../../hooks/usePanelApi";
import { formatDate, formatNumber, formatTime } from "../../../lib/format";
import { todayIso } from "../../../lib/jalali";
import { OnlinePlatform, OnlineRoomRow, OnlineSessionPhase, OnlineSessionRow, OnlineSessionStatus, OnlineSessionWarning, SkyroomRoomOption } from "../../../panelTypes";

const th = "px-4 py-3 text-start text-xs font-bold text-ink/60";
const td = "px-4 py-3 text-sm";
const btn = "rounded-lg px-3 py-1.5 text-xs font-bold ring-1 ring-primary/20 hover:bg-primary/5 disabled:opacity-50";
const msg = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

const PLATFORMS: { value: OnlinePlatform; label: string }[] = [
  { value: "SKYROOM", label: "اسکای‌روم (Skyroom)" },
  { value: "FANOTECH", label: "فن‌آوا‌تک (Fanotech)" },
  { value: "OTHER", label: "سایر (Other)" },
];
const platformName = (p: OnlinePlatform, label: string | null) => (p === "OTHER" ? label || "سایر" : PLATFORMS.find((x) => x.value === p)!.label);

const PHASES: Record<OnlineSessionPhase, { label: string; cls: string }> = {
  UPCOMING: { label: "برنامه‌ریزی‌شده", cls: "bg-sky-50 text-sky-700" },
  ACTIVE: { label: "در حال برگزاری", cls: "bg-emerald-50 text-emerald-700" },
  ENDED: { label: "پایان‌یافته", cls: "bg-slate-100 text-slate-600" },
  COMPLETED: { label: "برگزار شد", cls: "bg-emerald-50 text-emerald-700" },
  CANCELLED: { label: "لغو شد", cls: "bg-red-50 text-red-700" },
};

/**
 * Turns the server's refusal to switch off a room that still has sessions to come into a plain sentence.
 * (The server text mentions an API-only confirmation flag, which a person using this page must never be told about.)
 */
function deactivateMessage(e: unknown): string {
  const m = msg(e, "غیرفعال‌سازی انجام نشد");
  if (/جلسهٔ برنامه‌ریزی‌شده/.test(m)) {
    const n = m.match(/(\d+)\s*جلسه/)?.[1];
    return `این اتاق هنوز ${n ? `${formatNumber(Number(n))} ` : ""}جلسهٔ آینده یا در حال برگزاری دارد و غیرفعال نمی‌شود. ابتدا آن جلسه‌ها را لغو کنید یا به اتاق دیگری ببرید.`;
  }
  return m;
}

/** Create / edit one room. The private link and note are loaded ONLY when the user may edit (ONLINE_SESSIONS_EDIT) and are never written anywhere else. */
function RoomModal({ room, onClose }: { room: OnlineRoomRow | null; onClose: () => void }) {
  const can = useCan();
  const options = useOnlineOptions();
  const save = useSaveOnlineRoom();
  const toast = useToast();
  const editing = room !== null;
  const detail = useOnlineRoom(room?.id ?? null, editing && can("ONLINE_SESSIONS_EDIT"));
  if (editing && detail.isLoading) return <Modal title="ویرایش اتاق" onClose={onClose}><Skeleton className="h-48" /></Modal>;
  if (editing && (detail.isError || !detail.data)) return <Modal title="ویرایش اتاق" onClose={onClose}><ErrorState message={msg(detail.error, "اطلاعات اتاق دریافت نشد")} onRetry={() => detail.refetch()} /></Modal>;
  return <RoomForm room={room} detail={detail.data ?? null} options={options.data?.classes ?? []} save={save} toast={toast} onClose={onClose} />;
}

function RoomForm({ room, detail, options, save, toast, onClose }: {
  room: OnlineRoomRow | null;
  detail: { joinUrl?: string; accessNote?: string | null; skyroomRoomId?: number | null } | null;
  options: { id: number; name: string; academicYear: string; rooms: { platform: OnlinePlatform }[] }[];
  save: ReturnType<typeof useSaveOnlineRoom>;
  toast: ReturnType<typeof useToast>;
  onClose: () => void;
}) {
  const [classId, setClassId] = useState<number>(room?.classId ?? 0);
  const [platform, setPlatform] = useState<OnlinePlatform>(room?.platform ?? "SKYROOM");
  const [label, setLabel] = useState(room?.platformLabel ?? "");
  const [title, setTitle] = useState(room?.title ?? "");
  const [joinUrl, setJoinUrl] = useState(detail?.joinUrl ?? "");
  const [note, setNote] = useState(detail?.accessNote ?? "");
  const can = useCan();
  const initialSky = detail?.skyroomRoomId ? String(detail.skyroomRoomId) : "";
  const [skyId, setSkyId] = useState(initialSky);
  const [skyRooms, setSkyRooms] = useState<SkyroomRoomOption[] | null>(null);
  const [skyBusy, setSkyBusy] = useState(false);
  const [error, setError] = useState("");
  const canSky = can("ONLINE_SESSIONS_EDIT") && platform === "SKYROOM";
  async function fetchSkyRooms() {
    setSkyBusy(true); setError("");
    try { setSkyRooms(await loadSkyroomRooms()); } catch (err) { setError(msg(err, "دریافت اتاق‌ها از اسکای‌روم انجام نشد")); } finally { setSkyBusy(false); }
  }
  const taken = new Set(options.find((c) => c.id === classId)?.rooms.map((r) => r.platform) ?? []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (!room && !classId) { setError("کلاس را انتخاب کنید"); return; }
    if (title.trim().length < 2) { setError("عنوان اتاق را وارد کنید"); return; }
    if (platform === "OTHER" && label.trim().length < 2) { setError("برای بستر «سایر» نام بستر را وارد کنید"); return; }
    if (!/^https:\/\//i.test(joinUrl.trim())) { setError("لینک ورود باید با https:// شروع شود"); return; }
    const skyTrim = skyId.trim();
    if (canSky && skyTrim && !/^[1-9]\d{0,9}$/.test(skyTrim)) { setError("شناسهٔ اتاق اسکای‌روم باید یک عدد مثبت باشد"); return; }
    // sent only when this user may see/edit it; empty = disconnect (the manual link is used again)
    const sky = canSky && skyTrim !== initialSky ? { skyroomRoomId: skyTrim ? Number(skyTrim) : null } : {};
    try {
      if (room) {
        await save.mutateAsync({ id: room.id, update: { title: title.trim(), joinUrl: joinUrl.trim(), accessNote: note.trim() || null, ...sky, ...(room.platform === "OTHER" ? { platformLabel: label.trim() } : {}) } });
      } else {
        await save.mutateAsync({ create: { classId, platform, platformLabel: platform === "OTHER" ? label.trim() : null, title: title.trim(), joinUrl: joinUrl.trim(), accessNote: note.trim() || null, ...(canSky && skyTrim ? { skyroomRoomId: Number(skyTrim) } : {}) } });
      }
      toast("success", room ? "اتاق ذخیره شد" : "اتاق ثبت شد");
      onClose();
    } catch (err) {
      setError(msg(err, "ذخیره انجام نشد"));
    }
  }

  return (
    <Modal title={room ? "ویرایش اتاق" : "اتاق جدید"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" autoComplete="off">
        <FormField id="rm-class" label="کلاس" required hint={room ? "کلاس و بستر یک اتاق قابل تغییر نیست؛ برای تغییر آن‌ها اتاق جدید بسازید." : undefined}>
          <select id="rm-class" value={classId} disabled={!!room} onChange={(e) => setClassId(Number(e.target.value))} className={inputClass(false)}>
            <option value={0} disabled>— انتخاب کلاس —</option>
            {options.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.academicYear})</option>)}
          </select>
        </FormField>
        <FormField id="rm-platform" label="بستر" required hint={!room && taken.has(platform) ? "برای این کلاس در این بستر از قبل یک اتاق فعال وجود دارد؛ ابتدا آن را ویرایش یا غیرفعال کنید." : undefined}>
          <select id="rm-platform" value={platform} disabled={!!room} onChange={(e) => setPlatform(e.target.value as OnlinePlatform)} className={inputClass(false)}>
            {PLATFORMS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        </FormField>
        {platform === "OTHER" && (
          <FormField id="rm-label" label="نام بستر" required><input id="rm-label" maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} className={inputClass(false)} placeholder="مثلاً گوگل میت" /></FormField>
        )}
        <FormField id="rm-title" label="عنوان اتاق" required><input id="rm-title" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass(false)} placeholder="مثلاً اتاق ثابت اول الف" /></FormField>
        <FormField id="rm-url" label="لینک ورود" required hint="فقط https؛ این لینک برای هیچ‌کس جز مدیر و کارکنان دارای مجوز ویرایش نمایش داده نمی‌شود.">
          <input id="rm-url" type="url" dir="ltr" inputMode="url" autoComplete="off" maxLength={1000} value={joinUrl} onChange={(e) => setJoinUrl(e.target.value)} className={inputClass(false)} placeholder="https://" />
        </FormField>
        <FormField id="rm-note" label="رمز یا توضیحات خصوصی" hint="اختیاری؛ مثل رمز ورود به اتاق">
          <textarea id="rm-note" rows={2} maxLength={300} autoComplete="off" value={note} onChange={(e) => setNote(e.target.value)} className={inputClass(false)} />
        </FormField>
        {canSky && (
          <FormField id="rm-sky" label="شناسهٔ اتاق در اسکای‌روم" hint="اختیاری؛ با وصل‌کردن، هر معلم و دانش‌آموز با نام واقعی خودش وارد می‌شود. خالی = همان لینک و رمز بالا.">
            <div className="flex gap-2">
              <input id="rm-sky" dir="ltr" inputMode="numeric" value={skyId} onChange={(e) => setSkyId(e.target.value)} className={inputClass(false)} placeholder="مثلاً 1234" />
              <button type="button" disabled={skyBusy} onClick={fetchSkyRooms} className="shrink-0 rounded-xl px-4 py-2 text-sm font-bold ring-1 ring-primary/20 disabled:opacity-60">{skyBusy ? "در حال دریافت…" : "دریافت از اسکای‌روم"}</button>
            </div>
            {skyRooms && (
              <select aria-label="اتاق‌های اسکای‌روم" value={skyId} onChange={(e) => setSkyId(e.target.value)} className={`${inputClass(false)} mt-2`}>
                <option value="">— بدون اتصال —</option>
                {skyRooms.map((r) => <option key={r.id} value={String(r.id)} disabled={r.linkedRoomId !== null && r.linkedRoomId !== room?.id}>{r.name} (#{r.id}){r.linkedRoomId !== null && r.linkedRoomId !== room?.id ? " — به اتاق دیگری وصل است" : ""}</option>)}
              </select>
            )}
          </FormField>
        )}
        {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl px-5 py-2.5 text-sm font-bold ring-1 ring-primary/20">انصراف</button>
          <button disabled={save.isPending} className="rounded-xl bg-primary px-6 py-2.5 text-sm font-bold text-white hover:bg-primary/90 disabled:opacity-60">{save.isPending ? "در حال ذخیره…" : "ذخیره"}</button>
        </div>
      </form>
    </Modal>
  );
}

function ClassFilter({ id, value, onChange }: { id: string; value: number | null; onChange: (v: number | null) => void }) {
  const options = useOnlineOptions();
  return (
    <FormField id={id} label="کلاس">
      <select id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)} className={inputClass(false)}>
        <option value="">همهٔ کلاس‌ها</option>
        {options.data?.classes.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.academicYear})</option>)}
      </select>
    </FormField>
  );
}

function RoomsTab() {
  const can = useCan();
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [classId, setClassId] = useState<number | null>(null);
  const [platform, setPlatform] = useState<OnlinePlatform | "">("");
  const [active, setActive] = useState<"" | "true" | "false">("");
  const [editing, setEditing] = useState<OnlineRoomRow | "new" | null>(null);
  const { data, isLoading, isError, refetch } = useOnlineRooms({ page, classId, platform, active });
  const toggle = useSetOnlineRoomActive();
  const reset = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); };

  async function flip(r: OnlineRoomRow) {
    if (r.isActive && !window.confirm(`اتاق «${r.title}» (${r.className}) غیرفعال شود؟ تا فعال‌سازی دوباره، ورود به جلسه‌های این اتاق ممکن نیست.`)) return;
    try {
      await toggle.mutateAsync({ id: r.id, active: !r.isActive });
      toast("success", r.isActive ? "اتاق غیرفعال شد" : "اتاق فعال شد");
    } catch (err) {
      toast("error", r.isActive ? deactivateMessage(err) : msg(err, "فعال‌سازی انجام نشد"));
    }
  }

  const rooms = data?.data;
  return (
    <>
      <div className="mb-5 flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-56"><ClassFilter id="rf-class" value={classId} onChange={reset(setClassId)} /></div>
        <div className="w-full sm:w-48">
          <FormField id="rf-platform" label="بستر">
            <select id="rf-platform" value={platform} onChange={(e) => reset(setPlatform)(e.target.value as OnlinePlatform | "")} className={inputClass(false)}>
              <option value="">همهٔ بسترها</option>
              {PLATFORMS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          </FormField>
        </div>
        <div className="w-full sm:w-40">
          <FormField id="rf-active" label="وضعیت">
            <select id="rf-active" value={active} onChange={(e) => reset(setActive)(e.target.value as "" | "true" | "false")} className={inputClass(false)}>
              <option value="">همه</option>
              <option value="true">فعال</option>
              <option value="false">غیرفعال</option>
            </select>
          </FormField>
        </div>
        {can("ONLINE_SESSIONS_CREATE") && <button onClick={() => setEditing("new")} className="rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white hover:bg-primary/90 sm:ms-auto">+ اتاق جدید</button>}
      </div>

      {isLoading ? <Skeleton className="h-64" /> : isError || !rooms ? <ErrorState message={msg(undefined, "فهرست اتاق‌ها دریافت نشد")} onRetry={() => refetch()} /> : !rooms.length ? <EmptyState>اتاقی با این فیلترها پیدا نشد.</EmptyState> : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rooms.map((r) => (
            <li key={r.id}>
              <Card className="flex h-full flex-col gap-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-extrabold text-primary">{r.title}</p>
                    <p className="mt-0.5 text-sm text-ink/65">{r.className}</p>
                  </div>
                  <Badge className={r.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}>{r.isActive ? "فعال" : "غیرفعال"}</Badge>
                  {r.platform === "SKYROOM" && (
                    <Badge className={r.skyroomConnected ? "bg-sky-50 text-sky-700" : "bg-amber-50 text-amber-800"}>{r.skyroomConnected ? "ورود اختصاصی" : "لینک عمومی (به اسکای‌روم وصل نشده)"}</Badge>
                  )}
                </div>
                <p className="text-sm text-ink/80">بستر: <span className="font-bold">{platformName(r.platform, r.platformLabel)}</span></p>
                {can("ONLINE_SESSIONS_EDIT") && (
                  <div className="mt-auto flex flex-wrap gap-2 pt-1">
                    <button className={btn} onClick={() => setEditing(r)}>ویرایش</button>
                    <button className={`${btn} ${r.isActive ? "text-red-700" : "text-emerald-700"}`} disabled={toggle.isPending} onClick={() => flip(r)}>{r.isActive ? "غیرفعال‌سازی" : "فعال‌سازی"}</button>
                  </div>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}
      <Pagination meta={data?.meta} onPage={setPage} />
      {editing && <RoomModal room={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

const tehranTime = new Intl.DateTimeFormat("fa-IR", { timeZone: "Asia/Tehran", dateStyle: "medium", timeStyle: "short" });

/** Create / edit one session. The server decides everything that matters (room free, teacher allowed, times) and its message is shown as it is. */
function SessionModal({ session, onClose, onSaved }: { session: OnlineSessionRow | null; onClose: () => void; onSaved: (w: OnlineSessionWarning[]) => void }) {
  const options = useOnlineOptions();
  const save = useSaveOnlineSession();
  const toast = useToast();
  const editing = session !== null;
  const [classId, setClassId] = useState<number>(session?.classId ?? 0);
  const [roomId, setRoomId] = useState<number>(session?.roomId ?? 0);
  const [teacherId, setTeacherId] = useState<number>(session?.teacher?.id ?? 0);
  const [subjectId, setSubjectId] = useState<number>(session?.subject?.id ?? 0);
  const [title, setTitle] = useState(session?.title ?? "");
  const [description, setDescription] = useState(session?.description ?? "");
  const [date, setDate] = useState(session?.tehran.date ?? todayIso());
  const [startTime, setStart] = useState(session?.tehran.startTime ?? "08:00");
  const [endTime, setEnd] = useState(session?.tehran.endTime ?? "09:30");
  const [error, setError] = useState("");
  const lists = useOnlineClassLists(classId);
  const rooms = options.data?.classes.find((c) => c.id === classId)?.rooms ?? [];
  const teachers = lists.data?.teachers ?? [];
  const subjects = lists.data?.subjects ?? [];
  // keep the saved teacher / subject selectable even if they are no longer in the class lists (the server decides if it is still valid)
  const teacherChoices = session?.teacher && !teachers.some((t) => t.id === session.teacher!.id) ? [session.teacher, ...teachers] : teachers;
  const subjectChoices = session?.subject && !subjects.some((x) => x.id === session.subject!.id) ? [session.subject, ...subjects] : subjects;
  const noRoom = !!classId && !editing && !rooms.length;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (!classId) { setError("کلاس را انتخاب کنید"); return; }
    if (!roomId) { setError("اتاق برگزاری را انتخاب کنید"); return; }
    if (!teacherId) { setError("معلم را انتخاب کنید"); return; }
    if (title.trim().length < 2) { setError("عنوان جلسه را وارد کنید"); return; }
    if (endTime <= startTime) { setError("ساعت پایان باید بعد از ساعت شروع باشد"); return; }
    try {
      const common = { title: title.trim(), description: description.trim() || null, teacherId, subjectId: subjectId || null, date, startTime, endTime };
      const res = session
        ? await save.mutateAsync({ id: session.id, update: { ...common, ...(roomId !== session.roomId ? { roomId } : {}) } })
        : await save.mutateAsync({ create: { classId, roomId, ...common } });
      toast("success", session ? "جلسه ذخیره شد" : "جلسه ثبت شد");
      onSaved(res.data.warnings ?? []);
      onClose();
    } catch (err) {
      setError(msg(err, "ذخیره انجام نشد"));
    }
  }

  return (
    <Modal title={session ? "ویرایش جلسه" : "جلسهٔ جدید"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" autoComplete="off">
        <FormField id="ss-class" label="کلاس" required hint={editing ? "کلاس جلسه قابل تغییر نیست؛ برای کلاس دیگر، جلسه را لغو و جلسهٔ جدید ثبت کنید." : undefined}>
          <select id="ss-class" value={classId} disabled={editing} onChange={(e) => { setClassId(Number(e.target.value)); setRoomId(0); setTeacherId(0); setSubjectId(0); }} className={inputClass(false)}>
            <option value={0} disabled>— انتخاب کلاس —</option>
            {options.data?.classes.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.academicYear})</option>)}
          </select>
        </FormField>
        <FormField id="ss-room" label="اتاق برگزاری" required hint={noRoom ? "برای این کلاس اتاق فعالی ثبت نشده است؛ ابتدا در تب «اتاق‌ها» یک اتاق بسازید." : session && !session.roomId ? "این جلسه هنوز به اتاق ثابت وصل نیست؛ یک اتاق انتخاب کنید." : undefined}>
          <select id="ss-room" value={roomId} disabled={!classId} onChange={(e) => setRoomId(Number(e.target.value))} className={inputClass(false)}>
            <option value={0} disabled>— انتخاب اتاق —</option>
            {session?.roomId && !rooms.some((r) => r.id === session.roomId) && <option value={session.roomId}>{session.roomTitle ?? "اتاق فعلی"} (غیرفعال)</option>}
            {rooms.map((r) => <option key={r.id} value={r.id}>{r.title} — {platformName(r.platform, r.platformLabel)}</option>)}
          </select>
        </FormField>
        <FormField id="ss-teacher" label="معلم" required>
          <select id="ss-teacher" value={teacherId} disabled={!classId} onChange={(e) => setTeacherId(Number(e.target.value))} className={inputClass(false)}>
            <option value={0} disabled>{lists.isLoading ? "در حال بارگذاری…" : "— انتخاب معلم —"}</option>
            {teacherChoices.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </FormField>
        <FormField id="ss-subject" label="درس" hint="اختیاری">
          <select id="ss-subject" value={subjectId} disabled={!classId} onChange={(e) => setSubjectId(Number(e.target.value))} className={inputClass(false)}>
            <option value={0}>— بدون درس —</option>
            {subjectChoices.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
          </select>
        </FormField>
        <FormField id="ss-title" label="عنوان جلسه" required><input id="ss-title" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass(false)} /></FormField>
        <FormField id="ss-desc" label="توضیحات" hint="اختیاری"><textarea id="ss-desc" rows={3} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass(false)} /></FormField>
        <div><p className="mb-1.5 text-sm font-bold text-primary">تاریخ جلسه</p><JalaliDateSelect label="تاریخ جلسه" value={date} onChange={setDate} /></div>
        <div className="grid grid-cols-2 gap-3">
          <FormField id="ss-start" label="ساعت شروع" required><input id="ss-start" type="time" dir="ltr" value={startTime} onChange={(e) => setStart(e.target.value)} className={inputClass(false)} /></FormField>
          <FormField id="ss-end" label="ساعت پایان" required><input id="ss-end" type="time" dir="ltr" value={endTime} onChange={(e) => setEnd(e.target.value)} className={inputClass(false)} /></FormField>
        </div>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl px-5 py-2.5 text-sm font-bold ring-1 ring-primary/20">انصراف</button>
          <button disabled={save.isPending || noRoom} className="rounded-xl bg-primary px-6 py-2.5 text-sm font-bold text-white hover:bg-primary/90 disabled:opacity-60">{save.isPending ? "در حال ذخیره…" : "ذخیره"}</button>
        </div>
      </form>
    </Modal>
  );
}

/** Cancelling asks for a reason and keeps the session (status CANCELLED); nothing is deleted. */
function CancelModal({ session, onClose }: { session: OnlineSessionRow; onClose: () => void }) {
  const cancel = useCancelOnlineSession();
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (reason.trim().length < 3) { setError("دلیل لغو را بنویسید"); return; }
    try {
      await cancel.mutateAsync({ id: session.id, reason: reason.trim() });
      toast("success", "جلسه لغو شد");
      onClose();
    } catch (err) {
      setError(msg(err, "لغو انجام نشد"));
    }
  }
  return (
    <Modal title="لغو جلسه" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm leading-7 text-ink/80">جلسهٔ «{session.title}» ({session.className}، {formatDate(session.tehran.date)}) لغو شود؟ جلسه حذف نمی‌شود و با دلیل لغو در فهرست می‌ماند.</p>
        <FormField id="cn-reason" label="دلیل لغو" required><textarea id="cn-reason" rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass(false)} /></FormField>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl px-5 py-2.5 text-sm font-bold ring-1 ring-primary/20">بازگشت</button>
          <button disabled={cancel.isPending} className="rounded-xl bg-red-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-60">{cancel.isPending ? "در حال لغو…" : "لغو جلسه"}</button>
        </div>
      </form>
    </Modal>
  );
}

function SessionsTab() {
  const can = useCan();
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [classId, setClassId] = useState<number | null>(null);
  const [status, setStatus] = useState<OnlineSessionStatus | "">("");
  const [subject, setSubject] = useSubjectParam();
  const categories = useSubjectCategories(["panel", "admin", "online"], "/panel/admin/online-sessions/subject-categories", classId);
  const [editing, setEditing] = useState<OnlineSessionRow | "new" | null>(null);
  const [cancelling, setCancelling] = useState<OnlineSessionRow | null>(null);
  const [warnings, setWarnings] = useState<OnlineSessionWarning[]>([]);
  const { data, isLoading, isError, refetch } = useOnlineSessions({ page, classId, status, subjectId: subject });
  const complete = useCompleteOnlineSession();
  const sessions = data?.data;
  const canEdit = can("ONLINE_SESSIONS_EDIT");

  async function finish(s: OnlineSessionRow) {
    if (!window.confirm(`جلسهٔ «${s.title}» به‌عنوان برگزارشده ثبت شود؟`)) return;
    try { await complete.mutateAsync(s.id); toast("success", "جلسه به‌عنوان برگزارشده ثبت شد"); } catch (err) { toast("error", msg(err, "ثبت انجام نشد")); }
  }

  return (
    <>
      <div className="mb-5 flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-56"><ClassFilter id="sf-class" value={classId} onChange={(v) => { setClassId(v); setPage(1); }} /></div>
        <div className="w-full sm:w-48">
          <FormField id="sf-status" label="وضعیت">
            <select id="sf-status" value={status} onChange={(e) => { setStatus(e.target.value as OnlineSessionStatus | ""); setPage(1); }} className={inputClass(false)}>
              <option value="">همه</option>
              <option value="SCHEDULED">برنامه‌ریزی‌شده</option>
              <option value="COMPLETED">برگزارشده</option>
              <option value="CANCELLED">لغوشده</option>
            </select>
          </FormField>
        </div>
        {can("ONLINE_SESSIONS_CREATE") && <button onClick={() => setEditing("new")} className="rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white hover:bg-primary/90 sm:ms-auto">+ جلسهٔ جدید</button>}
      </div>
      {warnings.length > 0 && (
        <div role="status" className="mb-5 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
          <div className="flex items-start justify-between gap-3">
            <p className="font-bold">جلسه ذخیره شد، اما این معلم هم‌زمان در جلسهٔ دیگری هم هست (فقط هشدار):</p>
            <button onClick={() => setWarnings([])} aria-label="بستن هشدار" className="text-xs font-bold">بستن</button>
          </div>
          <ul className="mt-1 list-disc ps-5">
            {warnings.map((w) => <li key={w.sessionId}>{w.teacherName ?? "معلم"} در «{w.title}» ({w.className}) — {tehranTime.format(new Date(w.startsAt))} تا {tehranTime.format(new Date(w.endsAt))}</li>)}
          </ul>
        </div>
      )}
      <SubjectGate cards={categoryCards(categories.data, onlineLines)} subject={subject} onSubject={(id) => { setSubject(id); setPage(1); }} loading={categories.isLoading} noCards="هنوز درسی برای نمایش وجود ندارد.">
      {isLoading ? <Skeleton className="h-64" /> : isError || !sessions ? <ErrorState onRetry={() => refetch()} /> : !sessions.length ? <EmptyState>جلسه‌ای پیدا نشد.</EmptyState> : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[860px]">
            <thead><tr className="border-b border-primary/10"><th className={th}>تاریخ</th><th className={th}>ساعت</th><th className={th}>کلاس</th><th className={th}>عنوان</th><th className={th}>درس</th><th className={th}>معلم</th><th className={th}>بستر</th><th className={th}>وضعیت</th>{canEdit && <th className={th}></th>}</tr></thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.id} className="border-b border-primary/5 last:border-0">
                  <td className={td}>{formatDate(s.tehran.date)}</td>
                  <td className={`${td} whitespace-nowrap`}><span dir="ltr">{formatTime(s.tehran.startTime)} – {formatTime(s.tehran.endTime)}</span></td>
                  <td className={td}>{s.className}</td>
                  <td className={`${td} font-bold`}>{s.title}</td>
                  <td className={td}>{s.subject?.title ?? "—"}</td>
                  <td className={td}>{s.teacher?.name ?? "—"}</td>
                  <td className={td}>{platformName(s.platform, s.platformLabel)}{s.roomActive === false && <span className="ms-1 text-xs text-red-700">(اتاق غیرفعال)</span>}{s.roomId === null && <span className="ms-1 text-xs text-amber-700">(بدون اتاق ثابت)</span>}</td>
                  <td className={td}><Badge className={PHASES[s.phase].cls}>{PHASES[s.phase].label}</Badge>{s.status === "CANCELLED" && s.cancelReason && <p className="mt-1 max-w-[14rem] text-xs text-ink/60">{s.cancelReason}</p>}</td>
                  {canEdit && (
                    <td className={`${td} whitespace-nowrap`}>
                      {s.status === "SCHEDULED" && (
                        <>
                          <button className={btn} onClick={() => setEditing(s)}>ویرایش</button>
                          {s.phase !== "UPCOMING" && <button className={`${btn} ms-2 text-emerald-700`} disabled={complete.isPending} onClick={() => finish(s)}>ثبت برگزارشد</button>}
                          <button className={`${btn} ms-2 text-red-700`} onClick={() => setCancelling(s)}>لغو</button>
                        </>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      <Pagination meta={data?.meta} onPage={setPage} />
      </SubjectGate>
      {editing && <SessionModal session={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={setWarnings} />}
      {cancelling && <CancelModal session={cancelling} onClose={() => setCancelling(null)} />}
    </>
  );
}

/** «مدیریت کلاس‌های آنلاین»: fixed rooms (create / edit / switch on and off) and the list of sessions. Needs ONLINE_SESSIONS_VIEW; the server checks every action again. */
export default function AdminOnlineClasses() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "sessions" ? "sessions" : "rooms";
  const tabs = [{ key: "rooms", label: "اتاق‌ها" }, { key: "sessions", label: "جلسات" }] as const;
  return (
    <>
      <PanelTitle title="مدیریت کلاس‌های آنلاین" subtitle="هر کلاس برای هر بستر یک اتاق ثابت دارد؛ جلسه‌ها در همان اتاق برگزار می‌شوند." />
      <div role="tablist" aria-label="بخش‌های کلاس آنلاین" className="mb-6 flex gap-2 border-b border-primary/10">
        {tabs.map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} id={`tab-${t.key}`} aria-controls={`panel-${t.key}`}
            onClick={() => setParams(t.key === "rooms" ? {} : { tab: t.key }, { replace: true })}
            className={`-mb-px border-b-2 px-5 py-2.5 text-sm font-bold ${tab === t.key ? "border-primary text-primary" : "border-transparent text-ink/60 hover:text-primary"}`}>
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>{tab === "rooms" ? <RoomsTab /> : <SessionsTab />}</div>
    </>
  );
}
