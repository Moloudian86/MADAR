import { Activity, LayoutDashboard, LogOut, Menu, School, X } from "lucide-react";
import { useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { cx } from "./ui";

export function LogoMark({ className = "h-10 w-10" }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} role="img" aria-label="MADAR">
      <rect width="48" height="48" rx="12" fill="#0F1E3D" />
      <path d="M11 36V14l13 14 13-14v22" fill="none" stroke="#FBF7EC" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="24" cy="38" r="2.6" fill="#F26B1D" />
    </svg>
  );
}

const NAV = [
  { to: "/", label: "داشبورد", icon: LayoutDashboard, end: true },
  { to: "/schools", label: "مدارس", icon: School, end: false },
  { to: "/activity", label: "فعالیت‌ها", icon: Activity, end: false },
];

export function Layout() {
  const { owner, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const nav = (
    <>
      <div className="flex items-center gap-3 px-2 pb-6">
        <LogoMark />
        <div className="leading-tight"><p className="text-lg font-extrabold text-white">MADAR</p><p className="text-xs text-white/60">پنل مرکزی مالک</p></div>
      </div>
      <nav className="flex flex-1 flex-col gap-1" aria-label="منوی اصلی">
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} onClick={() => setOpen(false)}
            className={({ isActive }) => cx("flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-bold transition", isActive ? "bg-white/15 text-white" : "text-white/70 hover:bg-white/10 hover:text-white")}>
            <Icon className="h-5 w-5" aria-hidden />{label}
          </NavLink>
        ))}
      </nav>
      <div className="mt-6 border-t border-white/10 pt-4">
        <p className="px-2 text-sm font-bold text-white">{owner?.displayName}</p>
        <p className="px-2 text-xs text-white/50 ltr">{owner?.username}</p>
        <button type="button" onClick={() => void logout()} className="mt-3 flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-bold text-white/70 hover:bg-white/10 hover:text-white"><LogOut className="h-5 w-5" aria-hidden />خروج از حساب</button>
      </div>
    </>
  );
  return (
    <div className="min-h-screen lg:flex">
      <aside className="hidden w-64 shrink-0 flex-col bg-navy p-5 lg:sticky lg:top-0 lg:flex lg:h-screen">{nav}</aside>
      <header className="flex items-center justify-between bg-navy px-4 py-3 lg:hidden">
        <div className="flex items-center gap-2"><LogoMark className="h-8 w-8" /><span className="font-extrabold text-white">MADAR</span></div>
        <button type="button" onClick={() => setOpen(true)} aria-label="باز کردن منو" className="rounded-lg p-2 text-white"><Menu className="h-6 w-6" aria-hidden /></button>
      </header>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="منو">
          <div className="absolute inset-0 bg-navy/60" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 right-0 flex w-64 flex-col bg-navy p-5">
            <button type="button" onClick={() => setOpen(false)} aria-label="بستن منو" className="mb-2 self-end rounded-lg p-1 text-white"><X className="h-5 w-5" aria-hidden /></button>
            {nav}
          </aside>
        </div>
      )}
      <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8"><div className="mx-auto max-w-6xl animate-rise"><Outlet /></div></main>
    </div>
  );
}
