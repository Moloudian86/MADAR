import { Router } from "express";
import { MODULE_CATALOG } from "./config/catalog";
import { requireOwner } from "./middlewares/auth";
import { activityRouter } from "./modules/activity/activity.routes";
import { authRouter } from "./modules/auth/auth.routes";
import { connectRouter } from "./modules/connect/connect.routes";
import { dashboard } from "./modules/dashboard/dashboard.service";
import { activationCodesRouter, schoolsRouter } from "./modules/schools/schools.routes";
import { asyncHandler } from "./utils/asyncHandler";
import { sendSuccess } from "./utils/response";

export const apiRouter = Router();

apiRouter.use("/auth", authRouter);
// Signed requests of school installations (activation, heartbeat): no owner login, every request is authenticated by its Ed25519 signature.
apiRouter.use("/connect", connectRouter);

// Everything below needs a logged-in MADAR owner. There is no other role in MADAR Central.
apiRouter.use(requireOwner);
apiRouter.get("/dashboard", asyncHandler(async (_req, res) => sendSuccess(res, await dashboard())));
apiRouter.get("/catalog/modules", (_req, res) => sendSuccess(res, MODULE_CATALOG));
apiRouter.use("/schools", schoolsRouter);
apiRouter.use("/activation-codes", activationCodesRouter);
apiRouter.use("/activity", activityRouter);
