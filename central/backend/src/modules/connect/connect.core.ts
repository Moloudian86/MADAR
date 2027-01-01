/**
 * The decisions of MADAR Central about a school installation's signed requests (Task 5): activation with a one-time code, heartbeat + settings sync.
 * Pure logic: everything it needs from the database is behind `ConnectStore`, so the rules (forged request, replay, used code, disabled installation ...)
 * are tested without a database. The real store is connect.store.ts; the HTTP glue is connect.routes.ts.
 *
 * Nothing in here ever reads, stores or answers with a secret: Central only sees PUBLIC keys of installations.
 */
import { z } from "zod";
import { PROTOCOL_VERSION, CONNECT_PATHS, isInstallationId, isPublicKey, keyFingerprint, publicKeyOf, readRequestHeaders, sha256Hex, verifyRequest } from "./protocol";

export type ConnectionStatus = "CONNECTED" | "DISCONNECTED";

/** The settings Central sends to an installation. Only this: identity, branding, contract limits, subscription facts. Never anything about people. */
export interface CoreConfig {
  school: {
    name: string; shortName: string | null; schoolType: string | null; logoUrl: string | null;
    slogan: string; shortIntro: string; about: string; philosophy: string; storyText: string;
    address: string; phone: string; email: string; workingHours: string;
    principalName: string | null; experienceYears: number | null;
  };
  theme: { primaryColor: string | null; accentColor: string | null };
  grading: { mode: "AUTO" | "OFF" | "DESCRIPTIVE" | "NUMERIC"; descriptiveMaxGrade: number };
  features: { disabled: { moduleKey: string; role: string }[] };
  subscription: { status: string; planName: string | null; startsAt: string; endsAt: string } | null;
  license: { schoolStatus: string };
}
/** Short fingerprint of a config (first 16 hex characters of its SHA-256); equal config = equal version. Keys are built in a fixed order. */
export const configVersionOf = (c: CoreConfig): string => sha256Hex(JSON.stringify(c)).slice(0, 16);

export interface InstallationRec { schoolId: number; installationId: string; publicKey: string; status: ConnectionStatus; disabledAt: Date | null }
export interface CodeRec { id: number; schoolId: number; usedAt: Date | null; revokedAt: Date | null; expiresAt: Date; schoolStatus: string }
export type ActivateFailure = "CODE_USED" | "ALREADY_ACTIVATED" | "INSTALLATION_ID_IN_USE" | "SCHOOL_INACTIVE";

export interface ConnectStore {
  findInstallation(installationId: string): Promise<InstallationRec | null>;
  codeByHash(hash: string): Promise<CodeRec | null>;
  /** false = this (installation, nonce) pair was already used */
  claimNonce(installationId: string, nonce: string, now: Date): Promise<boolean>;
  /** ONE atomic step: marks the code used (only if it still is unused) + creates the installation + fills the school's installation fields */
  activate(i: { codeId: number; schoolId: number; installationId: string; publicKey: string; coreVersion: string; schemaVersion: string | null; now: Date }): Promise<{ ok: true } | { ok: false; reason: ActivateFailure }>;
  touch(i: { installationId: string; coreVersion: string; schemaVersion: string | null; appliedConfigVersion: string | null; now: Date }): Promise<{ schoolId: number; previousStatus: ConnectionStatus }>;
  buildConfig(schoolId: number, now: Date): Promise<CoreConfig>;
  recordEvent(e: { action: "INSTALLATION_ACTIVATED" | "INSTALLATION_CONNECTED" | "INSTALLATION_DISCONNECTED"; schoolId: number; summary: string; details?: unknown }): Promise<void>;
  /** CONNECTED installations (not disabled) whose last report is older than `before` -> DISCONNECTED; returns them */
  markDisconnected(before: Date): Promise<{ schoolId: number; installationId: string; lastSeenAt: Date | null }[]>;
  purgeNonces(olderThan: Date): Promise<void>;
}

export interface ConnectDeps {
  store: ConnectStore;
  /** Central's Ed25519 private key; null = connections are not configured (every endpoint answers 503) */
  signingPrivateKey: string | null;
  hashCode: (raw: string) => string;
  heartbeatIntervalSec: number;
  now?: () => Date;
}

export interface ConnectRequest { headers: Record<string, string | string[] | undefined>; rawBody: Uint8Array; body: unknown }
export interface ConnectReply {
  status: number;
  body: Record<string, unknown>;
  /** sign the answer (only for requests that were authenticated) */
  signWithNonce?: string;
}

