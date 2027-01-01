import { useState } from "react";
import { useCan } from "../../../auth/AuthContext";
import Chips from "../../../components/ui/Chips";
import Modal from "../../../components/ui/Modal";
import Pagination from "../../../components/ui/Pagination";
import { EmptyState, ErrorState, Skeleton } from "../../../components/ui/States";
import { useToast } from "../../../components/ui/Toast";
import { inputClass } from "../../../components/ui/FormField";
import { Badge, PanelTitle } from "../../../components/panel/PanelUi";
import { useClassesOfGrade, useEnrollments, useUpdateEnrollment, useGradeLabel } from "../../../hooks/usePanelApi";
import { FormError } from "../../../lib/api";
import { formatDate, formatTime } from "../../../lib/format";
import { normalizeDigits } from "../../../lib/validators";
import { EnrollmentApproval, EnrollmentRow, EnrollmentStatus } from "../../../panelTypes";

const STATUS_LABEL: Record<EnrollmentStatus, string> = { PENDING: "در انتظار بررسی", APPROVED: "تأییدشده", REJECTED: "ردشده" };
const STATUS_STYLE: Record<EnrollmentStatus, string> = { PENDING: "bg-accent/20 text-accent-dark", APPROVED: "bg-ok/15 text-emerald-700", REJECTED: "bg-red-100 text-red-700" };

