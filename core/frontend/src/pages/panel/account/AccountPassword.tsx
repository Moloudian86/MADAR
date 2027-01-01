import { useNavigate } from "react-router-dom";
import { HOME_BY_ROLE, useAuth } from "../../../auth/AuthContext";
import PasswordForm from "../../../components/panel/PasswordForm";
import { Card, PanelTitle } from "../../../components/panel/PanelUi";
import { PASSWORD_LOCKED_MESSAGE } from "../../../components/panel/LockedPasswordItem";
import { useToast } from "../../../components/ui/Toast";

/** "تغییر رمز عبور" for every role. */
export default function AccountPassword() {
  const toast = useToast();
  const navigate = useNavigate();
  const { user } = useAuth();
  if (user?.canChangePassword === false) {
    return (
      <>
        <PanelTitle title="تغییر رمز عبور" />
        <Card className="max-w-md"><p role="status" className="text-sm text-ink/70">{PASSWORD_LOCKED_MESSAGE}</p></Card>
      </>
    );
  }
  return (
    <>
      <PanelTitle title="تغییر رمز عبور" subtitle="با تغییر رمز، ورود شما در دستگاه‌های دیگر پایان می‌یابد" />
      <Card className="max-w-md">
        <PasswordForm first={false} idPrefix="acc-pw" onDone={(u) => { toast("success", "رمز عبور با موفقیت تغییر کرد"); navigate(HOME_BY_ROLE[u.role]); }} />
      </Card>
    </>
  );
}
