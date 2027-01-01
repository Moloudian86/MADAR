import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Layout } from "./components/Layout";
import { Spinner } from "./components/ui";
import { useAuth } from "./lib/auth";
import ActivityPage from "./pages/ActivityPage";
import Dashboard from "./pages/Dashboard";
import Login from "./pages/Login";
import NewSchool from "./pages/NewSchool";
import SchoolDetailPage from "./pages/SchoolDetailPage";
import SchoolsPage from "./pages/SchoolsPage";

/** Every page except the login needs the owner's login; otherwise the visitor is sent to /login. */
export function RequireAuth({ children }: { children: JSX.Element }) {
  const { owner, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <div className="p-10"><Spinner /></div>;
  if (!owner) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<RequireAuth><Layout /></RequireAuth>}>
        <Route index element={<Dashboard />} />
        <Route path="schools" element={<SchoolsPage />} />
        <Route path="schools/new" element={<NewSchool />} />
        <Route path="schools/:id" element={<SchoolDetailPage />} />
        <Route path="activity" element={<ActivityPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