const fail = (status: number, code: string, message: string): ConnectReply => ({ status, body: { success: false, code, message } });
const MESSAGES = {
  MALFORMED: "درخواست امضا ندارد یا قالب آن نامعتبر است",
  STALE: "زمان درخواست با زمان سرور اختلاف زیادی دارد؛ ساعت سرور مدرسه را درست کنید",
  UNAUTHORIZED: "احراز هویت نصب ناموفق بود",
  REPLAY: "این درخواست قبلاً ارسال شده است",
  NOT_CONFIGURED: "اتصال نصب‌ها در این Central تنظیم نشده است",
} as const;

const versionText = z.string().trim().min(1).max(20);
const activateBody = z.object({
  protocol: z.literal(PROTOCOL_VERSION),
  activationCode: z.string().trim().min(10).max(80),
  installationId: z.string().refine(isInstallationId, "installationId معتبر نیست"),
  publicKey: z.string().refine(isPublicKey, "publicKey معتبر نیست"),
  coreVersion: versionText,
  schemaVersion: z.string().trim().max(100).nullish().transform((v) => v || null),
}).strict();

/** The ONLY facts an installation may report (same allow-list as the School's centralReport). */
const heartbeatBody = z.object({
  protocol: z.literal(PROTOCOL_VERSION),
  report: z.object({
    installationId: z.string().refine(isInstallationId),
    product: z.object({ name: z.string().max(60), version: versionText }).strict(),
    schemaVersion: z.string().max(100).nullable(),
    featureOverrides: z.number().int().min(0).max(100_000),
  }).strict(),
  /** fingerprint of the settings the installation currently has applied (null = none yet) */
  configVersion: z.string().regex(/^[0-9a-f]{16}$/).nullable(),
  forceConfig: z.boolean().optional(),
}).strict();

/** The public key + fingerprint that school owners must pin (shown on the Central owner's screen / `npm run connect:keys`). */
export function publicKeyReply(deps: ConnectDeps): ConnectReply {
  if (!deps.signingPrivateKey) return fail(503, "CONNECT_NOT_CONFIGURED", MESSAGES.NOT_CONFIGURED);
  const publicKey = publicKeyOf(deps.signingPrivateKey);
  return { status: 200, body: { success: true, data: { protocol: PROTOCOL_VERSION, publicKey, fingerprint: keyFingerprint(publicKey) } } };
}

export async function handleActivate(deps: ConnectDeps, req: ConnectRequest): Promise<ConnectReply> {
  if (!deps.signingPrivateKey) return fail(503, "CONNECT_NOT_CONFIGURED", MESSAGES.NOT_CONFIGURED);
  const now = (deps.now ?? (() => new Date()))();
  const h = readRequestHeaders(req.headers);
  if (!h.ok) return fail(400, "MALFORMED", MESSAGES.MALFORMED);
  const parsed = activateBody.safeParse(req.body);
  if (!parsed.success) return fail(400, "INVALID_BODY", "اطلاعات فعال‌سازی نامعتبر است");
  const b = parsed.data;
  if (b.installationId.toLowerCase() !== h.installationId) return fail(400, "INSTALLATION_MISMATCH", "شناسهٔ نصب در سرصفحه و بدنه یکی نیست");
  // proof of possession: the request must be signed by the private key that belongs to the public key it announces
  const check = verifyRequest({ method: "POST", path: CONNECT_PATHS.activate, headers: req.headers, body: req.rawBody, publicKey: b.publicKey, now: now.getTime() });
  if (!check.ok) return check.reason === "STALE" ? fail(401, "STALE_REQUEST", MESSAGES.STALE) : fail(401, "BAD_SIGNATURE", MESSAGES.UNAUTHORIZED);
  if (!(await deps.store.claimNonce(h.installationId, h.nonce, now))) return fail(401, "REPLAY", MESSAGES.REPLAY);

  const code = await deps.store.codeByHash(deps.hashCode(b.activationCode));
  if (!code) return fail(400, "CODE_INVALID", "کد فعال‌سازی معتبر نیست");
  if (code.usedAt) return fail(409, "CODE_USED", "این کد فعال‌سازی قبلاً استفاده شده است");
  if (code.revokedAt) return fail(409, "CODE_REVOKED", "این کد فعال‌سازی لغو شده است");
  if (code.expiresAt <= now) return fail(409, "CODE_EXPIRED", "این کد فعال‌سازی منقضی شده است");
  if (code.schoolStatus === "INACTIVE") return fail(409, "SCHOOL_INACTIVE", "این مدرسه غیرفعال است");

  const r = await deps.store.activate({ codeId: code.id, schoolId: code.schoolId, installationId: h.installationId, publicKey: b.publicKey, coreVersion: b.coreVersion, schemaVersion: b.schemaVersion, now });
  if (!r.ok) {
    const m: Record<ActivateFailure, [number, string]> = {
      CODE_USED: [409, "این کد فعال‌سازی قبلاً استفاده شده است"],
      ALREADY_ACTIVATED: [409, "برای این مدرسه قبلاً یک نصب فعال شده است؛ برای نصب مجدد ابتدا اتصال را در Central بازنشانی کنید"],
      INSTALLATION_ID_IN_USE: [409, "این شناسهٔ نصب برای مدرسهٔ دیگری ثبت شده است"],
      SCHOOL_INACTIVE: [409, "این مدرسه غیرفعال است"],
    };
    return fail(m[r.reason][0], r.reason, m[r.reason][1]);
  }
  await deps.store.recordEvent({ action: "INSTALLATION_ACTIVATED", schoolId: code.schoolId, summary: "نصب مدرسه با کد فعال‌سازی متصل شد", details: { installationId: h.installationId, coreVersion: b.coreVersion } });
  return {
    status: 200, signWithNonce: h.nonce,
    body: { success: true, data: { activated: true, installationId: h.installationId, status: "CONNECTED", heartbeatIntervalSec: deps.heartbeatIntervalSec, centralKeyFingerprint: keyFingerprint(publicKeyOf(deps.signingPrivateKey)) } },
  };
}

