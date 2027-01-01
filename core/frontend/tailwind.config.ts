import type { Config } from "tailwindcss";

// Brand colours (primary / accent) are CSS variables ("R G B"), set from the owner's theme at runtime (src/lib/theme.ts) with the product defaults in
// src/styles/index.css. The tokens below keep the same class names as before (bg-primary, text-accent-dark, border-accent/70 ...).
// "accent" buttons use DARK text (white on yellow is hard to read).
const v = (name: string) => `rgb(var(--color-${name}) / <alpha-value>)`;

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        primary: { DEFAULT: v("primary"), soft: v("primary-soft"), tint: v("primary-tint"), mid: v("primary-mid"), strong: v("primary-strong"), deep: v("primary-deep"), deeper: v("primary-deeper"), night: v("primary-night") },
        accent: { DEFAULT: v("accent"), dark: v("accent-dark"), deep: v("accent-deep"), light: v("accent-light"), pale: v("accent-pale") },
        ok: "#10B981",
        warm: "#FB923C",
        ink: "#0F172A",
        paper: "#F8FAFC",
        // Admin area palette only (used under the <html class="admin-ui"> scope the admin shell sets).
        navy: { DEFAULT: "#0F1E3D", 800: "#0A1730" },
        ivory: { DEFAULT: "#FBF7EC", deep: "#F5EEDF" },
        ember: { DEFAULT: "#F26B1D", dark: "#B9500F" },
        lagoon: { DEFAULT: "#0E9384", dark: "#0B6F64", tint: "#E3F4F1" },
        mist: "#6B7280",
      },
      keyframes: {
        "fade-up": { "0%": { opacity: "0", transform: "translateY(10px)" }, "100%": { opacity: "1", transform: "translateY(0)" } },
        "count-pop": { "0%": { opacity: "0", transform: "translateY(4px)" }, "100%": { opacity: "1", transform: "translateY(0)" } },
      },
      animation: { "fade-up": "fade-up .45s ease-out both", "count-pop": "count-pop .3s ease-out both" },
      fontFamily: { sans: ['"Vazirmatn Variable"', "Vazirmatn", "Tahoma", "sans-serif"] },
    },
  },
} satisfies Config;
