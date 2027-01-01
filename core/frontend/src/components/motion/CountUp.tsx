import { useEffect, useRef, useState } from "react";
import { formatNumber } from "../../lib/format";
import { useInView, prefersReducedMotion } from "./useInView";

/** Counts from 0 to `value` once it is on screen (people who asked for less motion get the final number at once). */
export default function CountUp({ value, prefix = "", suffix = "", duration = 1400 }: { value: number; prefix?: string; suffix?: string; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, "0px");
  const [shown, setShown] = useState(prefersReducedMotion() ? value : 0);

  useEffect(() => {
    if (!seen || prefersReducedMotion()) { if (seen) setShown(value); return; }
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / duration);
      setShown(Math.round(value * (1 - Math.pow(1 - k, 3)))); // ease-out
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [seen, value, duration]);

  return <span ref={ref} aria-label={`${prefix}${formatNumber(value)}${suffix}`}><span aria-hidden="true">{prefix}{formatNumber(shown)}{suffix}</span></span>;
}
