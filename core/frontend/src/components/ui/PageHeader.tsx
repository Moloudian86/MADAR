import { CSSProperties } from "react";
import FloatingShapes from "../motion/FloatingShapes";
import { usePageTitle } from "../../hooks/usePageTitle";

/** The title band of the PUBLIC pages: deep navy with slow floating shapes (the panels have their own titles). */
export default function PageHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  usePageTitle(title);
  return (
    <div className="hero-bg relative overflow-hidden text-white">
      <FloatingShapes />
      <div className="relative mx-auto max-w-6xl px-4 py-14 md:py-20">
        <h1 className="hero-in text-3xl font-extrabold md:text-5xl">{title}</h1>
        <span className="hero-in mt-4 block h-1 w-20 rounded-full bg-accent" style={{ "--d": "150ms" } as CSSProperties} aria-hidden="true" />
        {subtitle && <p className="hero-in mt-4 max-w-prose leading-8 text-white/80" style={{ "--d": "260ms" } as CSSProperties}>{subtitle}</p>}
      </div>
    </div>
  );
}
