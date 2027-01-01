import type { Config } from "tailwindcss";

// MADAR identity: deep navy, ivory paper, lagoon (teal) for actions, ember (orange) for attention. Same family as MADAR School's admin area.
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        navy: { DEFAULT: "#0F1E3D", 800: "#0A1730", 600: "#1B2F5B" },
        ivory: { DEFAULT: "#FBF7EC", deep: "#F5EEDF" },
        lagoon: { DEFAULT: "#0E9384", dark: "#0B6F64", tint: "#E3F4F1" },
        ember: { DEFAULT: "#F26B1D", dark: "#B9500F", tint: "#FDEBDD" },
        ink: "#0F172A",
        mist: "#6B7280",
        line: "#E5DFCF",
      },
      fontFamily: { sans: ['"Vazirmatn Variable"', "Vazirmatn", "Tahoma", "sans-serif"] },
      keyframes: { rise: { "0%": { opacity: "0", transform: "translateY(8px)" }, "100%": { opacity: "1", transform: "translateY(0)" } } },
      animation: { rise: "rise .35s ease-out both" },
    },
  },
} satisfies Config;
