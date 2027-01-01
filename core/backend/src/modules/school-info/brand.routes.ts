import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { sendSuccess } from "../../utils/response";
import { getBrand } from "./brand.service";

export const brandRouter = Router();

// Public and read-only: only names and a logo address, nothing about people.
brandRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    sendSuccess(res, await getBrand());
  })
);
