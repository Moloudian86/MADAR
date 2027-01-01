import { Navigate, Outlet, useLocation } from "react-router-dom";
import { HOME_BY_ROLE, useAuth, useCan } from "../../auth/AuthContext";
import { Permission, Role } from "../../panelTypes";
import { Skeleton } from "../ui/States";

/** Wraps all /panel pages: not logged in -> login page (and come back here afterwards). */
export function RequireAuth({ children }: { children: JSX.Element }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="mx-auto max-w-5xl p-8"><Skeleton className="h-64" /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  // Temporary password: nothing else is allowed before it is changed.
  if (user.mustChangePassword) return <Navigate to="/change-password" replace />;
  return children;
}

/** Wraps one role's pages: a teacher typing /panel/admin in the address bar is sent to his own panel. */
export function RoleGate({ role }: { role: Role | Role[] }) {
  const { user } = useAuth();
  if (!user) return null;
  const allowed = Array.isArray(role) ? role : [role];
  if (!allowed.includes(user.role)) return <Navigate to={HOME_BY_ROLE[user.role]} replace />;
  return <Outlet />;
}

/** /panel itself: send everybody to their own panel. */
export function PanelRedirect() {
  const { user } = useAuth();
  return <Navigate to={user ? HOME_BY_ROLE[user.role] : "/login"} replace />;
}

/** Inside the admin area: a page for people with a permission. Without it a friendly "no access" box (the server refuses the data anyway). */
export function PermissionGate({ permission }: { permission: Permission | readonly Permission[] }) {
  const can = useCan();
  if (!can(permission)) {
    return (
      <div role="alert" className="rounded-2xl bg-white p-10 text-center ring-1 ring-primary/10">
        <p className="text-lg font-extrabold text-primary">به این بخش دسترسی ندارید</p>
        <p className="mt-2 text-sm text-ink/65">اگر فکر می‌کنید باید دسترسی داشته باشید، با مدیر مدرسه صحبت کنید.</p>
      </div>
    );
  }
  return <Outlet />;
}
