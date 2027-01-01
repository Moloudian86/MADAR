import { FormEvent, useState } from "react";
import { useAuth, useCan } from "../../../auth/AuthContext";
import Modal from "../../../components/ui/Modal";
import { useToast } from "../../../components/ui/Toast";
import { Badge, Card, PanelTitle } from "../../../components/panel/PanelUi";
import Pagination from "../../../components/ui/Pagination";
import { EmptyState, ErrorState, Skeleton } from "../../../components/ui/States";
import { inputClass } from "../../../components/ui/FormField";
import { useAdminParents, useAdminStudents, useSetParentNationalCode, useGradeLabel } from "../../../hooks/usePanelApi";
import { formatDate, formatNumber } from "../../../lib/format";
import { ParentListRow, StudentListRow } from "../../../panelTypes";
import { normalizeDigits } from "../../../lib/validators";
import { MoveStudentModal } from "./AdminClasses";

function SearchBox({ placeholder, onSearch }: { placeholder: string; onSearch: (s: string) => void }) {
  const [text, setText] = useState("");
  return (
    <form onSubmit={(e: FormEvent) => { e.preventDefault(); onSearch(text.trim()); }} className="mb-4 flex gap-2">
      <input aria-label="جستجو" value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} className={`${inputClass(false)} max-w-sm`} />
      <button className="rounded-xl bg-primary px-5 py-2 text-sm font-bold text-white hover:bg-primary/90">جستجو</button>
    </form>
  );
}

const th = "px-4 py-3 text-start text-xs font-bold text-ink/60";
const td = "px-4 py-3 text-sm";

