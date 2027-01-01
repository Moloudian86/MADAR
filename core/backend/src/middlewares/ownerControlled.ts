import { ApiError } from "../utils/ApiError";
import { OWNER_CONTROLLED_CODE } from "../config/settingsOwnership";

export const OWNER_CONTROLLED_MESSAGE = "این تنظیم در اختیار مالک محصول MADAR است و از پنل مدرسه قابل تغییر نیست";

/**
 * Server-side wall: if the body of a school-side request tries to set ANY field that belongs to the product owner, the whole request is refused
 * with 403 (OWNER_CONTROLLED) and nothing is saved. It does not matter whether the website has a screen for it: a hand-made API call is stopped here.
 */
export function rejectOwnerControlledFields(body: unknown, ownerFields: readonly string[]): void {
  if (!body || typeof body !== "object") return;
  const present = ownerFields.filter((f) => Object.prototype.hasOwnProperty.call(body, f));
  if (present.length) throw ApiError.forbidden(`${OWNER_CONTROLLED_MESSAGE} (${present.join("، ")})`, OWNER_CONTROLLED_CODE);
}

/** For whole routes that belong to the owner: always 403. */
export const ownerControlledRoute = (_req: unknown, _res: unknown, next: (e?: unknown) => void) =>
  next(ApiError.forbidden(OWNER_CONTROLLED_MESSAGE, OWNER_CONTROLLED_CODE));
