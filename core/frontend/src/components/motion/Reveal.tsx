import { CSSProperties, ElementType, ReactNode, useRef } from "react";
import { useInView } from "./useInView";

type Kind = "up" | "scale" | "side";

/** Fades / slides its content in when it scrolls into view. `delay` (ms) makes a row of cards come in one after another. */
export default function Reveal({ children, delay = 0, kind = "up", from, as, className = "" }: { children: ReactNode; delay?: number; kind?: Kind; from?: number; as?: ElementType; className?: string }) {
  const ref = useRef<HTMLElement>(null);
  const seen = useInView(ref);
  const Tag = (as ?? "div") as ElementType;
  const style = { "--d": `${delay}ms`, ...(from !== undefined ? { "--from": `${from}px` } : {}) } as CSSProperties;
  return <Tag ref={ref} style={style} className={`reveal reveal-${kind} ${seen ? "is-in" : ""} ${className}`}>{children}</Tag>;
}
