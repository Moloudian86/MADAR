import { RefObject, useEffect, useState } from "react";

/** true once the element has scrolled into view (and stays true: every effect plays once). Without IntersectionObserver everything is simply visible. */
export function useInView(ref: RefObject<Element>, margin = "0px 0px -8% 0px") {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (typeof IntersectionObserver === "undefined") { setSeen(true); return; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); }
    }, { rootMargin: margin, threshold: 0.08 });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, seen, margin]);
  return seen;
}

export const prefersReducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
/** a mouse (hover + fine pointer): tilt / parallax are only for these devices, never for phones */
export const hasMouse = () => typeof window !== "undefined" && window.matchMedia?.("(hover: hover) and (pointer: fine)").matches;
