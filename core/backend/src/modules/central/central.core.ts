/**
 * The installation's side of the link to MADAR Central (Task 5): one signed "heartbeat" round trip, applying the settings that come back, retry / back-off.
 * Pure logic: network, database and the changes to the school are injected (`HeartbeatDeps`), so every rule is tested without a server or a database.
 *
 * Rules (the installation always calls Central; Central never calls the installation, so no inbound port is needed):
 *  - every request is signed with the installation's private key (kept only in .env); a fresh nonce for every attempt
 *  - an answer is trusted ONLY if its signature (Central's pinned public key) is valid AND belongs to this very request; otherwise nothing is applied
 *  - only the report allow-list (centralReport.ts) is ever sent. Nothing about students, parents, teachers, grades or content.
 *  - Central's settings are validated before use; a part that cannot be applied is skipped and reported, the other parts still apply
 */
import { z } from "zod";
import { CONNECT_PATHS, PROTOCOL_VERSION, signRequest, verifyResponse } from "./protocol";
import type { InstallationReport } from "../owner/centralReport";

export type LinkState = "CONNECTED" | "DISCONNECTED" | "DISABLED";

const hex6 = z.string().regex(/^#[0-9A-F]{6}$/).nullable();
/** What Central may send. Strict: an unknown part is refused instead of being guessed. */
export const coreConfigSchema = z.object({
  school: z.object({
    name: z.string().min(2).max(150), shortName: z.string().max(100).nullable(), schoolType: z.string().max(100).nullable(), logoUrl: z.string().max(500).nullable(),
    slogan: z.string().max(255), shortIntro: z.string().max(3000), about: z.string().max(10000), philosophy: z.string().max(10000),
    storyText: z.string().max(10000), address: z.string().max(500), phone: z.string().max(50), email: z.string().max(191),
    workingHours: z.string().max(255), principalName: z.string().max(120).nullable(),
    experienceYears: z.number().int().min(0).max(200).nullable(),
    // Grading mode (owner-managed). Optional: an older Central that does not send it leaves the school's mode untouched.
    gradingMode: z.enum(["AUTO", "OFF", "DESCRIPTIVE", "NUMERIC"]).optional(),
    descriptiveMaxGrade: z.number().int().min(0).max(20).optional(),
  }).strict(),
  theme: z.object({ primaryColor: hex6, accentColor: hex6 }).strict(),
  features: z.object({ disabled: z.array(z.object({ moduleKey: z.string().min(1).max(40), role: z.enum(["ADMIN", "STAFF", "TEACHER", "STUDENT", "PARENT"]) }).strict()).max(500) }).strict(),
  subscription: z.object({ status: z.enum(["TRIAL", "ACTIVE", "EXPIRED", "CANCELLED"]), planName: z.string().max(100).nullable(), startsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), endsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).strict().nullable(),
  license: z.object({ schoolStatus: z.enum(["PENDING", "ACTIVE", "SUSPENDED", "INACTIVE"]) }).strict(),
  grading: z.object({ mode: z.enum(["AUTO", "OFF", "DESCRIPTIVE", "NUMERIC"]), descriptiveMaxGrade: z.number().int().min(1).max(12) }).strict().optional(),
}).strict();
export type CoreConfig = z.infer<typeof coreConfigSchema>;

const answerSchema = z.object({
  success: z.literal(true),
  data: z.object({ serverTime: z.string(), status: z.literal("CONNECTED"), heartbeatIntervalSec: z.number().int().min(30).max(86_400), configVersion: z.string().regex(/^[0-9a-f]{16}$/), config: z.unknown().nullable() }),
});

export interface SyncSummary { applied: string[]; skipped: { part: string; reason: string }[]; /** true = something failed for a temporary reason: ask for the config again next time */ retry: boolean }

export interface LinkRecord {
  state: LinkState;
  appliedConfigVersion: string | null;
  consecutiveFailures: number;
  heartbeatIntervalSec: number;
}
export interface HeartbeatDeps {
  /** one HTTP POST. Throws on network error / timeout. */
  post(path: string, body: string, headers: Record<string, string>): Promise<{ status: number; headers: Record<string, string>; text: string }>;
  installationId: string;
  privateKey: string;
  centralPublicKey: string;
  report(): Promise<InstallationReport>;
  link: { read(): Promise<LinkRecord>; save(patch: Partial<LinkRecord> & { lastSuccessAt?: Date | null; lastAttemptAt?: Date; lastErrorAt?: Date | null; lastErrorCode?: string | null; lastSyncAt?: Date; lastSyncSummary?: unknown; schoolStatus?: string | null; subscription?: CoreConfig["subscription"] }): Promise<void> };
  applyConfig(config: CoreConfig): Promise<SyncSummary>;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  retry?: { attempts: number; baseDelayMs: number };
}

export type HeartbeatOutcome =
  | { ok: true; state: "CONNECTED"; configApplied: boolean; summary?: SyncSummary; configVersion: string; heartbeatIntervalSec: number }
  | { ok: false; state: LinkState; code: string; status?: number };

/** Errors worth trying again right now (the network, a busy Central); a 4xx is a decision and is not repeated. */
const transient = (status: number) => status >= 500 || status === 429 || status === 408;

export async function heartbeatOnce(deps: HeartbeatDeps, opts: { forceConfig?: boolean } = {}): Promise<HeartbeatOutcome> {
  const now = deps.now ?? (() => new Date());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const retry = deps.retry ?? { attempts: 3, baseDelayMs: 500 };
  const link = await deps.link.read();
  const body = JSON.stringify({ protocol: PROTOCOL_VERSION, report: await deps.report(), configVersion: link.appliedConfigVersion, ...(opts.forceConfig ? { forceConfig: true } : {}) });
  await deps.link.save({ lastAttemptAt: now() });

  const fail = async (code: string, status?: number, state: LinkState = "DISCONNECTED"): Promise<HeartbeatOutcome> => {
    await deps.link.save({ state, consecutiveFailures: link.consecutiveFailures + 1, lastErrorAt: now(), lastErrorCode: code });
    return { ok: false, state, code, status };
  };

  let res: { status: number; headers: Record<string, string>; text: string } | null = null;
  let nonce = "";
  let lastCode = "NETWORK";
  for (let attempt = 0; attempt < retry.attempts; attempt++) {
    if (attempt > 0) await sleep(retry.baseDelayMs * 2 ** (attempt - 1));
    const headers = signRequest({ privateKey: deps.privateKey, installationId: deps.installationId, method: "POST", path: CONNECT_PATHS.heartbeat, body, now: now().getTime() });
    nonce = headers["x-madar-nonce"];
    try {
      res = await deps.post(CONNECT_PATHS.heartbeat, body, headers);
    } catch (e) {
      res = null;
      lastCode = e instanceof Error && e.name === "AbortError" ? "TIMEOUT" : "NETWORK";
      continue;
    }
    if (!transient(res.status)) break;
    lastCode = `HTTP_${res.status}`;
    res = null;
  }
  if (!res) return fail(lastCode);

  // Is this really Central, answering THIS request? (If not: apply nothing, trust nothing in the body.)
  const authentic = verifyResponse({ centralPublicKey: deps.centralPublicKey, status: res.status, requestNonce: nonce, headers: res.headers, body: res.text, now: now().getTime() });
  let json: any = null;
  try { json = JSON.parse(res.text); } catch { /* handled below */ }

  if (res.status === 403 && authentic && json?.code === "INSTALLATION_DISABLED") {
    await deps.link.save({ state: "DISABLED", consecutiveFailures: 0, lastErrorAt: now(), lastErrorCode: "INSTALLATION_DISABLED" });
    return { ok: false, state: "DISABLED", code: "INSTALLATION_DISABLED", status: 403 };
  }
  if (res.status !== 200) {
    // unsigned refusals (401 / 400 ...) carry only a public code, never data we act on
    const code = typeof json?.code === "string" && /^[A-Z_]{3,40}$/.test(json.code) ? json.code : `HTTP_${res.status}`;
    return fail(code, res.status);
  }
  if (!authentic) return fail("BAD_RESPONSE_SIGNATURE", 200);
  const parsed = answerSchema.safeParse(json);
  if (!parsed.success) return fail("BAD_RESPONSE", 200);
  const d = parsed.data.data;

  let summary: SyncSummary | undefined;
  let applied = false;
  const save: Parameters<HeartbeatDeps["link"]["save"]>[0] = { state: "CONNECTED", consecutiveFailures: 0, lastSuccessAt: now(), lastErrorAt: null, lastErrorCode: null, heartbeatIntervalSec: d.heartbeatIntervalSec };
  if (d.config !== null) {
    const cfg = coreConfigSchema.safeParse(d.config);
    if (!cfg.success) {
      summary = { applied: [], skipped: [{ part: "config", reason: "INVALID_CONFIG" }], retry: false };
    } else {
      summary = await deps.applyConfig(cfg.data);
      applied = true;
      save.schoolStatus = cfg.data.license.schoolStatus;
      save.subscription = cfg.data.subscription;
    }
    save.lastSyncAt = now();
    save.lastSyncSummary = summary;
    // a temporary failure leaves the version unchanged, so the next heartbeat asks for the settings again
    if (!summary.retry) save.appliedConfigVersion = d.configVersion;
  }
  await deps.link.save(save);
  return { ok: true, state: "CONNECTED", configApplied: applied, summary, configVersion: d.configVersion, heartbeatIntervalSec: d.heartbeatIntervalSec };
}

/**
 * How long to wait before the next heartbeat. Normal: the interval Central asked for. After failures: quick at first (15 s), doubling up to the normal
 * interval, so a short outage is noticed soon but a long one does not hammer Central. Disabled: slower (3 x). +-20 % random spread so that many installations
 * do not all call at the same second. `rand` is 0..1 (injected for tests).
 */
export function nextDelayMs(p: { state: LinkState; failures: number; intervalSec: number; rand?: number }): number {
  const base = p.intervalSec * 1000;
  let ms = p.state === "DISABLED" ? Math.min(base * 3, 3_600_000) : p.failures > 0 ? Math.min(15_000 * 2 ** (p.failures - 1), base) : base;
  const spread = 0.8 + 0.4 * (p.rand ?? Math.random());
  ms = Math.round(ms * spread);
  return Math.max(5_000, ms);
}
