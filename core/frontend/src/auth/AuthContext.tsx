import { useQueryClient } from "@tanstack/react-query";
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, apiSend, AUTH_EXPIRED_EVENT, PASSWORD_CHANGE_EVENT } from "../lib/api";
import { AuthUser, Permission } from "../panelTypes";

interface AuthState {
  user: AuthUser | null;
  /** true only while we are asking the server "who is logged in?" the first time */
  loading: boolean;
  /** identifier = national code / mobile number / student code, or the admin's free username; the server decides which. */
  login: (identifier: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  /** Saves a new password (first login or voluntary). The server also sends a fresh login cookie. */
  /** "اطلاعات حساب من": the server answers with the saved user. Changing the mobile number needs the current password. */
  updateProfile: (data: { firstName?: string; lastName?: string; phone?: string; username?: string; currentPassword?: string }) => Promise<AuthUser>;
  changePassword: (currentPassword: string, newPassword: string, confirmPassword: string) => Promise<AuthUser>;
}

const AuthContext = createContext<AuthState | null>(null);

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}

/** Where each role lands after login. */
export const HOME_BY_ROLE = {
  ADMIN: "/panel/admin", STAFF: "/panel/admin", TEACHER: "/panel/teacher", STUDENT: "/panel/student", PARENT: "/panel/parent",
} as const;

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  // On page load: the login cookie (if any) tells the server who we are.
  useEffect(() => {
    api<{ user: AuthUser }>("/auth/me")
      .then((r) => setUser(r.data.user))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  // If the session expires while using the panel, any API call fires this event.
  useEffect(() => {
    const onExpired = () => { setUser(null); queryClient.clear(); };
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired);
  }, [queryClient]);

  // The server refused a request because the password is still temporary: ask it again who we are (-> change-password page).
  useEffect(() => {
    const onMustChange = () =>
      api<{ user: AuthUser }>("/auth/me").then((r) => setUser(r.data.user)).catch(() => undefined);
    window.addEventListener(PASSWORD_CHANGE_EVENT, onMustChange);
    return () => window.removeEventListener(PASSWORD_CHANGE_EVENT, onMustChange);
  }, []);

  // Coming back to this tab: ask the server again who this is, so permissions the admin changed in the meantime show up at once.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      api<{ user: AuthUser }>("/auth/me")
        .then((r) => setUser((prev) => (prev && JSON.stringify(prev) !== JSON.stringify(r.data.user) ? r.data.user : prev)))
        .catch(() => undefined);
    };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, []);

  const login = useCallback(async (identifier: string, password: string) => {
    const { data } = await apiSend<{ user: AuthUser }>("POST", "/auth/login", { identifier, password });
    queryClient.clear(); // never show the previous person's cached data
    setUser(data.user);
    return data.user;
  }, [queryClient]);

  const logout = useCallback(async () => {
    await apiSend("POST", "/auth/logout").catch(() => undefined);
    queryClient.clear();
    setUser(null);
  }, [queryClient]);

  const changePassword = useCallback(async (currentPassword: string, newPassword: string, confirmPassword: string) => {
    const { data } = await apiSend<{ user: AuthUser }>("POST", "/auth/change-password", { currentPassword, newPassword, confirmPassword });
    queryClient.clear();
    setUser(data.user);
    return data.user;
  }, [queryClient]);

  const updateProfile = useCallback(async (input: { firstName?: string; lastName?: string; phone?: string; username?: string; currentPassword?: string }) => {
    const { data } = await apiSend<{ user: AuthUser }>("PATCH", "/auth/profile", input);
    setUser(data.user);
    return data.user;
  }, []);

  const value = useMemo(() => ({ user, loading, login, logout, changePassword, updateProfile }), [user, loading, login, logout, changePassword, updateProfile]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/**
 * Does the logged-in user have this permission? (ADMIN has all.) Give a list to ask "any of these?".
 * Only for showing / hiding things: the server checks every request again.
 */
export function useCan() {
  const { user } = useAuth();
  return (permission: Permission | readonly Permission[]) => {
    if (!user) return false;
    const wanted = typeof permission === "string" ? [permission] : permission;
    return wanted.some((p) => user.permissions.includes(p));
  };
}
