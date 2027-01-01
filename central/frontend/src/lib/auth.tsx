import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { SESSION_EXPIRED_EVENT, get, send } from "./api";
import type { Owner } from "./types";

interface AuthState { owner: Owner | null; loading: boolean; login: (username: string, password: string) => Promise<void>; logout: () => Promise<void> }
const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [owner, setOwner] = useState<Owner | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    get<{ owner: Owner }>("/auth/me").then((d) => alive && setOwner(d.owner)).catch(() => alive && setOwner(null)).finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    const out = () => setOwner(null);
    window.addEventListener(SESSION_EXPIRED_EVENT, out);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, out);
  }, []);

  const login = useCallback(async (username: string, password: string) => { setOwner((await send<{ owner: Owner }>("POST", "/auth/login", { username, password })).owner); }, []);
  const logout = useCallback(async () => { try { await send("POST", "/auth/logout"); } finally { setOwner(null); } }, []);
  const value = useMemo(() => ({ owner, loading, login, logout }), [owner, loading, login, logout]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth must be used inside AuthProvider");
  return v;
}
