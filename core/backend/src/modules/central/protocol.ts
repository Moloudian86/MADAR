/**
 * MADAR Central <-> MADAR School Core: the signed-message protocol (version 1).
 *
 * THIS FILE IS IDENTICAL IN BOTH PROJECTS (Central: src/modules/connect/protocol.ts, School: src/modules/central/protocol.ts).
 * It only uses Node's built-in `crypto`; a test in each project checks the same fixed test vector, so the two copies can never drift apart unnoticed.
 *
 * - Every request of an installation is signed with Ed25519 (the installation's PRIVATE key never leaves the school's server; Central stores only the public key).
 * - What is signed: method, path, installation id, timestamp, a random nonce and the SHA-256 of the exact body bytes. Nobody can change the body, replay an
 *   old message (timestamp window + one-time nonce kept by Central) or sign for another installation.
 * - Every answer of Central is signed with Central's key over: status, the nonce of THAT request, a timestamp and the body hash, so the school can be sure
 *   the answer comes from Central and belongs to its own request (a recorded answer cannot be replayed for a different request).
 * Keys travel as base64 (private: PKCS8 DER, public: SPKI DER). No secret is ever put into a message, a log or an error.
 */
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign, verify } from "crypto";

export const PROTOCOL_VERSION = 1;
/** how far a timestamp may be from the receiver's clock */
export const MAX_SKEW_MS = 5 * 60 * 1000;
/** all machine-to-machine endpoints live under this prefix (Central) */
export const CONNECT_BASE = "/api/v1/connect";
export const CONNECT_PATHS = { activate: `${CONNECT_BASE}/activate`, heartbeat: `${CONNECT_BASE}/heartbeat`, publicKey: `${CONNECT_BASE}/public-key` } as const;

export const HEADERS = {
  installation: "x-madar-installation",
  timestamp: "x-madar-timestamp",
  nonce: "x-madar-nonce",
  signature: "x-madar-signature",
  protocol: "x-madar-protocol",
} as const;

const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const NONCE = /^[0-9a-f]{32}$/;
const B64 = /^[A-Za-z0-9+/]+={0,2}$/;

export const isInstallationId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
export const sha256Hex = (data: Uint8Array | string): string => createHash("sha256").update(data).digest("hex");
export const newNonce = (): string => randomBytes(16).toString("hex");

export function generateKeyPair(): { privateKey: string; publicKey: string } {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  return { privateKey: privateKey.export({ type: "pkcs8", format: "der" }).toString("base64"), publicKey: publicKey.export({ type: "spki", format: "der" }).toString("base64") };
}

/** The public key that belongs to a private key (so only ONE of them has to be configured where the private key lives). */
export function publicKeyOf(privateKeyB64: string): string {
  return createPublicKey(createPrivateKey({ key: Buffer.from(privateKeyB64, "base64"), format: "der", type: "pkcs8" })).export({ type: "spki", format: "der" }).toString("base64");
}

/** Short, harmless text that lets a person compare two public keys by eye (first 16 hex characters of the SHA-256 of the key). */
export const keyFingerprint = (publicKeyB64: string): string => sha256Hex(Buffer.from(publicKeyB64, "base64")).slice(0, 16).replace(/(.{4})/g, "$1 ").trim();

/** true only for a well-formed base64 Ed25519 public key (SPKI DER) */
export function isPublicKey(v: unknown): v is string {
  if (typeof v !== "string" || v.length < 40 || v.length > 120 || !B64.test(v)) return false;
  try { return createPublicKey({ key: Buffer.from(v, "base64"), format: "der", type: "spki" }).asymmetricKeyType === "ed25519"; } catch { return false; }
}

export const canonicalRequest = (p: { method: string; path: string; installationId: string; timestamp: number; nonce: string; bodySha256: string }): string =>
  ["MADAR-REQ-1", p.method.toUpperCase(), p.path, p.installationId.toLowerCase(), String(p.timestamp), p.nonce, p.bodySha256].join("\n");

export const canonicalResponse = (p: { status: number; requestNonce: string; timestamp: number; bodySha256: string }): string =>
  ["MADAR-RES-1", String(p.status), p.requestNonce, String(p.timestamp), p.bodySha256].join("\n");

const signText = (privateKeyB64: string, text: string): string =>
  sign(null, Buffer.from(text, "utf8"), createPrivateKey({ key: Buffer.from(privateKeyB64, "base64"), format: "der", type: "pkcs8" })).toString("base64");

