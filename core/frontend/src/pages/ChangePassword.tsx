import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { HOME_BY_ROLE, useAuth } from "../auth/AuthContext";
import PasswordForm from "../components/panel/PasswordForm";
import { Skeleton } from "../components/ui/States";
import { usePageTitle } from "../hooks/usePageTitle";

/** First login with a temporary password: choose your own password, then go to your panel. */
export default function ChangePassword() {
  usePageTitle("تغییر رمز عبور");
  const { user, loading, logout } = useAuth();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from;

  if (loading) return <div className="mx-auto max-w-md p-8"><Skeleton className="h-64" /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: "/change-password" }} />;
  // Nothing to force any more: the normal place for this is the panel.
  if (!user.mustChangePassword) return <Navigate to="/panel/account/password" replace />;

  return (
    <section className="mx-auto max-w-md px-4 py-16">
      <h1 className="text-center text-3xl font-extrabold text-primary">تغییر رمز عبور</h1>
      <p className="mt-2 text-center text-sm text-ink/65">{user.firstName} عزیز، رمز عبور شما موقت است. برای ادامه، یک رمز عبور دلخواه و امن انتخاب کنید.</p>
      <div className="mt-8 rounded-3xl bg-white p-6 ring-1 ring-primary/10 md:p-8">
        <PasswordForm first onDone={(u) => navigate(from && from !== "/change-password" ? from : HOME_BY_ROLE[u.role], { replace: true })} />
        <button type="button" onClick={async () => { await logout(); navigate("/login", { replace: true }); }} className="mt-4 w-full text-sm text-ink/60 hover:text-primary">
          خروج از حساب
        </button>
      </div>
    </section>
  );
}
