import { useAuth } from "../../auth/AuthContext";
import AdminShell from "../admin/AdminShell";
import PanelLayout from "./PanelLayout";

/** /panel/*: ADMIN and STAFF get the admin shell; teacher, student and parent keep their own layout. */
export default function PanelFrame() {
  const { user } = useAuth();
  if (user && (user.role === "ADMIN" || user.role === "STAFF")) return <AdminShell />;
  return <PanelLayout />;
}
