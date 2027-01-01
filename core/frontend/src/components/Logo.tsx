import { useState } from "react";
import { useBrand } from "../hooks/useBrand";

/** Same rule as the backend: a logo is only ever one of our own uploads. */
const isInternalLogo = (u: string | null): u is string => !!u && /^\/uploads\/[A-Za-z0-9_-]+\.(?:jpe?g|png|webp)$/i.test(u);

/** School mark: the school's own logo picture when it has one, otherwise a neutral default (an open book under a rising sun). */
export function LogoMark({ className = "h-10 w-10" }: { className?: string }) {
  const { brand } = useBrand();
  const [badUrl, setBadUrl] = useState<string | null>(null); // a logo that failed to load -> back to the default mark (until the address changes)
  const label = brand.school.displayName ? `لوگوی ${brand.school.displayName}` : "لوگو";
  const logo = brand.school.logoUrl;
  if (isInternalLogo(logo) && logo !== badUrl) return <img src={logo} alt={label} onError={() => setBadUrl(logo)} className={`${className} rounded-[14px] object-contain`} />;
  return (
    <svg viewBox="0 0 48 48" className={className} role="img" aria-label={label}>
      <rect width="48" height="48" rx="14" className="fill-primary" />
      <circle cx="24" cy="15" r="6" className="fill-accent" />
      <path d="M8 40V25.5c5.5-1.6 11-.9 16 2.5 5-3.4 10.5-4.1 16-2.5V40c-5.5-1.6-11-.8-16 2.5C19 39.2 13.5 38.4 8 40Z" fill="#fff" />
      <path d="M24 28v14.5" className="stroke-primary" strokeWidth="2" />
    </svg>
  );
}

export function Logo({ light = false }: { light?: boolean }) {
  const { brand } = useBrand();
  const sub = brand.school.schoolType || brand.school.slogan;
  return (
    <span className="flex items-center gap-3">
      <LogoMark />
      <span className="leading-tight">
        <span className={`block text-xl font-extrabold ${light ? "text-white" : "text-primary"}`}>{brand.school.shortName}</span>
        {sub && <span className={`block max-w-56 truncate text-xs ${light ? "text-white/70" : "text-ink/60"}`}>{sub}</span>}
      </span>
    </span>
  );
}
