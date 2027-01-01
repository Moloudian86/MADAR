import { Request, Response, Router } from "express";
import { env } from "../../config/env";
import { connectLimiter } from "../../middlewares/rateLimit";
import { asyncHandler } from "../../utils/asyncHandler";
import { hashActivationCode } from "../../utils/activationCode";
import { ConnectDeps, ConnectReply, handleActivate, handleHeartbeat, publicKeyReply } from "./connect.core";
import { prismaConnectStore } from "./connect.store";
import { signResponse } from "./protocol";

/**
 * Machine-to-machine endpoints for school installations (no login cookie: every request is SIGNED, see protocol.ts):
 *   GET  /connect/public-key   Central's public key + fingerprint (for the school owner to pin)
 *   POST /connect/activate     first connection with a one-time activation code
 *   POST /connect/heartbeat    "I am alive" report; the answer carries the school's settings when they changed
 */
export const connectRouter = Router();

export const connectDeps = (): ConnectDeps => ({
  store: prismaConnectStore,
  signingPrivateKey: env.connect.signingPrivateKey,
  hashCode: hashActivationCode,
  heartbeatIntervalSec: env.connect.heartbeatIntervalSec,
});

/** Sends the reply; an authenticated reply is signed over the EXACT bytes that are sent. */
function send(res: Response, reply: ConnectReply) {
  const text = JSON.stringify(reply.body);
  res.setHeader("Cache-Control", "no-store");
  if (reply.signWithNonce && env.connect.signingPrivateKey) res.set(signResponse({ privateKey: env.connect.signingPrivateKey, status: reply.status, requestNonce: reply.signWithNonce, body: text }));
  res.status(reply.status).type("application/json").send(text);
}
const toRequest = (req: Request) => ({ headers: req.headers, rawBody: (req as Request & { rawBody?: Buffer }).rawBody ?? Buffer.alloc(0), body: req.body });

connectRouter.get("/public-key", (_req, res) => send(res, publicKeyReply(connectDeps())));
connectRouter.post("/activate", connectLimiter, asyncHandler(async (req, res) => send(res, await handleActivate(connectDeps(), toRequest(req)))));
connectRouter.post("/heartbeat", asyncHandler(async (req, res) => send(res, await handleHeartbeat(connectDeps(), toRequest(req)))));
