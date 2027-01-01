import { ExternalLink, LogOut, Menu, Sparkles, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../auth/AuthContext";
import { useBrand } from "../../hooks/useBrand";
import { useStudentOverview, useGradeLabel } from "../../hooks/usePanelApi";
import { AuthUser } from "../../panelTypes";
import { iconFor, navFor } from "../panel/nav";
import LockedPasswordItem from "../panel/LockedPasswordItem";
import { useFeatureFlags } from "../../hooks/usePanelApi";
import GuardedOutlet from "../panel/GuardedOutlet";


/** The student panel's own sidebar + top bar — vivid, friendly, separate from the navy admin/teacher/parent shell. */
export default function StudentShell({ user }: { user: AuthUser }) {
  const { brand } = useBrand();
  const gradeName = useGradeLabel();
  const { logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  // Same query key as StudentScope's useStudentOverview, so this never fires a second request — just reads the cached data once it's in.
  const overview = useStudentOverview();
  const classLine = overview.data ? `پایهٔ ${gradeName(overview.data.student.gradeLevel)}${overview.data.student.class ? ` — ${overview.data.student.class.name}` : ""}` : brand.school.shortName ? `دانش‌آموز مدرسهٔ ${brand.school.shortName}` : "دانش‌آموز";

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  async function onLogout() {
    await logout();
    navigate("/login", { replace: true });
  }

  const flags = useFeatureFlags();
  const items = navFor(user, flags.data);
  const initial = user.firstName.slice(0, 1);

  return (
    <div dir="rtl" className="min-h-screen bg-[linear-gradient(180deg,#F5F3FF_0%,#EEF2FF_40%,#F8FAFC_100%)] lg:grid lg:grid-cols-[18rem_minmax(0,1fr)]">
      <a href="#student-content" className="sr-only focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:z-[70] focus:rounded-lg focus:bg-amber-400 focus:px-4 focus:py-2 focus:font-bold focus:text-slate-900">پرش به محتوا</a>

      {open && <button aria-label="بستن منو" onClick={() => setOpen(false)} className="fixed inset-0 z-30 bg-slate-900/50 backdrop-blur-[2px] lg:hidden" />}

      <aside
        id="student-menu"
        aria-label="منوی پنل دانش‌آموز"
        className={`fixed inset-y-0 start-0 z-40 flex w-[18rem] max-w-[88vw] flex-col overflow-hidden bg-[linear-gradient(165deg,#6D28D9_0%,#4F46E5_48%,#2563EB_100%)] text-white transition-transform duration-300 ease-out lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          open ? "translate-x-0" : "translate-x-full rtl:translate-x-full"
        }`}
      >
        <span aria-hidden className="pointer-events-none absolute -end-10 -top-16 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
        <span aria-hidden className="pointer-events-none absolute -start-16 top-1/2 h-64 w-64 rounded-full bg-amber-300/10 blur-3xl" />

        <div className="relative flex items-center justify-between gap-2 px-5 pb-4 pt-6">
          <Link to="/panel/student" aria-label="داشبورد دانش‌آموز" className="flex items-center gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-white/15 text-xl ring-1 ring-white/25" aria-hidden>🎓</span>
            <span className="leading-tight">
              <span className="block text-lg font-extrabold">{brand.school.shortName}</span>
              <span className="block text-[11px] text-white/70">پنل من</span>
            </span>
          </Link>
          <button onClick={() => setOpen(false)} aria-label="بستن منو" className="grid h-9 w-9 place-items-center rounded-full text-white/80 hover:bg-white/15 lg:hidden"><X className="h-5 w-5" /></button>
        </div>

        <div className="relative mx-4 mb-4 flex items-center gap-3 rounded-2xl bg-white/10 p-3.5 ring-1 ring-white/20">
          <span aria-hidden className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-gradient-to-br from-amber-300 to-pink-400 text-lg font-extrabold text-slate-900 shadow-md">{initial}</span>
          <div className="min-w-0 leading-tight">
            <p className="truncate text-sm font-extrabold">{user.firstName} {user.lastName}</p>
            <p className="mt-1 truncate text-xs text-white/70">{classLine}</p>
          </div>
        </div>

        <nav aria-label="منوی اصلی" className="relative min-h-0 flex-1 space-y-1 overflow-y-auto px-3 pb-3" style={{ scrollbarWidth: "thin" }}>
          {items.map((item) => {
            const Icon = iconFor(item.to);
            if (item.locked) return (
              <LockedPasswordItem key={item.to} className="group flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm font-bold text-white/85">
                <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-white/10 text-white"><Icon className="h-[17px] w-[17px]" /></span>
                <span className="min-w-0 truncate">{item.label}</span>
              </LockedPasswordItem>
            );
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `group flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm font-bold transition-colors duration-150 ${
                    isActive ? "bg-white text-indigo-700 shadow-lg" : "text-white/85 hover:bg-white/10"
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <span aria-hidden className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl ${isActive ? "bg-indigo-100 text-indigo-600" : "bg-white/10 text-white"}`}><Icon className="h-[17px] w-[17px]" /></span>
                    <span className="min-w-0 truncate">{item.label}</span>
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="relative grid grid-cols-2 gap-2 border-t border-white/15 p-3">
          <Link to="/" className="flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold text-white/85 ring-1 ring-white/20 transition-colors hover:bg-white/10"><ExternalLink className="h-4 w-4" aria-hidden />سایت</Link>
          <button onClick={onLogout} className="flex items-center justify-center gap-2 rounded-xl bg-white px-3 py-2.5 text-xs font-bold text-indigo-700 transition-colors hover:bg-amber-100"><LogOut className="h-4 w-4" aria-hidden />خروج</button>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-indigo-100 bg-white/80 px-4 py-3 backdrop-blur-md lg:px-8">
          <button onClick={() => setOpen(true)} aria-label="باز کردن منو" aria-expanded={open} aria-controls="student-menu" className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 text-white shadow-md lg:hidden"><Menu className="h-5 w-5" /></button>
          <p className="flex items-center gap-1.5 text-sm font-bold text-indigo-700"><Sparkles className="h-4 w-4 text-amber-500" aria-hidden />پنل یادگیری من</p>
          {overview.data?.student.class && <span className="ms-auto hidden rounded-full bg-gradient-to-l from-violet-600 to-blue-600 px-3.5 py-1 text-xs font-bold text-white sm:inline">{overview.data.student.class.name}</span>}
        </header>
        <main id="student-content" className="mx-auto min-w-0 max-w-[1280px] px-4 py-6 leading-7 lg:px-8 lg:py-8">
          <div key={pathname} className="panel-in"><GuardedOutlet /></div>
        </main>
      </div>
    </div>
  );
}
