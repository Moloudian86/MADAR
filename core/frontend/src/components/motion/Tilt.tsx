import { CSSProperties, ElementType, PointerEvent, ReactNode, useRef } from "react";
import { hasMouse, prefersReducedMotion } from "./useInView";

/**
 * 3D tilt that follows the mouse (with a soft light spot). Only for mouse devices: on phones / touch and for people who
 * asked for less motion it is a plain box. Children with the class `tilt-pop` float a little in front of the card.
 */
export default function Tilt({ children, max = 7, as, className = "" }: { children: ReactNode; max?: number; as?: ElementType; className?: string }) {
  const ref = useRef<HTMLElement>(null);
  const frame = useRef(0);
  const Tag = (as ?? "div") as ElementType;

  const move = (e: PointerEvent<HTMLElement>) => {
    const el = ref.current;
    if (!el || e.pointerType !== "mouse" || !hasMouse() || prefersReducedMotion()) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      el.classList.add("is-tilting");
      el.style.setProperty("--ry", `${(px - 0.5) * 2 * max * -1}deg`); // RTL site: the card leans toward the mouse
      el.style.setProperty("--rx", `${(py - 0.5) * 2 * max * -1}deg`);
      el.style.setProperty("--gx", `${px * 100}%`);
      el.style.setProperty("--gy", `${py * 100}%`);
    });
  };
  const leave = () => {
    const el = ref.current;
    cancelAnimationFrame(frame.current);
    if (!el) return;
    el.classList.remove("is-tilting");
    el.style.setProperty("--rx", "0deg");
    el.style.setProperty("--ry", "0deg");
  };

  return (
    <Tag ref={ref} onPointerMove={move} onPointerLeave={leave} className={`tilt relative ${className}`} style={{ "--rx": "0deg", "--ry": "0deg" } as CSSProperties}>
      {children}
      <span className="tilt-glare" aria-hidden="true" />
    </Tag>
  );
}
