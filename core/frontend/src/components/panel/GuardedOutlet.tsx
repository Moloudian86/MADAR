import { Link, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../../auth/AuthContext";
import { useFeatureFlags } from "../../hooks/usePanelApi";
import { moduleOfPath } from "./nav";

/**
 * The <Outlet /> of every panel layout. If the admin switched the part of this address off for the logged-in role, a calm notice is shown
 * instead of the page (typing the address by hand does not help; the server refuses the API of that part anyway).
 */
export default function GuardedOutlet() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const flags = useFeatureFlags(!!user);
  const key = user ? moduleOfPath(user.role, pathname) : null;
  if (user && key && flags.data?.disabled.includes(key)) {
    return (
      <div role="alert" className="mx-auto max-w-lg rounded-2xl bg-white p-8 text-center ring-1 ring-primary/10">
        <h1 className="text-xl font-extrabold text-primary">این بخش غیرفعال است</h1>
        <p className="mt-2 text-sm text-ink/70">مدیر مدرسه این بخش را برای حساب شما غیرفعال کرده است. اطلاعات شما حذف نشده و پس از فعال‌سازی دوباره در دسترس خواهد بود.</p>
        <Link to="/panel" className="mt-5 inline-block rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white">بازگشت به صفحهٔ اصلی پنل</Link>
      </div>
    );
  }
  return <Outlet />;
}
