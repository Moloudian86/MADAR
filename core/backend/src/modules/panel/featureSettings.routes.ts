import { Router } from "express";
import { authenticate } from "../../middlewares/auth";
import { ownerControlledRoute } from "../../middlewares/ownerControlled";
import { asyncHandler } from "../../utils/asyncHandler";
import { sendSuccess } from "../../utils/response";
import * as service from "./featureSettings.service";

/**
 * Site feature management belongs to the PRODUCT OWNER (contract limits), not to the school's admin.
 * The old admin endpoints are kept only as a closed door: every method on /panel/admin/feature-settings is refused with 403 (OWNER_CONTROLLED),
 * so an old client or a hand-made request gets a clear answer instead of changing anything. The settings are still ENFORCED on every request
 * (featureGuard / redactOverview) and are changed only through modules/owner/owner.service.ts (server tool today, MADAR Central later).
 */
export const featureSettingsAdminRouter = Router();
featureSettingsAdminRouter.all(/^\/feature-settings(\/.*)?$/, ownerControlledRoute);

/** What is hidden / switched off for the logged-in person's role (the website builds its menu and blocks pages from this). Any logged-in role. */
export const featuresMineRouter = Router();
featuresMineRouter.get("/features", authenticate, asyncHandler(async (req, res) => sendSuccess(res, await service.featuresOfRole(req.user!.role))));
