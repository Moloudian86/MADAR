import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { HOME_BY_ROLE, useAuth } from "../../auth/AuthContext";
import { ROLE_LABEL } from "../../lib/labels";
import { AuthUser, Role } from "../../panelTypes";
import { Logo } from "../Logo";
import { iconFor, navFor, navGroupsFor, NAV_BY_ROLE } from "./nav";
import LockedPasswordItem from "./LockedPasswordItem";
import { useFeatureFlags } from "../../hooks/usePanelApi";
import GuardedOutlet from "./GuardedOutlet";

// The menus live in ONE place (nav.ts). They are re-exported here because older code and tests import them from this file.
export { navFor, NAV_BY_ROLE };

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-2 whitespace-nowrap rounded-xl border-s-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent px-3.5 py-2.5 text-sm font-medium transition-colors duration-150 ${
    isActive ? "border-accent bg-primary text-white shadow-sm" : "border-transparent text-ink/80 hover:bg-primary/10 hover:text-primary"
  }`;

const TAGLINE: Record<Role, string> = {
  STUDENT: "درس‌ها، تکالیف و نمرات تو، یک‌جا.",
  PARENT: "پیگیری مسیر رشد فرزندتان، ساده و شفاف.",
  TEACHER: "کلاس‌ها، حضور و غیاب، تکالیف و نمرات.",
  ADMIN: "نمای کلی مدرسه و ابزارهای مدیریت.",
  STAFF: "ابزارهای مدیریتی بر اساس دسترسی شما.",
};
const dayPart = () => { const h = new Date().getHours(); return h < 12 ? "صبح بخیر" : h < 17 ? "روز بخیر" : h < 20 ? "عصر بخیر" : "شب بخیر"; };
const todayFa = new Intl.DateTimeFormat("fa-IR", { dateStyle: "full" });

/** A calm welcome strip on each role's home page only. */
function WelcomeStrip({ user }: { user: AuthUser }) {
  return (
    <section className="panel-in mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-gradient-to-l from-primary to-primary-mid px-5 py-4 text-white shadow-sm">
      <div>
        <p className="text-lg font-extrabold">{dayPart()}، {user.firstName} {user.lastName}</p>
        <p className="mt-1 text-sm text-white/80">{TAGLINE[user.role]}</p>
      </div>
      <p className="rounded-full bg-white/10 px-4 py-1.5 text-xs font-medium text-white/90">{todayFa.format(new Date())}</p>
    </section>
  );
}

export default function PanelLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const flags = useFeatureFlags();
  if (!user) return null;

  async function onLogout() {
    await logout();
    navigate("/login", { replace: true });
  }

  return (
    <div className="min-h-screen bg-paper">
      <header className="border-b-2 border-accent/70 bg-gradient-to-l from-primary-deep to-primary text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Link to="/panel" aria-label="صفحهٔ اصلی پنل"><Logo light /></Link>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="flex items-center gap-2 text-white/90">
              <span aria-hidden className="grid h-8 w-8 place-items-center rounded-full bg-white/15 text-sm font-extrabold">{user.firstName.slice(0, 1)}</span>
              {user.firstName} {user.lastName}
              <span className="rounded-full bg-accent px-3 py-1 text-xs font-bold text-ink">{ROLE_LABEL[user.role]}</span>
            </span>
            <Link to="/" className="rounded-lg px-3 py-2 text-white/85 transition-colors hover:bg-white/10">بازگشت به سایت</Link>
            <button onClick={onLogout} className="rounded-lg bg-white px-4 py-2 font-bold text-primary transition-colors hover:bg-primary-tint">خروج</button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6 lg:flex-row">
        <nav aria-label="منوی پنل" className="flex gap-2 overflow-x-auto pb-1 lg:w-64 lg:shrink-0 lg:flex-col lg:self-start lg:rounded-2xl lg:bg-white lg:p-3 lg:ring-1 lg:ring-primary/10">
          {navGroupsFor(user, flags.data).map((g, gi) => (
            <div key={g.label ?? `g${gi}`} className="contents lg:block lg:space-y-1">
              {g.label && <p className="hidden px-3 pb-1 pt-3 text-[0.7rem] font-bold text-ink/45 lg:block">{g.label}</p>}
              {g.items.map((item) => {
                const I = iconFor(item.to);
                if (item.locked) return <LockedPasswordItem key={item.to} className={linkClass({ isActive: false })}><I className="h-4 w-4 shrink-0" aria-hidden />{item.label}</LockedPasswordItem>;
                return <NavLink key={item.to} to={item.to} end={item.end} className={linkClass}><I className="h-4 w-4 shrink-0" aria-hidden />{item.label}</NavLink>;
              })}
            </div>
          ))}
        </nav>
        <main id="content" className="panel-main min-w-0 flex-1">
          {pathname === HOME_BY_ROLE[user.role] && <WelcomeStrip user={user} />}
          <div key={pathname} className="panel-in"><GuardedOutlet /></div>
        </main>
      </div>
    </div>
  );
}