function verifyText(publicKeyB64: string, text: string, signatureB64: string): boolean {
  try {
    if (!B64.test(signatureB64) || signatureB64.length > 128) return false;
    return verify(null, Buffer.from(text, "utf8"), createPublicKey({ key: Buffer.from(publicKeyB64, "base64"), format: "der", type: "spki" }), Buffer.from(signatureB64, "base64"));
  } catch { return false; }
}

export const isFresh = (timestampMs: number, nowMs: number, skewMs: number = MAX_SKEW_MS): boolean => Number.isFinite(timestampMs) && Math.abs(nowMs - timestampMs) <= skewMs;

/** Headers of a signed request (the school side). `nonce` and `now` can be fixed only by tests. */
export function signRequest(p: { privateKey: string; installationId: string; method: string; path: string; body: Uint8Array | string; now?: number; nonce?: string }): Record<string, string> {
  const timestamp = p.now ?? Date.now(), nonce = p.nonce ?? newNonce();
  const text = canonicalRequest({ method: p.method, path: p.path, installationId: p.installationId, timestamp, nonce, bodySha256: sha256Hex(p.body) });
  return { [HEADERS.installation]: p.installationId, [HEADERS.timestamp]: String(timestamp), [HEADERS.nonce]: nonce, [HEADERS.signature]: signText(p.privateKey, text), [HEADERS.protocol]: String(PROTOCOL_VERSION) };
}

export type RequestCheck =
  | { ok: true; installationId: string; nonce: string; timestamp: number }
  | { ok: false; reason: "MALFORMED" | "STALE" | "BAD_SIGNATURE" };

/** Reads the signed headers WITHOUT trusting them yet (used to find which installation is calling). */
export function readRequestHeaders(headers: Record<string, string | string[] | undefined>): { ok: true; installationId: string; nonce: string; timestamp: number; signature: string } | { ok: false } {
  const one = (k: string) => { const v = headers[k]; return typeof v === "string" ? v : undefined; };
  const installationId = one(HEADERS.installation), nonce = one(HEADERS.nonce), signature = one(HEADERS.signature), ts = one(HEADERS.timestamp);
  if (!isInstallationId(installationId) || !nonce || !NONCE.test(nonce) || !signature || !ts || !/^\d{10,15}$/.test(ts)) return { ok: false };
  return { ok: true, installationId: installationId.toLowerCase(), nonce, timestamp: Number(ts), signature };
}

/** Central side: is this request genuinely signed by the holder of `publicKey`, and fresh? (The one-time nonce is checked by the caller's store.) */
export function verifyRequest(p: { method: string; path: string; headers: Record<string, string | string[] | undefined>; body: Uint8Array | string; publicKey: string; now?: number }): RequestCheck {
  const h = readRequestHeaders(p.headers);
  if (!h.ok) return { ok: false, reason: "MALFORMED" };
  if (!isFresh(h.timestamp, p.now ?? Date.now())) return { ok: false, reason: "STALE" };
  const text = canonicalRequest({ method: p.method, path: p.path, installationId: h.installationId, timestamp: h.timestamp, nonce: h.nonce, bodySha256: sha256Hex(p.body) });
  return verifyText(p.publicKey, text, h.signature) ? { ok: true, installationId: h.installationId, nonce: h.nonce, timestamp: h.timestamp } : { ok: false, reason: "BAD_SIGNATURE" };
}

/** Central side: headers that sign an answer. */
export function signResponse(p: { privateKey: string; status: number; requestNonce: string; body: Uint8Array | string; now?: number }): Record<string, string> {
  const timestamp = p.now ?? Date.now();
  return { [HEADERS.timestamp]: String(timestamp), [HEADERS.signature]: signText(p.privateKey, canonicalResponse({ status: p.status, requestNonce: p.requestNonce, timestamp, bodySha256: sha256Hex(p.body) })), [HEADERS.protocol]: String(PROTOCOL_VERSION) };
}

/** School side: is this answer really from Central, fresh, and for MY request (`requestNonce`)? */
export function verifyResponse(p: { centralPublicKey: string; status: number; requestNonce: string; headers: Record<string, string | string[] | undefined>; body: Uint8Array | string; now?: number }): boolean {
  const one = (k: string) => { const v = p.headers[k]; return typeof v === "string" ? v : undefined; };
  const ts = one(HEADERS.timestamp), sig = one(HEADERS.signature);
  if (!ts || !sig || !/^\d{10,15}$/.test(ts) || !isFresh(Number(ts), p.now ?? Date.now())) return false;
  return verifyText(p.centralPublicKey, canonicalResponse({ status: p.status, requestNonce: p.requestNonce, timestamp: Number(ts), bodySha256: sha256Hex(p.body) }), sig);
}
