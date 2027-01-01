import { env } from "../../config/env";
import { prisma } from "../../config/prisma";
import { PRODUCT_VERSION } from "../../config/version";
import { product } from "../../config/product";
import { buildInstallationReport } from "../owner/centralReport";
import { currentSchemaVersion, getInstallationId, setBrand, setFeature } from "../owner/owner.service";
import { applyCentralConfig, ApplyIO } from "./central.apply";
import { HeartbeatDeps, HeartbeatOutcome, LinkRecord, heartbeatOnce, nextDelayMs } from "./central.core";
import { downloadLogo } from "./logoSync";
export { appendEnvFile } from "./envFile";
import { CONNECT_PATHS, HEADERS, PROTOCOL_VERSION, generateKeyPair, isPublicKey, keyFingerprint, publicKeyOf, signRequest, verifyResponse } from "./protocol";

/* ---------------------------------------------------------------- link state (database, no secret) */

let rememberedIntervalSec = 300; // what Central last asked for (in memory; the default is used after a restart until the first answer)

const prismaLink: HeartbeatDeps["link"] = {
  async read(): Promise<LinkRecord> {
    const r = await prisma.centralLink.findUnique({ where: { id: 1 } });
    return { state: (r?.state as LinkRecord["state"]) ?? "DISCONNECTED", appliedConfigVersion: r?.appliedConfigVersion ?? null, consecutiveFailures: r?.consecutiveFailures ?? 0, heartbeatIntervalSec: rememberedIntervalSec };
  },
  async save(p) {
    if (p.heartbeatIntervalSec) rememberedIntervalSec = p.heartbeatIntervalSec;
    const data: Record<string, unknown> = {};
    for (const k of ["state", "consecutiveFailures", "appliedConfigVersion", "lastAttemptAt", "lastSuccessAt", "lastErrorAt", "lastErrorCode", "lastSyncAt", "schoolStatus"] as const) if (k in p) data[k] = p[k];
    if ("lastSyncSummary" in p) data.lastSyncSummary = p.lastSyncSummary as never;
    if ("subscription" in p) {
      data.subscriptionStatus = p.subscription?.status ?? null;
      data.subscriptionPlan = p.subscription?.planName ?? null;
      data.subscriptionEndsAt = p.subscription ? new Date(`${p.subscription.endsAt}T00:00:00.000Z`) : null;
    }
    await prisma.centralLink.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data });
  },
};

const realApplyIO: ApplyIO = {
  setBrand: (input) => setBrand(input as never),
  setFeature: (i) => setFeature(i),
  downloadLogo: (url) => downloadLogo(url, env.uploadsDir),
  state: {
    logoSource: async () => (await prisma.centralLink.findUnique({ where: { id: 1 } }))?.appliedLogoSource ?? null,
    saveLogoSource: async (v) => { await prisma.centralLink.upsert({ where: { id: 1 }, create: { id: 1, appliedLogoSource: v }, update: { appliedLogoSource: v } }); },
    managedFeatures: async () => { const j = (await prisma.centralLink.findUnique({ where: { id: 1 } }))?.managedDisabledFeatures; return Array.isArray(j) ? j.filter((x): x is string => typeof x === "string") : []; },
    saveManagedFeatures: async (v) => { await prisma.centralLink.upsert({ where: { id: 1 }, create: { id: 1, managedDisabledFeatures: v }, update: { managedDisabledFeatures: v } }); },
  },
};

/* ---------------------------------------------------------------- the heartbeat */

/** One HTTP POST with a timeout. Only the allowed headers go out. */
function makePost(baseUrl: string, timeoutMs: number): HeartbeatDeps["post"] {
  return async (path, body, headers) => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetch(baseUrl + path, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body, redirect: "error", signal: ctl.signal });
      const text = await res.text();
      const h: Record<string, string> = {};
      res.headers.forEach((v, k) => { h[k.toLowerCase()] = v; });
      return { status: res.status, headers: h, text };
    } finally { clearTimeout(timer); }
  };
}

export async function buildReport() {
  const [installationId, schemaVersion, featureOverrides] = await Promise.all([getInstallationId(), currentSchemaVersion(), prisma.featureSetting.count()]);
  return buildInstallationReport({ installationId, productName: product.name, productVersion: PRODUCT_VERSION, schemaVersion, featureOverrides });
}

export class CentralNotConfigured extends Error { constructor(msg: string) { super(msg); } }

let running = false;
/** One report to Central now (the background loop and `npm run central -- sync` both use this). Never throws for a network problem: the outcome says what happened. */
export async function runHeartbeat(opts: { forceConfig?: boolean } = {}): Promise<HeartbeatOutcome> {
  if (!env.central) throw new CentralNotConfigured(env.centralProblem ?? "the connection to Central is not configured (MADAR_CENTRAL_URL, MADAR_CENTRAL_PUBLIC_KEY, MADAR_INSTALLATION_PRIVATE_KEY)");
  if (running) return { ok: false, state: "DISCONNECTED", code: "ALREADY_RUNNING" };
  running = true;
  try {
    const c = env.central;
    return await heartbeatOnce({
      post: makePost(c.url, c.timeoutMs), installationId: await getInstallationId(), privateKey: c.privateKey, centralPublicKey: c.publicKey,
      report: buildReport, link: prismaLink, applyConfig: (cfg) => applyCentralConfig(cfg, realApplyIO),
    }, opts);
  } finally { running = false; }
}

