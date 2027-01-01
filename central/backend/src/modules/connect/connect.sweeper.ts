import { env } from "../../config/env";
import { sweepConnections } from "./connect.core";
import { prismaConnectStore } from "./connect.store";

/** Once a minute: installations that stopped reporting are marked DISCONNECTED (and the event is logged once). Started by server.ts only. */
export function startConnectionSweeper(): NodeJS.Timeout | null {
  if (!env.connect.signingPrivateKey) return null; // connections are not configured: nothing to watch
  const timer = setInterval(() => {
    sweepConnections(prismaConnectStore, new Date(), env.connect.disconnectAfterSec).catch((e) => console.error("connection sweep failed:", e instanceof Error ? e.message : "error"));
  }, 60_000);
  timer.unref();
  return timer;
}
