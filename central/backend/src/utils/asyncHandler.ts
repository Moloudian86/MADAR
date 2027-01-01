import { NextFunction, Request, RequestHandler, Response } from "express";

/** Lets route handlers use async/await; any error goes to the central error handler. */
export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };
