import { useQuery } from "@tanstack/react-query";
import { createContext, ReactNode, useContext, useEffect } from "react";
import { api } from "../lib/api";
import { applyTheme, DEFAULT_THEME } from "../lib/theme";
import { Brand } from "../types";

/** Shown only when the server cannot be asked (never the name of a particular school). */
const FALLBACK: Brand = { product: { name: "MADAR" }, school: { name: "MADAR", shortName: "MADAR", schoolType: null, displayName: "MADAR", logoUrl: null, configured: false } };
/** Used while the answer is still on its way (or where no BrandProvider exists): empty texts, so a wrong name never flashes on the screen. */
const PENDING: Brand = { product: { name: "MADAR" }, school: { name: "", shortName: "", schoolType: null, displayName: "", logoUrl: null, configured: false } };

interface BrandState { brand: Brand; ready: boolean }
const BrandContext = createContext<BrandState>({ brand: PENDING, ready: false });

/**
 * Asks the backend ONCE (GET /brand) who this installation is and shares the answer with the whole site.
 * It sits at the root (main.tsx), so ordinary pages never send this request themselves.
 */
export function BrandProvider({ children }: { children: ReactNode }) {
  const q = useQuery({ queryKey: ["brand"], queryFn: () => api<Brand>("/brand").then((r) => r.data), staleTime: 5 * 60_000, retry: 1 });
  const valid = q.data?.school && typeof q.data.school.name === "string" ? q.data : null;
  const value: BrandState = valid ? { brand: valid, ready: true } : q.isPending ? { brand: PENDING, ready: false } : { brand: FALLBACK, ready: true };
  // The owner's colours become CSS variables on <html>. Until the answer arrives (or when it fails) the defaults written in styles/index.css stay in force.
  const theme = valid?.theme ?? DEFAULT_THEME;
  useEffect(() => { if (valid) applyTheme(theme); }, [valid, theme]);
  return <BrandContext.Provider value={value}>{children}</BrandContext.Provider>;
}

/**
 * The identity of this installation (school name, short name, type line, logo).
 * No component should write a school's name itself: use this. `ready` is false until the first answer (or failure) arrived.
 */
export const useBrand = (): BrandState => useContext(BrandContext);
