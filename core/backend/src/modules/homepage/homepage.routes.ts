import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { sendSuccess } from "../../utils/response";
import { publicHomepage } from "./homepage.service";

/** GET /api/v1/homepage  (public) : the hero picture + the ACTIVE statistics, nothing else. */
export const homepageRouter = Router();
homepageRouter.get("/", asyncHandler(async (_req, res) => sendSuccess(res, await publicHomepage())));
