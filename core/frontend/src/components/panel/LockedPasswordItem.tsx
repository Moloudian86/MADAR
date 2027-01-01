import { ReactNode } from "react";
import { useToast } from "../ui/Toast";

export const PASSWORD_LOCKED_MESSAGE = "فعلاً امکان تغییر رمز عبور وجود ندارد";

/** The "change password" menu entry while the school has switched it off for this role: faded, and a click only explains why. */
export default function LockedPasswordItem({ className, children }: { className: string; children: ReactNode }) {
  const toast = useToast();
  return (
    <button type="button" aria-disabled="true" title={PASSWORD_LOCKED_MESSAGE} onClick={() => toast("error", PASSWORD_LOCKED_MESSAGE)} className={`${className} w-full cursor-not-allowed text-start opacity-40`}>
      {children}
    </button>
  );
}
