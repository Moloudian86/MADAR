import { FormEvent, useRef, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { HOME_BY_ROLE, useAuth } from "../auth/AuthContext";
import { playWelcome } from "../components/motion/WelcomeOverlay";
import FormField, { inputClass } from "../components/ui/FormField";
import { usePageTitle } from "../hooks/usePageTitle";
import { FormError } from "../lib/api";

export default function Login() {
  usePageTitle("ورود به حساب کاربری");
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // true from the moment the server accepted THIS login until we leave: the welcome animation plays, so don't redirect early
  const justLoggedIn = useRef(false);
  const [leaving, setLeaving] = useState(false);

  // Already logged in (came here directly)? Go straight to the panel.
  if (user && !justLoggedIn.current) return <Navigate to={user.mustChangePassword ? "/change-password" : from ?? HOME_BY_ROLE[user.role]} replace />;

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault();
    if (!identifier.trim() || !password) return setError("نام کاربری و رمز عبور را وارد کنید");
    setBusy(true);
    setError("");
    try {
      justLoggedIn.current = true;
      const u = await login(identifier.trim(), password);
      // only now (server said yes): shrink the form, cover the screen with the greeting, and switch route under it
      setLeaving(true);
      const target = u.mustChangePassword ? "/change-password" : from ?? HOME_BY_ROLE[u.role];
      playWelcome({ name: u.firstName, role: u.role }, () => navigate(target, { replace: true }));
    } catch (err) {
      justLoggedIn.current = false;
      setError(err instanceof FormError ? err.fields.identifier ?? err.message : "ورود انجام نشد");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mx-auto max-w-md px-4 py-16">
      <h1 className="text-center text-3xl font-extrabold text-primary">ورود به حساب کاربری</h1>

      <form onSubmit={onSubmit} noValidate className={`mt-8 space-y-5 rounded-3xl bg-white p-6 shadow-[0_30px_60px_-30px_rgb(var(--color-primary)/.35)] ring-1 ring-primary/10 md:p-8 ${leaving ? "login-leave" : ""}`}>
        <FormField id="l-id" label="نام کاربری">
          <input id="l-id" type="text" dir="ltr" inputMode="text" autoComplete="username" className={`${inputClass(!!error)} text-start`} value={identifier} onChange={(e) => setIdentifier(e.target.value)} />
        </FormField>
        <FormField id="l-pass" label="رمز عبور">
          <input id="l-pass" type="password" dir="ltr" autoComplete="current-password" className={`${inputClass(!!error)} text-start`} value={password} onChange={(e) => setPassword(e.target.value)} />
        </FormField>

        {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}

        <button type="submit" disabled={busy || leaving} className="w-full rounded-xl bg-primary px-6 py-3 font-bold text-white transition hover:bg-primary/90 disabled:opacity-60">
          {busy ? "در حال ورود..." : "ورود"}
        </button>
      </form>

    </section>
  );
}
