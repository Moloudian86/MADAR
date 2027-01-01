import { Component, ErrorInfo, ReactNode, useEffect, useRef, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { prefersReducedMotion } from "./motion/useInView";
import { LogoMark } from "./Logo";
import { useBrand } from "../hooks/useBrand";

const SEEN = "madar-boot-seen";
const SHOW_AFTER_MS = 250; // quick loads never see the screen
const GIVE_UP_MS = 8000;   // a stuck request must never lock the site

const flag = {
  get: () => { try { return sessionStorage.getItem(SEEN) === "1"; } catch { return false; } },
  set: () => { try { sessionStorage.setItem(SEEN, "1"); } catch { /* private mode: fine */ } },
};

/** The three things the first screen really waits for. Progress = how many of them are done (no fake timer). */
function useBootSteps() {
  const { loading } = useAuth();
  const [fonts, setFonts] = useState(() => !document.fonts || document.fonts.status === "loaded");
  const [page, setPage] = useState(() => document.readyState === "complete");
  useEffect(() => {
    document.fonts?.ready.then(() => setFonts(true), () => setFonts(true));
    if (document.readyState === "complete") return;
    const done = () => setPage(true);
    window.addEventListener("load", done);
    return () => window.removeEventListener("load", done);
  }, []);
  return { done: [fonts, page, !loading], all: fonts && page && !loading };
}

/**
 * Cinematic first-visit screen. It appears only if the first load really takes longer than a moment,
 * only once per browser session, and leaves the instant everything is ready (it never adds waiting time).
 */
export default function BootScreen() {
  const steps = useBootSteps();
  const { brand } = useBrand();
  const [phase, setPhase] = useState<"wait" | "show" | "out" | "gone">(() => (flag.get() ? "gone" : "wait"));
  const gaveUp = useRef(false);
  const [, force] = useState(0);
  const ready = steps.all || gaveUp.current;

  // after a short moment of waiting, show the screen
  useEffect(() => {
    if (phase !== "wait") return;
    const t = setTimeout(() => setPhase((p) => (p === "wait" ? "show" : p)), SHOW_AFTER_MS);
    return () => clearTimeout(t);
  }, [phase]);

  // hard stop: stop waiting even if something never answers
  useEffect(() => {
    if (phase === "gone") return;
    const t = setTimeout(() => { gaveUp.current = true; force((x) => x + 1); }, GIVE_UP_MS);
    return () => clearTimeout(t);
  }, [phase]);

  // ready: skip straight away if it was never shown, otherwise play the short exit
  useEffect(() => {
    if (!ready) return;
    if (phase === "wait") { flag.set(); setPhase("gone"); return; }
    if (phase === "show") { flag.set(); setPhase("out"); }
  }, [ready, phase]);

  // play the short exit, then remove the screen
  useEffect(() => {
    if (phase !== "out") return;
    const t = setTimeout(() => setPhase("gone"), prefersReducedMotion() ? 0 : 650);
    return () => clearTimeout(t);
  }, [phase]);

  if (phase === "gone" || phase === "wait") return null;
  const doneCount = steps.done.filter(Boolean).length;
  const pct = ready ? 100 : Math.max(8, Math.round(((doneCount + 0.35) / steps.done.length) * 90));

  return (
    <div role="status" aria-live="polite" aria-label="در حال بارگذاری" className={`hero-bg fixed inset-0 z-[100] grid place-items-center overflow-hidden ${phase === "out" ? "boot-out" : ""}`}>
      <div className="relative flex flex-col items-center px-6">
        <div className="relative grid h-44 w-44 place-items-center" style={{ perspective: 600 }}>
          <svg viewBox="0 0 120 120" className="absolute inset-0 h-full w-full" aria-hidden>
            <circle className="boot-ring stroke-accent" cx="60" cy="60" r="54" fill="none" strokeWidth="1.5" strokeLinecap="round" />
            <circle className="boot-ring boot-ring-b stroke-accent-light" cx="60" cy="60" r="46" fill="none" strokeOpacity=".55" strokeWidth="1" strokeLinecap="round" />
          </svg>
          <div className="boot-logo"><LogoMark className="h-20 w-20 drop-shadow-[0_14px_24px_rgba(0,0,0,.45)]" /></div>
        </div>
        <p className="mt-6 min-h-8 text-2xl font-extrabold text-white">{brand.school.shortName}</p>
        {brand.school.schoolType && <p className="mt-1 text-sm text-white/60">{brand.school.schoolType}</p>}

        <div className="mt-8 h-[3px] w-56 overflow-hidden rounded-full bg-white/15" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <div className="relative h-full origin-right rounded-full bg-accent transition-transform duration-500 ease-out" style={{ transform: `scaleX(${pct / 100})` }}>
            <span className="boot-sweep absolute inset-y-0 start-0 w-1/3 bg-gradient-to-l from-transparent via-white/70 to-transparent" />
          </div>
        </div>
      </div>
    </div>
  );
}

/** If something in the page crashes, show a friendly screen with a reload button instead of a blank page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error(error, info.componentStack); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="hero-bg grid min-h-screen place-items-center px-6 text-center text-white">
        <div>
          <LogoMark className="mx-auto h-16 w-16" />
          <h1 className="mt-6 text-2xl font-extrabold">مشکلی در نمایش صفحه پیش آمد</h1>
          <p className="mt-2 text-white/75">لطفاً صفحه را دوباره بارگذاری کنید. اگر مشکل ادامه داشت، بعداً دوباره تلاش کنید.</p>
          <button onClick={() => window.location.reload()} className="glow-btn mt-6 rounded-xl bg-accent px-8 py-3 font-bold text-ink">بارگذاری دوباره</button>
        </div>
      </div>
    );
  }
}
