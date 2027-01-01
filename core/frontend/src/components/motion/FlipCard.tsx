import { ReactNode, useState } from "react";
import { hasMouse } from "./useInView";

/**
 * A card with two faces. Mouse: it turns while the pointer is over it. Keyboard: it turns while it has keyboard focus (Enter or Space also turn it).
 * Touch: a tap turns it, another tap turns it back. `label` names the card for screen readers.
 */
export default function FlipCard({ front, back, label, className = "h-80" }: { front: ReactNode; back: ReactNode; label: string; className?: string }) {
  const [flipped, setFlipped] = useState(false);
  return (
    <div className={`flip ${flipped ? "is-flipped" : ""} ${className}`}>
      <div
        role="button"
        tabIndex={0}
        aria-label={label}
        aria-pressed={flipped}
        onClick={() => { if (!hasMouse()) setFlipped((v) => !v); }}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setFlipped((v) => !v); } }}
        className="flip-inner block w-full cursor-pointer rounded-2xl text-start shadow-sm ring-1 ring-primary/10 hover:shadow-xl focus-visible:outline-offset-4"
      >
        <div className="flip-face flip-front bg-white">{front}</div>
        <div className="flip-face flip-back bg-primary text-white">{back}</div>
      </div>
    </div>
  );
}
