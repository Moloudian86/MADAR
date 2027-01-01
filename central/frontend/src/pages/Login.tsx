import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { LogoMark } from "../components/Layout";
import { Button, Field, inputClass } from "../components/ui";
import { ApiRequestError } from "../lib/api";
import { useAuth } from "../lib/auth";

export default function Login() {
  const { owner, loading, login } = useAuth();
  const nav = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? "/";
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (!loading && owner) return <Navigate to="/" replace />;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!username.trim() || !password) { setError("نام کاربری و رمز عبور را وارد کنید"); return; }
    setBusy(true);
    try { await login(username.trim(), password); nav(from, { replace: true }); }
    catch (err) { setError(err instanceof ApiRequestError ? err.message : "ورود انجام نشد"); }
    finally { setBusy(false); }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-navy p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-5 rounded-2xl bg-ivory p-7 shadow-xl animate-rise" noValidate>
        <div className="flex flex-col items-center gap-2 text-center">
          <LogoMark className="h-14 w-14" />
          <h1 className="text-xl font-extrabold text-navy">ورود به MADAR Central</h1>
          <p className="text-sm text-mist">پنل مالک محصول</p>
        </div>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-800">{error}</p>}
        <Field label="نام کاربری" required>{(id) => <input id={id} className={`${inputClass} ltr`} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} />}</Field>
        <Field label="رمز عبور" required>{(id) => <input id={id} type="password" className={`${inputClass} ltr`} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />}</Field>
        <Button type="submit" className="w-full" loading={busy}>ورود</Button>
      </form>
    </div>
  );
}