/** Background loop of the server: first report soon after start, then at the interval Central asked for (with back-off after failures). Never crashes the server. */
export function startCentralLink(log: Pick<Console, "log" | "warn" | "error"> = console): { stop(): void } | null {
  if (!env.central) {
    if (env.centralProblem) log.warn(`[central] not connected: ${env.centralProblem}`);
    return null;
  }
  let stopped = false;
  let timer: NodeJS.Timeout | null = null;
  const schedule = (ms: number) => { if (!stopped) { timer = setTimeout(() => void tick(), ms); timer.unref(); } };
  const tick = async () => {
    try {
      const o = await runHeartbeat();
      const link = await prismaLink.read();
      if (!o.ok && o.code !== "ALREADY_RUNNING") log.warn(`[central] report failed: ${o.code}`);
      else if (o.ok && o.summary?.skipped.length) log.warn(`[central] some settings were not applied: ${o.summary.skipped.map((s) => `${s.part} (${s.reason})`).join(", ")}`);
      schedule(nextDelayMs({ state: o.ok ? "CONNECTED" : o.state, failures: link.consecutiveFailures, intervalSec: link.heartbeatIntervalSec }));
    } catch (e) {
      log.error("[central] unexpected error:", e instanceof Error ? e.message : "error");
      schedule(nextDelayMs({ state: "DISCONNECTED", failures: 3, intervalSec: rememberedIntervalSec }));
    }
  };
  schedule(5_000);
  return { stop() { stopped = true; if (timer) clearTimeout(timer); } };
}

/* ---------------------------------------------------------------- activation with a one-time code (npm run central -- activate) */

export class ActivationError extends Error { constructor(public readonly code: string, message: string) { super(message); } }

const SAFE_URL = (raw: string): string => {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { throw new ActivationError("BAD_URL", "Central address is not valid"); }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  // MADAR_ALLOW_HTTP_CENTRAL=true is the explicit local-Docker mode (Task 6.3): Central is on the private container network.
  const allowHttp = (process.env.MADAR_ALLOW_HTTP_CENTRAL ?? "").trim().toLowerCase() === "true";
  if (u.protocol !== "https:" && !(u.protocol === "http:" && (local || !env.isProd || allowHttp))) throw new ActivationError("NOT_HTTPS", "Central address must start with https:// (http:// is accepted only for local development)");
  return u.origin;
};

/**
 * Connects THIS installation to Central with a one-time activation code. Creates a NEW key pair here: the public key goes to Central, the private key is returned
 * to the caller to be stored in .env (it is never written anywhere by this function). Central's answer must be signed by the PINNED Central public key.
 */
export async function activateInstallation(p: { centralUrl: string; centralPublicKey: string; code: string; fetchImpl?: typeof fetch }) {
  const url = SAFE_URL(p.centralUrl);
  if (!isPublicKey(p.centralPublicKey)) throw new ActivationError("BAD_CENTRAL_KEY", "The Central public key is not valid");
  const installationId = await getInstallationId();
  const keys = generateKeyPair();
  const raw = JSON.stringify({ protocol: PROTOCOL_VERSION, activationCode: p.code.trim(), installationId, publicKey: keys.publicKey, coreVersion: PRODUCT_VERSION, schemaVersion: await currentSchemaVersion() });
  const headers = signRequest({ privateKey: keys.privateKey, installationId, method: "POST", path: CONNECT_PATHS.activate, body: raw });
  let res: Response, text: string;
  try {
    res = await (p.fetchImpl ?? fetch)(url + CONNECT_PATHS.activate, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: raw, redirect: "error", signal: AbortSignal.timeout(15_000) });
    text = await res.text();
  } catch { throw new ActivationError("NETWORK", "Could not reach Central (check the address, the internet connection and the firewall)"); }
  let json: any = null; try { json = JSON.parse(text); } catch { /* */ }
  const h: Record<string, string> = {}; res.headers.forEach((v, k) => { h[k.toLowerCase()] = v; });
  if (res.status !== 200) {
    const c = typeof json?.code === "string" && /^[A-Z_]{3,40}$/.test(json.code) ? json.code : `HTTP_${res.status}`;
    throw new ActivationError(c, typeof json?.message === "string" ? String(json.message).slice(0, 200) : `Central refused the activation (${res.status})`);
  }
  if (!verifyResponse({ centralPublicKey: p.centralPublicKey, status: 200, requestNonce: headers[HEADERS.nonce], headers: h, body: text }) || json?.data?.activated !== true)
    throw new ActivationError("BAD_RESPONSE_SIGNATURE", "Central's answer is not signed by the public key you gave. Do NOT trust this connection: check the address and the key. (The code may already be used: ask for a new one.)");
  return { installationId, privateKey: keys.privateKey, publicKey: keys.publicKey, centralFingerprint: keyFingerprint(p.centralPublicKey), installationFingerprint: keyFingerprint(publicKeyOf(keys.privateKey)), heartbeatIntervalSec: Number(json.data.heartbeatIntervalSec) || 300 };
}

/** After a successful activation: remember (without any secret) that this installation was activated. */
export async function markActivated(): Promise<void> {
  const now = new Date();
  await prisma.centralLink.upsert({ where: { id: 1 }, create: { id: 1, state: "CONNECTED", activatedAt: now, lastSuccessAt: now }, update: { state: "CONNECTED", activatedAt: now, consecutiveFailures: 0, lastErrorCode: null, lastErrorAt: null } });
}

export const envLines = (r: { privateKey: string }, p: { centralUrl: string; centralPublicKey: string }) =>
  [`MADAR_CENTRAL_URL=${SAFE_URL(p.centralUrl)}`, `MADAR_CENTRAL_PUBLIC_KEY=${p.centralPublicKey}`, `MADAR_INSTALLATION_PRIVATE_KEY=${r.privateKey}`];
