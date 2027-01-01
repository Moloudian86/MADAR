import { useEffect, useState } from "react";
import { Role } from "../../panelTypes";
import { LogoMark } from "../Logo";
import { prefersReducedMotion } from "./useInView";

const EVENT = "madar:welcome";
const COVER_MS = 420;   // the circle fills the screen
const HOLD_MS = 900;    // greeting stays (a click / key skips it)

interface Greeting { name: string; role: Role }

/** Role-specific greeting shown right after the SERVER accepted the login. */
const LINES: Record<Role, { title: (n: string) => string; text: string }> = {
  STUDENT: { title: (n) => `سلام ${n}، خوش آمدی!`, text: "امروز هم یک قدم به آینده نزدیک‌تر می‌شویم." },
  PARENT: { title: (n) => `${n} عزیز، خوش آمدید`, text: "مسیر رشد فرزندتان را از اینجا دنبال کنید." },
  TEACHER: { title: (n) => `${n} عزیز، خوش آمدید`, text: "کلاس‌ها و دانش‌آموزانتان منتظرند." },
  ADMIN: { title: (n) => `${n} عزیز، خوش آمدید`, text: "نمایی از وضعیت مدرسه، آمادهٔ مدیریت." },
  STAFF: { title: (n) => `${n} عزیز، خوش آمدید`, text: "بخش‌های مدیریتی مدرسه در دسترس شماست." },
};

/** Call after a successful login. Resolves `onCovered` when the screen is fully covered (the moment to switch route). */
export function playWelcome(g: Greeting, onCovered: () => void) {
  if (prefersReducedMotion()) { onCovered(); return; } // less motion: no overlay at all, go straight to the panel
  window.dispatchEvent(new CustomEvent<Greeting>(EVENT, { detail: g }));
  window.setTimeout(onCovered, COVER_MS - 40);
}

/** Lives at the app root so it keeps playing while the route changes underneath it. */
export default function WelcomeOverlay() {
  const [g, setG] = useState<Greeting | null>(null);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    const on = (e: Event) => { setLeaving(false); setG((e as CustomEvent<Greeting>).detail); };
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);

  // greeting -> leave -> remove
  useEffect(() => {
    if (!g || leaving) return;
    const t = setTimeout(() => setLeaving(true), COVER_MS + HOLD_MS);
    const skip = () => setLeaving(true);
    window.addEventListener("keydown", skip);
    return () => { clearTimeout(t); window.removeEventListener("keydown", skip); };
  }, [g, leaving]);
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => setG(null), 520);
    return () => clearTimeout(t);
  }, [leaving]);

  if (!g) return null;
  const line = LINES[g.role];
  return (
    <div role="status" onClick={() => setLeaving(true)} className={`fixed inset-0 z-[110] cursor-pointer ${leaving ? "welcome-out" : ""}`}>
      <div className="welcome-cover hero-bg absolute inset-0 grid place-items-center px-6 text-center text-white">
        <div className="max-w-md">
          <div className="welcome-pop mx-auto w-fit" style={{ "--d": "180ms" } as React.CSSProperties}><LogoMark className="h-16 w-16 drop-shadow-[0_12px_22px_rgba(0,0,0,.45)]" /></div>
          <h2 className="welcome-pop mt-6 text-3xl font-extrabold leading-[1.5]" style={{ "--d": "260ms" } as React.CSSProperties}>{line.title(g.name)}</h2>
          <div className="welcome-pop mx-auto mt-4 h-1 w-14 rounded-full bg-accent" style={{ "--d": "330ms" } as React.CSSProperties} />
          <p className="welcome-pop mt-4 text-lg text-white/80" style={{ "--d": "400ms" } as React.CSSProperties}>{line.text}</p>
        </div>
      </div>
    </div>
  );
}
