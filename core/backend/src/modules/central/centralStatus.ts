import { env } from "../../config/env";
import { prisma } from "../../config/prisma";
import { keyFingerprint, publicKeyOf } from "./protocol";

/**
 * What the owner may see about the link to Central. NEVER contains a key or a secret: only whether things are configured and a short fingerprint of the PUBLIC keys.
 */
export async function readCentralStatus() {
  const row = await prisma.centralLink.findUnique({ where: { id: 1 } });
  return {
    configured: !!env.central,
    problem: env.centralProblem,
    centralUrl: env.central?.url ?? null,
    centralKeyFingerprint: env.central ? keyFingerprint(env.central.publicKey) : null,
    installationKeyFingerprint: env.central ? keyFingerprint(publicKeyOf(env.central.privateKey)) : null,
    state: row ? row.state : env.central ? "DISCONNECTED" : "NOT_CONNECTED",
    activatedAt: row?.activatedAt ?? null,
    lastSuccessAt: row?.lastSuccessAt ?? null,
    lastAttemptAt: row?.lastAttemptAt ?? null,
    lastErrorCode: row?.lastErrorCode ?? null,
    lastErrorAt: row?.lastErrorAt ?? null,
    consecutiveFailures: row?.consecutiveFailures ?? 0,
    appliedConfigVersion: row?.appliedConfigVersion ?? null,
    lastSyncAt: row?.lastSyncAt ?? null,
    lastSyncSummary: row?.lastSyncSummary ?? null,
    subscription: row?.subscriptionStatus ? { status: row.subscriptionStatus, plan: row.subscriptionPlan, endsAt: row.subscriptionEndsAt } : null,
    schoolStatus: row?.schoolStatus ?? null,
  };
}