/** Shown after "تأیید": what was created. The password is visible ONLY now (the server keeps just a hash). */
function ApprovalResult({ approval, message, onClose }: { approval: EnrollmentApproval; message: string; onClose: () => void }) {
  const gradeName = useGradeLabel();
  const [copied, setCopied] = useState(false);
  const { student, credentials, parent, parentCredentials, parentWarning } = approval;

  async function copy() {
    if (!credentials && !parentCredentials) return;
    const lines = [
      credentials && `نام کاربری (کد ملی): ${credentials.username}\nرمز اولیهٔ دانش‌آموز (کد ملی): ${credentials.temporaryPassword}\nکد دانش‌آموزی: ${credentials.studentCode}`,
      parentCredentials && `${parentCredentials.username ? `نام کاربری والد (کد ملی): ${parentCredentials.username}` : `موبایل والد: ${parentCredentials.phone}`}\nرمز موقت والد: ${parentCredentials.temporaryPassword}`,
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join("\n\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard blocked: the text can still be selected by hand */ }
  }

  return (
    <Modal title={approval.alreadyApproved ? "این درخواست قبلاً تأیید شده بود" : "درخواست با موفقیت تأیید شد"} onClose={onClose}>
      <p role="status" className={`rounded-xl px-4 py-3 text-sm font-bold ${approval.alreadyApproved ? "bg-primary-tint text-primary" : "bg-ok/15 text-emerald-700"}`}>{message}</p>
      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
        <div><dt className="text-ink/60">دانش‌آموز</dt><dd className="mt-0.5 font-bold">{student.firstName} {student.lastName}</dd></div>
        <div><dt className="text-ink/60">پایه / کلاس</dt><dd className="mt-0.5 font-bold">پایهٔ {gradeName(student.gradeLevel)}{student.className ? ` — ${student.className}` : " — بدون کلاس"}</dd></div>
        <div className="sm:col-span-2"><dt className="text-ink/60">کد دانش‌آموزی (نام کاربری ورود)</dt><dd dir="ltr" className="mt-0.5 select-all text-start font-mono text-lg font-bold text-primary">{student.studentCode}</dd></div>
      </dl>
      {credentials ? (
        <div className="mt-4 rounded-2xl bg-primary-tint/60 p-4 text-sm">
          <p className="text-ink/70">نام کاربری ورود: <span dir="ltr" className="font-mono font-bold">{credentials.username}</span> (کد ملی). رمز اولیه نیز همان کد ملی است:</p>
          <p dir="ltr" className="mt-1 select-all text-start font-mono text-xl font-bold">{credentials.temporaryPassword}</p>
          <p className="mt-2 rounded-lg bg-accent/15 px-3 py-2 text-xs leading-6 text-accent-dark">این رمز فقط همین یک بار نمایش داده می‌شود و در جایی ذخیره نشده است. همین حالا آن را به خانواده بدهید.</p>
        </div>
      ) : (
        <p className="mt-4 text-sm text-ink/65">حساب دانش‌آموز از قبل وجود دارد؛ رمز جدیدی ساخته نشد.</p>
      )}
      {parent && (
        parentCredentials ? (
          <div className="mt-4 rounded-2xl bg-primary-tint/60 p-4 text-sm">
            <p className="text-ink/70">حساب والد ({parent.firstName} {parent.lastName}) ساخته شد. نام کاربری{parentCredentials.username ? " (کد ملی)" : ""}: <span dir="ltr" className="select-all font-mono font-bold">{parentCredentials.username ?? parentCredentials.phone}</span></p>
            <p className="mt-2 text-ink/70">رمز موقت والد:</p>
            <p dir="ltr" className="mt-1 select-all text-start font-mono text-xl font-bold">{parentCredentials.temporaryPassword}</p>
            <p className="mt-2 rounded-lg bg-accent/15 px-3 py-2 text-xs leading-6 text-accent-dark">این رمز هم فقط همین یک بار نمایش داده می‌شود.</p>
          </div>
        ) : (
          <p className="mt-4 text-sm text-ink/65">
            والد ({parent.firstName} {parent.lastName}، <span dir="ltr">{parent.phone}</span>) {parent.isNew ? "ثبت شد" : "از قبل در سیستم بود و به این دانش‌آموز متصل شد"}؛ رمز جدیدی ساخته نشد و رمز او تغییر نکرد.
          </p>
        )
      )}
      {parentWarning && <p role="alert" className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{parentWarning}</p>}
      {(credentials || parentCredentials) && <button onClick={copy} className="mt-3 rounded-lg px-3 py-1.5 text-xs font-bold text-primary ring-1 ring-primary/30 hover:bg-primary/10">{copied ? "کپی شد ✓" : "کپی همهٔ رمزها"}</button>}
      <button onClick={onClose} className="mt-5 block rounded-xl bg-primary px-7 py-2.5 font-bold text-white hover:bg-primary/90">بستن</button>
    </Modal>
  );
}

function Detail({ row, onClose }: { row: EnrollmentRow; onClose: () => void }) {
  const gradeName = useGradeLabel();
  const canReview = useCan()("ENROLLMENTS_REVIEW"); // «مشاهده» alone only opens the request; approving / rejecting needs «بررسی»
  const update = useUpdateEnrollment();
  const classes = useClassesOfGrade(row.gradeLevel);
  const toast = useToast();
  const [note, setNote] = useState(row.adminNote ?? "");
  const [classId, setClassId] = useState("");
  const [entryYear, setEntryYear] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ approval: EnrollmentApproval; message: string } | null>(null);

  const hasStudent = Boolean(row.student);
  const approvedWithoutStudent = row.status === "APPROVED" && !hasStudent; // approved by the old version, student was never created

  async function approve() {
    const year = normalizeDigits(entryYear.trim());
    if (year && !/^1[3-6]\d{2}$/.test(year)) return setError("سال ورود را مثل 1405 وارد کنید یا خالی بگذارید");
    setError("");
    try {
      const res = await update.mutateAsync({ id: row.id, status: "APPROVED", adminNote: note.trim(), classId: classId ? Number(classId) : null, entryYear: year ? Number(year) : null });
      if (!res.data.approval) throw new FormError("پاسخ سرور ناقص است؛ صفحه را تازه کنید و وضعیت را بررسی کنید");
      setResult({ approval: res.data.approval, message: res.message ?? "درخواست ثبت‌نام تأیید شد و حساب دانش‌آموز ایجاد شد" });
    } catch (err) {
      setError(err instanceof FormError ? err.message : "تأیید انجام نشد");
    }
  }

  async function setStatus(status: "REJECTED" | "PENDING") {
    setError("");
    try {
      await update.mutateAsync({ id: row.id, status, adminNote: note.trim() });
      toast("success", "وضعیت درخواست تغییر کرد");
      onClose();
    } catch (err) {
      setError(err instanceof FormError ? err.message : "تغییر وضعیت انجام نشد");
    }
  }

  if (result) return <ApprovalResult approval={result.approval} message={result.message} onClose={onClose} />;

  const fields: [string, string][] = [
    ["نام", `${row.firstName} ${row.lastName}`], ["کد ملی", formatTime(row.nationalCode)], ["تاریخ تولد", formatDate(row.birthDate)],
    ["پایه", `پایهٔ ${gradeName(row.gradeLevel)}`], ["نام والد", row.fatherName], ["کد ملی والد", row.parentNationalCode ?? "—"], ["تلفن والد", formatTime(row.parentPhone)],
    ["نشانی", row.address], ["سوابق تحصیلی", row.previousEducation ?? "—"], ["توضیحات", row.notes ?? "—"], ["تاریخ ثبت", formatDate(row.createdAt)],
  ];
  return (
    <Modal title={`درخواست ${row.firstName} ${row.lastName}`} onClose={onClose}>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        {fields.map(([k, v]) => <div key={k} className={k === "نشانی" || k === "سوابق تحصیلی" || k === "توضیحات" ? "sm:col-span-2" : ""}><dt className="text-ink/60">{k}</dt><dd className="mt-0.5 font-bold">{v}</dd></div>)}
      </dl>

      {hasStudent ? (
        <div className="mt-5 rounded-2xl bg-ok/10 p-4 text-sm">
          <p className="font-bold text-emerald-700">این درخواست تأیید شده و حساب دانش‌آموز ساخته شده است.</p>
          <p className="mt-1">کد دانش‌آموزی: <span dir="ltr" className="select-all font-mono font-bold">{row.student!.studentCode}</span></p>
          <p className="mt-1 text-xs text-ink/60">رمز موقت در جایی ذخیره نشده و دوباره قابل نمایش نیست.</p>
          <button onClick={onClose} className="mt-3 rounded-xl bg-primary px-6 py-2 font-bold text-white hover:bg-primary/90">بستن</button>
        </div>
      ) : (
        <>
          {approvedWithoutStudent && (
            <p className="mt-5 rounded-xl bg-accent/15 px-4 py-3 text-sm leading-7 text-accent-dark">
              این درخواست قبلاً «تأییدشده» ثبت شده بود ولی دانش‌آموزی برایش ساخته نشده بود. با دکمهٔ «تأیید و ساخت حساب» همین حالا ساخته می‌شود.
            </p>
          )}
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="enr-class" className="block text-sm font-bold text-primary">کلاس (اختیاری)</label>
              <select id="enr-class" value={classId} onChange={(e) => setClassId(e.target.value)} className={`${inputClass(false)} mt-1 appearance-none`}>
                <option value="">بعداً تعیین می‌شود</option>
                {classes.data?.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.academicYear})</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="enr-year" className="block text-sm font-bold text-primary">سال ورود (اختیاری)</label>
              <input id="enr-year" dir="ltr" inputMode="numeric" placeholder="1405" value={entryYear} onChange={(e) => setEntryYear(e.target.value)} className={`${inputClass(false)} mt-1 text-start`} />
            </div>
            <p className="text-xs leading-6 text-ink/60 sm:col-span-2">اگر سال ورود را خالی بگذارید، از سال تحصیلی کلاس (یا سال شمسی جاری) استفاده می‌شود. این سال ابتدای کد دانش‌آموزی است و بعداً تغییر نمی‌کند.</p>
          </div>

          <label htmlFor="admin-note" className="mt-4 block text-sm font-bold text-primary">یادداشت مدیر (اختیاری)</label>
          <textarea id="admin-note" rows={3} maxLength={1000} className={`${inputClass(false)} mt-1`} value={note} onChange={(e) => setNote(e.target.value)} />
          {error && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
          {canReview ? (
          <div className="mt-5 flex flex-wrap gap-3">
            <button disabled={update.isPending} onClick={approve} className="rounded-xl bg-ok px-6 py-2.5 font-bold text-white hover:opacity-90 disabled:opacity-60">{update.isPending ? "در حال ثبت..." : "تأیید و ساخت حساب دانش‌آموز"}</button>
            {row.status !== "REJECTED" && <button disabled={update.isPending} onClick={() => setStatus("REJECTED")} className="rounded-xl bg-red-600 px-6 py-2.5 font-bold text-white hover:opacity-90 disabled:opacity-60">رد</button>}
            {row.status !== "PENDING" && <button disabled={update.isPending} onClick={() => setStatus("PENDING")} className="rounded-xl px-6 py-2.5 font-bold text-primary ring-1 ring-primary/30 hover:bg-primary/10 disabled:opacity-60">بازگرداندن به «در انتظار»</button>}
          </div>
          ) : <p className="mt-5 rounded-xl bg-primary-tint/50 px-4 py-3 text-sm text-ink/70">شما فقط اجازهٔ مشاهدهٔ این درخواست را دارید. برای تأیید یا رد، دسترسی «بررسی، تأیید و رد درخواست» لازم است.</p>}
        </>
      )}
    </Modal>
  );
}

export default function AdminEnrollments() {
  const gradeName = useGradeLabel();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [open, setOpen] = useState<EnrollmentRow | null>(null);
  const { data, isLoading, isError, refetch } = useEnrollments({ page, status });

  return (
    <>
      <PanelTitle title="درخواست‌های ثبت‌نام" subtitle="با تأیید هر درخواست، دانش‌آموز و حساب ورود او ساخته می‌شود" />
      <div className="mb-4">
        <Chips label="فیلتر وضعیت" active={status} onChange={(v) => { setStatus(v); setPage(1); }}
          items={[{ value: "", label: "همه" }, { value: "PENDING", label: "در انتظار" }, { value: "APPROVED", label: "تأییدشده" }, { value: "REJECTED", label: "ردشده" }]} />
      </div>
      {isLoading ? <Skeleton className="h-64" /> : isError || !data ? <ErrorState onRetry={() => refetch()} /> : !data.data.length ? <EmptyState>درخواستی پیدا نشد.</EmptyState> : (
        <>
          <ul className="divide-y divide-primary/10 rounded-2xl bg-white ring-1 ring-primary/10">
            {data.data.map((r) => (
              <li key={r.id}>
                <button onClick={() => setOpen(r)} className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-4 text-start hover:bg-primary-tint/50">
                  <span><span className="font-bold">{r.firstName} {r.lastName}</span><span className="ms-3 text-sm text-ink/60">پایهٔ {gradeName(r.gradeLevel)} — {formatDate(r.createdAt)}</span></span>
                  <span className="flex flex-wrap items-center gap-2">
                    {r.student && <span dir="ltr" className="font-mono text-xs text-ink/60">{r.student.studentCode}</span>}
                    {r.status === "APPROVED" && !r.student && <Badge className="bg-red-100 text-red-700">بدون دانش‌آموز</Badge>}
                    <Badge className={STATUS_STYLE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Pagination meta={data.meta} onPage={setPage} />
        </>
      )}
      {open && <Detail row={open} onClose={() => setOpen(null)} />}
    </>
  );
}
