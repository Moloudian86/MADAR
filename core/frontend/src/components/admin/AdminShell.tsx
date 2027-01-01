import { ChevronsRight, ExternalLink, KeyRound, LogOut, Menu, UserCircle, X } from "lucide-react";
import { ReactNode, useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../auth/AuthContext";
import { useAdminStats } from "../../hooks/usePanelApi";
import { ROLE_LABEL } from "../../lib/labels";
import { AuthUser } from "../../panelTypes";
import { Logo, LogoMark } from "../Logo";
import { iconFor, navFor } from "../panel/nav";
import LockedPasswordItem from "../panel/LockedPasswordItem";
import { useFeatureFlags } from "../../hooks/usePanelApi";
import GuardedOutlet from "../panel/GuardedOutlet";


/** The menu groups. An address that is in no group (a future page) lands in «سایر», so nothing can disappear from the menu. */
const GROUPS: { label: string; match: (to: string) => boolean }[] = [
  { label: "نمای کلی", match: (to) => to === "/panel/admin" },
  { label: "آموزش", match: (to) => /\/(enrollments|students|parents|classes|schedule|subjects|exams|online-classes)$/.test(to) },
  { label: "کادر و دسترسی", match: (to) => /\/(staff|permissions)$/.test(to) },
  { label: "محتوای سایت", match: (to) => /\/(news|events|gallery|facilities|homepage)$/.test(to) },
  { label: "ارتباط", match: (to) => /\/messages$/.test(to) },
  { label: "حساب من", match: (to) => to.startsWith("/panel/account") },
];

const todayFa = new Intl.DateTimeFormat("fa-IR", { weekday: "long", day: "numeric", month: "long" });
const RAIL_KEY = "madar.admin.rail";
const readCollapsed = () => { try { return localStorage.getItem(RAIL_KEY) === "1"; } catch { return false; } };

function useBadges(): Record<string, number> {
  // numbers come from the existing stats API; a number the user may not see is null and gets no badge
  const { data } = useAdminStats();
  return {
    "/panel/admin/enrollments": data?.pendingEnrollments ?? 0,
    "/panel/admin/messages": data?.unreadMessages ?? 0,
  };
}

function Rail({ user, collapsed, onNavigate }: { user: AuthUser; collapsed: boolean; onNavigate: () => void }) {
  const badges = useBadges();
  const flags = useFeatureFlags();
  const items = navFor(user, flags.data);
  const grouped = GROUPS.map((g) => ({ label: g.label, items: items.filter((i) => g.match(i.to)) })).filter((g) => g.items.length);
  const rest = items.filter((i) => !GROUPS.some((g) => g.match(i.to)));
  if (rest.length) grouped.push({ label: "سایر", items: rest });

  return (
    <nav aria-label="منوی پنل مدیریت" className="flex-1 space-y-5 overflow-y-auto overflow-x-hidden px-3 pb-6 pt-2">
      {grouped.map((g) => (
        <div key={g.label}>
          {collapsed ? <hr className="mx-3 mb-2 border-ivory/10" /> : <p className="mb-1.5 px-3 text-[0.7rem] font-bold text-ivory/40">{g.label}</p>}
          <ul className="space-y-1">
            {g.items.map((item) => {
              const Icon = iconFor(item.to);
              const n = badges[item.to] ?? 0;
              return (
                <li key={item.to}>
                  {item.locked ? (
                    <LockedPasswordItem className="rail-link"><Icon className="h-[1.15rem] w-[1.15rem] shrink-0" aria-hidden />{!collapsed && <span className="min-w-0 flex-1 truncate">{item.label}</span>}</LockedPasswordItem>
                  ) : (
                  <NavLink to={item.to} end={item.end} onClick={onNavigate} title={collapsed ? item.label : undefined} aria-label={collapsed ? item.label : undefined} className="rail-link">
                    <Icon className="h-[1.15rem] w-[1.15rem] shrink-0" aria-hidden />
                    {!collapsed && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
                    {n > 0 && (
                      collapsed
                        ? <span className="absolute end-1.5 top-1.5 h-2.5 w-2.5 rounded-full bg-ember ring-2 ring-navy" aria-label={`${n} مورد`} />
                        : <span className="adm-num rounded-full bg-ember px-2 py-0.5 text-[0.7rem] font-bold text-white" aria-label={`${n} مورد`}>{n > 99 ? "۹۹+" : new Intl.NumberFormat("fa-IR").format(n)}</span>
                    )}
                  </NavLink>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function UserMenu({ user, onLogout }: { user: AuthUser; onLogout: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const item = "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-ink hover:bg-ivory-deep";
  return (
    <div ref={box} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} className="flex items-center gap-2.5 rounded-full border border-navy/10 bg-white py-1 pe-3 ps-1 transition hover:border-lagoon/50">
        <span aria-hidden className="grid h-8 w-8 place-items-center rounded-full bg-navy text-sm font-extrabold text-ivory">{user.firstName.slice(0, 1)}</span>
        <span className="hidden text-start leading-tight sm:block">
          <span className="block text-sm font-bold text-navy">{user.firstName} {user.lastName}</span>
          <span className="block text-[0.7rem] text-mist">{ROLE_LABEL[user.role]}{user.position ? ` · ${user.position}` : ""}</span>
        </span>
      </button>
      {open && (
        <div role="menu" className="panel-in adm-surface absolute end-0 top-full z-40 mt-2 w-60 p-2">
          <div className="border-b border-navy/10 px-3 pb-2 pt-1 sm:hidden"><p className="text-sm font-bold text-navy">{user.firstName} {user.lastName}</p><p className="text-xs text-mist">{ROLE_LABEL[user.role]}</p></div>
          <Link role="menuitem" to="/panel/account" onClick={() => setOpen(false)} className={item}><UserCircle className="h-4 w-4 text-mist" aria-hidden />حساب من</Link>
          {user.canChangePassword === false
            ? <LockedPasswordItem className={item}><KeyRound className="h-4 w-4 text-mist" aria-hidden />تغییر رمز عبور</LockedPasswordItem>
            : <Link role="menuitem" to="/panel/account/password" onClick={() => setOpen(false)} className={item}><KeyRound className="h-4 w-4 text-mist" aria-hidden />تغییر رمز عبور</Link>}
          <Link role="menuitem" to="/" className={item}><ExternalLink className="h-4 w-4 text-mist" aria-hidden />مشاهدهٔ وب‌سایت</Link>
          <button role="menuitem" onClick={onLogout} className={`${item} text-red-700 hover:bg-red-50`}><LogOut className="h-4 w-4" aria-hidden />خروج از حساب</button>
        </div>
      )}
    </div>
  );
}

/** The shared layout of the admin area (ADMIN and STAFF): collapsible grouped sidebar, header with breadcrumb, content. */
export default function AdminShell(): ReactNode {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [drawer, setDrawer] = useState(false);

  // the admin palette is switched on <html>, so dialogs (rendered in <body>) get it too; it is removed when the admin area closes
  useEffect(() => { document.documentElement.classList.add("admin-ui"); return () => document.documentElement.classList.remove("admin-ui"); }, []);
  useEffect(() => { setDrawer(false); }, [pathname]);
  useEffect(() => {
    if (!drawer) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setDrawer(false); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [drawer]);

  const flags = useFeatureFlags();
  if (!user) return null;
  const items = navFor(user, flags.data);
  const current = [...items].sort((a, b) => b.to.length - a.to.length).find((i) => pathname === i.to || pathname.startsWith(i.to + "/"));
  const group = current && GROUPS.find((g) => g.match(current.to));

  function toggleRail() {
    const next = !collapsed;
    setCollapsed(next);
    try { localStorage.setItem(RAIL_KEY, next ? "1" : "0"); } catch { /* private window: it just will not be remembered */ }
  }
  async function onLogout() { await logout(); navigate("/login", { replace: true }); }

  const brand = (compact: boolean) => (
    <Link to="/panel" aria-label="صفحهٔ اصلی پنل" className="flex h-16 shrink-0 items-center gap-2 px-4">{compact ? <LogoMark className="mx-auto h-9 w-9" /> : <Logo light />}</Link>
  );

  return (
    <div className="min-h-screen bg-paper lg:flex">
      <a href="#content" className="sr-only focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:z-[70] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2">رفتن به محتوا</a>

      {/* desktop sidebar */}
      <aside className={`rail-width sticky top-0 hidden h-screen shrink-0 flex-col bg-navy text-ivory lg:flex ${collapsed ? "w-[4.75rem]" : "w-64"}`}>
        {brand(collapsed)}
        <Rail user={user} collapsed={collapsed} onNavigate={() => undefined} />
        <button onClick={toggleRail} aria-label={collapsed ? "باز کردن منو" : "جمع کردن منو"} aria-expanded={!collapsed} className="m-3 flex items-center justify-center gap-2 rounded-xl border border-ivory/10 py-2 text-xs text-ivory/60 transition hover:bg-ivory/5 hover:text-ivory">
          <ChevronsRight className={`h-4 w-4 transition-transform ${collapsed ? "rotate-180" : ""}`} aria-hidden />{!collapsed && "جمع کردن منو"}
        </button>
      </aside>

      {/* phone / tablet drawer */}
      {drawer && <div className="fixed inset-0 z-50 bg-navy/60 backdrop-blur-[2px] lg:hidden" onClick={() => setDrawer(false)} aria-hidden />}
      <aside aria-hidden={!drawer} className={`rail-drawer fixed inset-y-0 end-0 z-[55] flex w-72 max-w-[85vw] flex-col bg-navy text-ivory lg:hidden ${drawer ? "translate-x-0" : "translate-x-full invisible"}`}>
        <div className="flex items-center justify-between pe-3">{brand(false)}<button onClick={() => setDrawer(false)} aria-label="بستن منو" className="rounded-lg p-2 text-ivory/70 hover:bg-ivory/10"><X className="h-5 w-5" aria-hidden /></button></div>
        {drawer && <Rail user={user} collapsed={false} onNavigate={() => setDrawer(false)} />}
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-navy/10 bg-paper/85 px-4 backdrop-blur-md md:px-6">
          <button onClick={() => setDrawer(true)} aria-label="باز کردن منو" className="rounded-xl p-2 text-navy hover:bg-ivory-deep lg:hidden"><Menu className="h-5 w-5" aria-hidden /></button>
          <nav aria-label="مسیر صفحه" className="min-w-0 flex-1 truncate text-sm text-mist">
            <Link to="/panel/admin" className="hover:text-navy">پنل مدیریت</Link>
            {group && group.label !== "نمای کلی" && <><span className="mx-2 text-navy/25" aria-hidden>/</span><span>{group.label}</span></>}
            {current && current.to !== "/panel/admin" && <><span className="mx-2 text-navy/25" aria-hidden>/</span><span className="font-bold text-navy" aria-current="page">{current.label}</span></>}
          </nav>
          <p className="hidden rounded-full bg-ivory-deep px-3.5 py-1.5 text-xs font-medium text-navy md:block">{todayFa.format(new Date())}</p>
          <Link to="/" className="hidden items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold text-lagoon-dark hover:bg-lagoon-tint md:flex"><ExternalLink className="h-3.5 w-3.5" aria-hidden />وب‌سایت</Link>
          <UserMenu user={user} onLogout={onLogout} />
        </header>
        <main id="content" className="panel-main mx-auto w-full max-w-[88rem] px-4 py-6 md:px-6 lg:py-8">
          <div key={pathname} className="panel-in"><GuardedOutlet /></div>
        </main>
      </div>
    </div>
  );
}