export async function handleHeartbeat(deps: ConnectDeps, req: ConnectRequest): Promise<ConnectReply> {
  if (!deps.signingPrivateKey) return fail(503, "CONNECT_NOT_CONFIGURED", MESSAGES.NOT_CONFIGURED);
  const now = (deps.now ?? (() => new Date()))();
  const h = readRequestHeaders(req.headers);
  if (!h.ok) return fail(400, "MALFORMED", MESSAGES.MALFORMED);
  const inst = await deps.store.findInstallation(h.installationId);
  // an unknown installation and a wrong signature look the same from outside (no way to find out which installations exist)
  if (!inst) return fail(401, "UNAUTHORIZED", MESSAGES.UNAUTHORIZED);
  const check = verifyRequest({ method: "POST", path: CONNECT_PATHS.heartbeat, headers: req.headers, body: req.rawBody, publicKey: inst.publicKey, now: now.getTime() });
  if (!check.ok) return check.reason === "STALE" ? fail(401, "STALE_REQUEST", MESSAGES.STALE) : fail(401, "UNAUTHORIZED", MESSAGES.UNAUTHORIZED);
  if (!(await deps.store.claimNonce(h.installationId, h.nonce, now))) return fail(401, "REPLAY", MESSAGES.REPLAY);

  const parsed = heartbeatBody.safeParse(req.body);
  if (!parsed.success) return { ...fail(400, "INVALID_BODY", "گزارش نصب نامعتبر است"), signWithNonce: h.nonce };
  const b = parsed.data;
  if (b.report.installationId.toLowerCase() !== h.installationId) return { ...fail(400, "INSTALLATION_MISMATCH", "شناسهٔ نصب در گزارش با سرصفحه یکی نیست"), signWithNonce: h.nonce };
  if (inst.disabledAt) return { ...fail(403, "INSTALLATION_DISABLED", "این نصب توسط مالک محصول غیرفعال شده است"), signWithNonce: h.nonce };

  const t = await deps.store.touch({ installationId: h.installationId, coreVersion: b.report.product.version, schemaVersion: b.report.schemaVersion, appliedConfigVersion: b.configVersion, now });
  if (t.previousStatus === "DISCONNECTED") await deps.store.recordEvent({ action: "INSTALLATION_CONNECTED", schoolId: t.schoolId, summary: "ارتباط نصب مدرسه دوباره برقرار شد", details: { installationId: h.installationId } });
  const config = await deps.store.buildConfig(t.schoolId, now);
  const configVersion = configVersionOf(config);
  return {
    status: 200, signWithNonce: h.nonce,
    body: { success: true, data: { serverTime: now.toISOString(), status: "CONNECTED", heartbeatIntervalSec: deps.heartbeatIntervalSec, configVersion, config: b.forceConfig || b.configVersion !== configVersion ? config : null } },
  };
}

/** Run every minute: installations that stopped reporting become DISCONNECTED (and the event is recorded once). Also forgets old nonces. */
export async function sweepConnections(store: ConnectStore, now: Date, disconnectAfterSec: number): Promise<number> {
  const lost = await store.markDisconnected(new Date(now.getTime() - disconnectAfterSec * 1000));
  for (const l of lost) await store.recordEvent({ action: "INSTALLATION_DISCONNECTED", schoolId: l.schoolId, summary: "ارتباط نصب مدرسه قطع شد (گزارش دریافت نشد)", details: { installationId: l.installationId, lastSeenAt: l.lastSeenAt } });
  await store.purgeNonces(new Date(now.getTime() - 15 * 60 * 1000));
  return lost.length;
}