/** Students of the school (real data). The class column also lets the admin assign / change the class. */
export function AdminStudents() {
  const gradeName = useGradeLabel();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [unassigned, setUnassigned] = useState(false);
  const [moving, setMoving] = useState<StudentListRow | null>(null);
  const can = useCan();
  const { data, isLoading, isError, refetch } = useAdminStudents({ page, search, unassigned });
  return (
    <>
      <PanelTitle title="دانش‌آموزان" subtitle={data?.meta ? `${formatNumber(data.meta.total)} دانش‌آموز` : undefined} />
      <SearchBox placeholder="نام، نام خانوادگی یا کد دانش‌آموزی" onSearch={(s) => { setSearch(s); setPage(1); }} />
      <label className="mb-4 flex w-fit items-center gap-2 text-sm"><input type="checkbox" checked={unassigned} onChange={(e) => { setUnassigned(e.target.checked); setPage(1); }} /> فقط دانش‌آموزان بدون کلاس</label>
      {isLoading ? <Skeleton className="h-64" /> : isError || !data ? <ErrorState onRetry={() => refetch()} /> : !data.data.length ? <EmptyState>دانش‌آموزی پیدا نشد.</EmptyState> : (
        <>
          <Card className="overflow-x-auto p-0">
            <table className="w-full min-w-[560px]">
              <thead><tr className="border-b border-primary/10"><th className={th}>کد دانش‌آموزی</th><th className={th}>نام</th><th className={th}>پایه</th><th className={th}>کلاس</th><th className={th}>وضعیت</th><th className={th}></th></tr></thead>
              <tbody>
                {data.data.map((s) => (
                  <tr key={s.id} className="border-b border-primary/5 last:border-0">
                    <td className={td}><span dir="ltr" className="font-mono">{s.studentCode}</span></td>
                    <td className={`${td} font-bold`}>{s.firstName} {s.lastName}</td>
                    <td className={td}>{gradeName(s.gradeLevel)}</td>
                    <td className={td}>{s.className ?? "—"}</td>
                    <td className={td}><Badge className={s.isActive ? "bg-ok/15 text-emerald-700" : "bg-red-100 text-red-700"}>{s.isActive ? "فعال" : "غیرفعال"}</Badge></td>
                    <td className={td}>{can("CLASSES_EDIT") && <button onClick={() => setMoving(s)} className="rounded-lg px-3 py-1.5 text-xs font-bold ring-1 ring-primary/20 hover:bg-primary/5">{s.classId ? "تغییر کلاس" : "اختصاص به کلاس"}</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Pagination meta={data.meta} onPage={setPage} />
        </>
      )}
      {moving && <MoveStudentModal student={{ id: moving.id, name: `${moving.firstName} ${moving.lastName}`, gradeLevel: moving.gradeLevel, classId: moving.classId, className: moving.className }} onClose={() => setMoving(null)} />}
    </>
  );
}

/** The admin gives a parent his national code (= login name). Students / teachers already have theirs from the enrollment / staff form. */
function ParentCodeModal({ parent, onClose }: { parent: ParentListRow; onClose: () => void }) {
  const toast = useToast();
  const save = useSetParentNationalCode();
  const [code, setCode] = useState(parent.nationalCode ?? "");
  const [error, setError] = useState<string | null>(null);
  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const v = normalizeDigits(code.trim());
    if (!/^\d{10}$/.test(v)) return setError("کد ملی باید ۱۰ رقم باشد");
    try {
      const r = await save.mutateAsync({ id: parent.id, nationalCode: v });
      toast("success", r.data.passwordSetToNationalCode ? "کد ملی ثبت شد؛ رمز اولیهٔ والد همان کد ملی است" : "کد ملی ثبت شد؛ رمز فعلی والد تغییر نکرد");
      onClose();
    } catch (err) { setError(err instanceof Error ? err.message : "ثبت انجام نشد"); }
  }
  return (
    <Modal title={`کد ملی ${parent.firstName} ${parent.lastName}`} onClose={onClose}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <p className="text-sm text-ink/70">با این کد ملی وارد می‌شود. اگر هنوز رمز خودش را نگذاشته باشد، رمز اولیه همین کد ملی می‌شود . شمارهٔ موبایل هم برای ورود کار می‌کند.</p>
        <input aria-label="کد ملی والد" dir="ltr" inputMode="numeric" maxLength={10} value={code} onChange={(e) => setCode(e.target.value)} className={`${inputClass(!!error)} text-start`} />
        {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
        <button type="submit" disabled={save.isPending} className="rounded-xl bg-primary px-6 py-3 text-sm font-bold text-white disabled:opacity-60">{save.isPending ? "در حال ثبت…" : "ثبت"}</button>
      </form>
    </Modal>
  );
}

/** Parents of the school (real data). The admin (not staff) can enter a parent's national code. */
export function AdminParents() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const isAdmin = useAuth().user?.role === "ADMIN";
  const [coding, setCoding] = useState<ParentListRow | null>(null);
  const { data, isLoading, isError, refetch } = useAdminParents({ page, search });
  return (
    <>
      <PanelTitle title="والدین" subtitle={data?.meta ? `${formatNumber(data.meta.total)} والد` : undefined} />
      <SearchBox placeholder="نام یا شمارهٔ موبایل" onSearch={(s) => { setSearch(s); setPage(1); }} />
      {isLoading ? <Skeleton className="h-64" /> : isError || !data ? <ErrorState onRetry={() => refetch()} /> : !data.data.length ? <EmptyState>والدی پیدا نشد.</EmptyState> : (
        <>
          <Card className="overflow-x-auto p-0">
            <table className="w-full min-w-[620px]">
              <thead><tr className="border-b border-primary/10"><th className={th}>نام</th><th className={th}>کد ملی (نام کاربری)</th><th className={th}>موبایل</th><th className={th}>فرزندان</th><th className={th}>حساب کاربری</th><th className={th}>ثبت</th></tr></thead>
              <tbody>
                {data.data.map((p) => (
                  <tr key={p.id} className="border-b border-primary/5 last:border-0 align-top">
                    <td className={`${td} font-bold`}>{p.firstName} {p.lastName}</td>
                    <td className={td}>{p.nationalCode ? <span dir="ltr">{p.nationalCode}</span> : isAdmin ? <button type="button" onClick={() => setCoding(p)} className="rounded-lg px-3 py-1.5 text-xs font-bold ring-1 ring-primary/20 hover:bg-primary/5">ثبت کد ملی</button> : <span className="text-ink/50">ثبت نشده</span>}</td>
                    <td className={td}><span dir="ltr">{p.phone}</span></td>
                    <td className={td}>{p.children.length ? p.children.map((c) => <div key={c.studentCode}>{c.name} <span dir="ltr" className="text-xs text-ink/55">{c.studentCode}</span></div>) : "—"}</td>
                    <td className={td}>{!p.hasAccount ? <Badge className="bg-accent/20 text-accent-dark">ندارد</Badge> : <Badge className={p.isActive ? "bg-ok/15 text-emerald-700" : "bg-red-100 text-red-700"}>{p.isActive ? "فعال" : "غیرفعال"}</Badge>}</td>
                    <td className={td}>{formatDate(p.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Pagination meta={data.meta} onPage={setPage} />
        </>
      )}
      {coding && <ParentCodeModal parent={coding} onClose={() => setCoding(null)} />}
    </>
  );
}
