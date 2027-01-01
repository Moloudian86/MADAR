/**
 * Central <-> installation connection rules, WITHOUT a database:  npm run test:connect
 * The real protocol code (Ed25519 signatures) and the real decision logic run against an in-memory store, with an installation simulated by this file.
 * (The same flows against the real HTTP API and MySQL: src/tests/connect.it.ts.)
 */
import {
  ConnectDeps, ConnectReply, ConnectRequest, ConnectStore, CoreConfig, InstallationRec, CodeRec, configVersionOf, handleActivate, handleHeartbeat, publicKeyReply, sweepConnections,
} from "../modules/connect/connect.core";
import { CONNECT_PATHS, HEADERS, generateKeyPair, keyFingerprint, publicKeyOf, signRequest, signResponse, verifyResponse, verifyRequest, PROTOCOL_VERSION } from "../modules/connect/protocol";

let passed = 0, failed = 0;
const ok = (name: string, cond: boolean, detail = "") => { if (cond) { passed++; console.log(`  ✔ ${name}`); } else { failed++; console.log(`  ✘ ${name}${detail ? "  →  " + detail : ""}`); } };
const section = (t: string) => console.log(`\n${t}`);

// ---------- an in-memory ConnectStore (same rules as the database one) ----------
const CODE = "MADAR-AAAA-BBBB-CCCC-DDDD-EEEE-FFFF";
class MemStore implements ConnectStore {
  installations = new Map<string, InstallationRec & { lastSeenAt: Date | null; activatedAt: Date; applied: string | null }>();
  codes = new Map<string, CodeRec>();
  nonces = new Set<string>();
  events: { action: string; schoolId: number; summary: string; details?: unknown }[] = [];
  schoolStatus = "PENDING";
  config: CoreConfig = { school: { name: "مدرسهٔ آزمایشی", shortName: null, schoolType: "دبیرستان", logoUrl: null, slogan: "شعار آزمایشی", shortIntro: "معرفی کوتاه", about: "دربارهٔ مدرسهٔ آزمایشی", philosophy: "فلسفهٔ آزمایشی", storyText: "آغاز | متن آغاز", address: "نشانی آزمایشی", phone: "02112345678", email: "info@test.example", workingHours: "شنبه تا چهارشنبه", principalName: "مدیر آزمایشی", experienceYears: 12 }, theme: { primaryColor: "#0B6E4F", accentColor: null }, grading: { mode: "AUTO", descriptiveMaxGrade: 6 }, features: { disabled: [{ moduleKey: "onlineExams", role: "STUDENT" }] }, subscription: { status: "ACTIVE", planName: "پایه", startsAt: "2026-01-01", endsAt: "2027-01-01" }, license: { schoolStatus: "ACTIVE" } };
  async findInstallation(id: string) { const i = this.installations.get(id); return i ? { schoolId: i.schoolId, installationId: id, publicKey: i.publicKey, status: i.status, disabledAt: i.disabledAt } : null; }
  async codeByHash(hash: string) { return this.codes.get(hash) ?? null; }
  async claimNonce(id: string, nonce: string) { const k = `${id}:${nonce}`; if (this.nonces.has(k)) return false; this.nonces.add(k); return true; }
  async activate(i: Parameters<ConnectStore["activate"]>[0]) {
    const code = [...this.codes.values()].find((c) => c.id === i.codeId)!;
    if ([...this.installations.values()].some((x) => x.schoolId === i.schoolId)) return { ok: false as const, reason: "ALREADY_ACTIVATED" as const };
    if (this.installations.has(i.installationId)) return { ok: false as const, reason: "INSTALLATION_ID_IN_USE" as const };
    if (code.usedAt || code.revokedAt || code.expiresAt <= i.now) return { ok: false as const, reason: "CODE_USED" as const };
    code.usedAt = i.now;
    this.installations.set(i.installationId, { schoolId: i.schoolId, installationId: i.installationId, publicKey: i.publicKey, status: "CONNECTED", disabledAt: null, lastSeenAt: i.now, activatedAt: i.now, applied: null });
    this.schoolStatus = "ACTIVE";
    return { ok: true as const };
  }
  async touch(i: Parameters<ConnectStore["touch"]>[0]) { const x = this.installations.get(i.installationId)!; const prev = x.status; x.status = "CONNECTED"; x.lastSeenAt = i.now; x.applied = i.appliedConfigVersion; return { schoolId: x.schoolId, previousStatus: prev }; }
  async buildConfig() { return JSON.parse(JSON.stringify(this.config)) as CoreConfig; }
  async recordEvent(e: { action: string; schoolId: number; summary: string; details?: unknown }) { this.events.push(e); }
  async markDisconnected(before: Date) {
    const lost: { schoolId: number; installationId: string; lastSeenAt: Date | null }[] = [];
    for (const x of this.installations.values()) if (x.status === "CONNECTED" && !x.disabledAt && (x.lastSeenAt ?? x.activatedAt) < before) { x.status = "DISCONNECTED"; lost.push({ schoolId: x.schoolId, installationId: x.installationId, lastSeenAt: x.lastSeenAt }); }
    return lost;
  }
  async purgeNonces() { /* kept in memory for the test */ }
}

const central = generateKeyPair();
let clock = new Date("2026-12-27T10:00:00.000Z");
const store = new MemStore();
const hashCode = (raw: string) => "h:" + raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
store.codes.set(hashCode(CODE), { id: 1, schoolId: 7, usedAt: null, revokedAt: null, expiresAt: new Date("2027-01-10T00:00:00Z"), schoolStatus: "PENDING" });
const deps: ConnectDeps = { store, signingPrivateKey: central.privateKey, hashCode, heartbeatIntervalSec: 300, now: () => clock };

// ---------- an installation, simulated ----------
const inst = generateKeyPair();
const INSTALLATION_ID = "aaaaaaaa-1111-4222-8333-bbbbbbbbbbbb";
const bytes = (o: unknown) => Buffer.from(JSON.stringify(o));
function request(path: string, body: unknown, over: { privateKey?: string; installationId?: string; now?: number; nonce?: string; rawBody?: Buffer } = {}): ConnectRequest {
  const raw = over.rawBody ?? bytes(body);
  const headers = signRequest({ privateKey: over.privateKey ?? inst.privateKey, installationId: over.installationId ?? INSTALLATION_ID, method: "POST", path, body: raw, now: over.now ?? clock.getTime(), nonce: over.nonce });
  return { headers, rawBody: raw, body };
}
const activationBody = (over: Record<string, unknown> = {}) => ({ protocol: 1, activationCode: CODE, installationId: INSTALLATION_ID, publicKey: inst.publicKey, coreVersion: "1.2.0", schemaVersion: "20261227090000_central_link", ...over });
const hbBody = (configVersion: string | null = null, extra: Record<string, unknown> = {}) => ({ protocol: 1, report: { installationId: INSTALLATION_ID, product: { name: "MADAR School", version: "1.2.0" }, schemaVersion: "x", featureOverrides: 2 }, configVersion, ...extra });
const code = (r: ConnectReply) => (r.body as { code?: string }).code;
const data = (r: ConnectReply) => (r.body as { data: any }).data;
const answerVerifies = (r: ConnectReply, req: ConnectRequest) => {
  if (!r.signWithNonce) return false;
  const text = JSON.stringify(r.body);
  return verifyResponse({ centralPublicKey: publicKeyOf(central.privateKey), status: r.status, requestNonce: r.signWithNonce, headers: signResponse({ privateKey: central.privateKey, status: r.status, requestNonce: r.signWithNonce, body: text, now: clock.getTime() }), body: text, now: clock.getTime() }) && r.signWithNonce === (req.headers[HEADERS.nonce] as string);
};

async function main() {
  section("0. Protocol test vector (the same vector is checked in the School project)");
  const V = { priv: "MC4CAQAwBQYDK2VwBCIEIPdze/Kt/DDEwPdS+N2obGDpjsXj5HPL+64Ia4eKgAgJ", pub: "MCowBQYDK2VwAyEAeNkRnqQVRpV8XfYvdWffz5WZMXAQIB0Wn7SW8Io9HTc=", sig: "ztmvK6omD8jbctVoqumc2NW2A0WtGYEDgndIrMfqsUWWwbenk6BjGrlxo9hfdFa3ZQcFitSu4sqt3hDJmBsqBQ==" };
  const vh = signRequest({ privateKey: V.priv, installationId: "11111111-2222-3333-4444-555555555555", method: "POST", path: CONNECT_PATHS.heartbeat, body: '{"a":1}', now: 1767000000000, nonce: "0123456789abcdef0123456789abcdef" });
  ok("fixed key + fixed message -> the fixed signature (compatible with the other project)", vh[HEADERS.signature] === V.sig);
  ok("public key derived from the private key matches", publicKeyOf(V.priv) === V.pub);

  section("1. Public key");
  const pk = publicKeyReply(deps);
  ok("Central publishes its PUBLIC key and fingerprint (never the private one)", pk.status === 200 && data(pk).publicKey === publicKeyOf(central.privateKey) && data(pk).fingerprint === keyFingerprint(publicKeyOf(central.privateKey)) && !JSON.stringify(pk.body).includes(central.privateKey));
  ok("without a configured key every endpoint answers 503", (await handleActivate({ ...deps, signingPrivateKey: null }, request(CONNECT_PATHS.activate, activationBody()))).status === 503 && (await handleHeartbeat({ ...deps, signingPrivateKey: null }, request(CONNECT_PATHS.heartbeat, hbBody()))).status === 503 && publicKeyReply({ ...deps, signingPrivateKey: null }).status === 503);

  section("2. Activation: invalid credentials are refused");
  let r = await handleActivate(deps, request(CONNECT_PATHS.activate, activationBody({ activationCode: "MADAR-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ" })));
  ok("an unknown code -> 400 CODE_INVALID", r.status === 400 && code(r) === "CODE_INVALID");
  const other = generateKeyPair();
  r = await handleActivate(deps, request(CONNECT_PATHS.activate, activationBody(), { privateKey: other.privateKey }));
  ok("signed with a key that is NOT the announced public key -> 401 BAD_SIGNATURE (no proof of possession)", r.status === 401 && code(r) === "BAD_SIGNATURE");
  const tamperedReq = request(CONNECT_PATHS.activate, activationBody());
  r = await handleActivate(deps, { ...tamperedReq, rawBody: Buffer.from(JSON.stringify(activationBody({ coreVersion: "9.9.9" }))), body: activationBody({ coreVersion: "9.9.9" }) });
  ok("a body changed after signing -> 401 BAD_SIGNATURE", r.status === 401 && code(r) === "BAD_SIGNATURE");
  r = await handleActivate(deps, request(CONNECT_PATHS.activate, activationBody(), { now: clock.getTime() - 10 * 60_000 }));
  ok("a request 10 minutes old -> 401 STALE_REQUEST", r.status === 401 && code(r) === "STALE_REQUEST");
  r = await handleActivate(deps, { headers: {}, rawBody: Buffer.alloc(0), body: {} });
  ok("no signature headers at all -> 400 MALFORMED", r.status === 400 && code(r) === "MALFORMED");
  r = await handleActivate(deps, request(CONNECT_PATHS.activate, activationBody({ installationId: "bbbbbbbb-1111-4222-8333-bbbbbbbbbbbb" })));
  ok("installation id in body differs from the header -> 400", r.status === 400 && code(r) === "INSTALLATION_MISMATCH");
  r = await handleActivate(deps, request(CONNECT_PATHS.activate, activationBody({ publicKey: "not-a-key" })));
  ok("a malformed public key -> 400", r.status === 400);
  r = await handleActivate(deps, request(CONNECT_PATHS.activate, { ...activationBody(), extra: "x" }));
  ok("unknown extra fields are refused (strict body)", r.status === 400 && code(r) === "INVALID_BODY");
  ok("nothing was activated by all those attempts", store.installations.size === 0 && store.events.length === 0);

  section("3. Activation succeeds exactly once");
  const okReq = request(CONNECT_PATHS.activate, activationBody());
  r = await handleActivate(deps, okReq);
  ok("valid code + valid signature -> 200, CONNECTED", r.status === 200 && data(r).activated === true && data(r).status === "CONNECTED" && data(r).heartbeatIntervalSec === 300);
  ok("the answer is signed for THIS request (nonce bound)", answerVerifies(r, okReq));
  ok("the answer shows Central's key fingerprint, not a key", data(r).centralKeyFingerprint === keyFingerprint(publicKeyOf(central.privateKey)) && !JSON.stringify(r.body).includes(central.privateKey));
  ok("the installation is stored with its PUBLIC key only; the school became ACTIVE; the event was recorded", store.installations.get(INSTALLATION_ID)?.publicKey === inst.publicKey && store.schoolStatus === "ACTIVE" && store.events.some((e) => e.action === "INSTALLATION_ACTIVATED"));
  r = await handleActivate(deps, request(CONNECT_PATHS.activate, activationBody({ installationId: "cccccccc-1111-4222-8333-bbbbbbbbbbbb" }), { installationId: "cccccccc-1111-4222-8333-bbbbbbbbbbbb" }));
  ok("the SAME code used again (another installation) -> 409 CODE_USED", r.status === 409 && code(r) === "CODE_USED");
  r = await handleActivate(deps, okReq);
  ok("an exact COPY of the successful request -> 401 REPLAY (nonce already used)", r.status === 401 && code(r) === "REPLAY");
  store.codes.set(hashCode("MADAR-2222-2222-2222-2222-2222-2222"), { id: 2, schoolId: 7, usedAt: null, revokedAt: null, expiresAt: new Date("2027-02-01T00:00:00Z"), schoolStatus: "ACTIVE" });
  const inst2 = generateKeyPair();
  r = await handleActivate(deps, request(CONNECT_PATHS.activate, activationBody({ activationCode: "MADAR-2222-2222-2222-2222-2222-2222", installationId: "dddddddd-1111-4222-8333-bbbbbbbbbbbb", publicKey: inst2.publicKey }), { privateKey: inst2.privateKey, installationId: "dddddddd-1111-4222-8333-bbbbbbbbbbbb" }));
  ok("a second installation for a school that already has one -> 409 ALREADY_ACTIVATED", r.status === 409 && code(r) === "ALREADY_ACTIVATED");
  store.codes.set(hashCode("MADAR-3333-3333-3333-3333-3333-3333"), { id: 3, schoolId: 8, usedAt: null, revokedAt: new Date("2026-12-01T00:00:00Z"), expiresAt: new Date("2027-02-01T00:00:00Z"), schoolStatus: "ACTIVE" });
  r = await handleActivate(deps, request(CONNECT_PATHS.activate, activationBody({ activationCode: "MADAR-3333-3333-3333-3333-3333-3333", installationId: "eeeeeeee-1111-4222-8333-bbbbbbbbbbbb" }), { installationId: "eeeeeeee-1111-4222-8333-bbbbbbbbbbbb" }));
  ok("a revoked code -> 409 CODE_REVOKED", r.status === 409 && code(r) === "CODE_REVOKED");
  store.codes.set(hashCode("MADAR-4444-4444-4444-4444-4444-4444"), { id: 4, schoolId: 9, usedAt: null, revokedAt: null, expiresAt: new Date("2026-12-01T00:00:00Z"), schoolStatus: "ACTIVE" });
  r = await handleActivate(deps, request(CONNECT_PATHS.activate, activationBody({ activationCode: "MADAR-4444-4444-4444-4444-4444-4444", installationId: "ffffffff-1111-4222-8333-bbbbbbbbbbbb" }), { installationId: "ffffffff-1111-4222-8333-bbbbbbbbbbbb" }));
  ok("an expired code -> 409 CODE_EXPIRED", r.status === 409 && code(r) === "CODE_EXPIRED");
  store.codes.set(hashCode("MADAR-5555-5555-5555-5555-5555-5555"), { id: 5, schoolId: 10, usedAt: null, revokedAt: null, expiresAt: new Date("2027-02-01T00:00:00Z"), schoolStatus: "INACTIVE" });
  r = await handleActivate(deps, request(CONNECT_PATHS.activate, activationBody({ activationCode: "MADAR-5555-5555-5555-5555-5555-5555", installationId: "99999999-1111-4222-8333-bbbbbbbbbbbb" }), { installationId: "99999999-1111-4222-8333-bbbbbbbbbbbb" }));
  ok("a code of an INACTIVE school -> 409 SCHOOL_INACTIVE", r.status === 409 && code(r) === "SCHOOL_INACTIVE");

  section("4. Heartbeat: authentication, forgery and replay");
  clock = new Date(clock.getTime() + 60_000);
  const first = request(CONNECT_PATHS.heartbeat, hbBody(null));
  r = await handleHeartbeat(deps, first);
  ok("a valid signed heartbeat -> 200 and the answer is signed for it", r.status === 200 && answerVerifies(r, first));
  r = await handleHeartbeat(deps, first);
  ok("the same request sent again (replay) -> 401 REPLAY", r.status === 401 && code(r) === "REPLAY");
  r = await handleHeartbeat(deps, request(CONNECT_PATHS.heartbeat, hbBody(null), { privateKey: other.privateKey }));
  ok("signed with another key (forged) -> 401 UNAUTHORIZED", r.status === 401 && code(r) === "UNAUTHORIZED");
  r = await handleHeartbeat(deps, request(CONNECT_PATHS.heartbeat, hbBody(null), { installationId: "12345678-1111-4222-8333-bbbbbbbbbbbb" }));
  ok("an installation that does not exist -> the SAME 401 UNAUTHORIZED (existence is not revealed)", r.status === 401 && code(r) === "UNAUTHORIZED");
  const hb = request(CONNECT_PATHS.heartbeat, hbBody(null));
  r = await handleHeartbeat(deps, { ...hb, rawBody: bytes(hbBody("0123456789abcdef")), body: hbBody("0123456789abcdef") });
  ok("a body changed in transit -> 401 UNAUTHORIZED", r.status === 401);
  const wrongPath = signRequest({ privateKey: inst.privateKey, installationId: INSTALLATION_ID, method: "POST", path: CONNECT_PATHS.activate, body: bytes(hbBody(null)), now: clock.getTime() });
  r = await handleHeartbeat(deps, { headers: wrongPath, rawBody: bytes(hbBody(null)), body: hbBody(null) });
  ok("a request signed for ANOTHER endpoint cannot be used here -> 401", r.status === 401);
  r = await handleHeartbeat(deps, request(CONNECT_PATHS.heartbeat, hbBody(null), { now: clock.getTime() - 6 * 60_000 }));
  ok("a request older than 5 minutes -> 401 STALE_REQUEST", r.status === 401 && code(r) === "STALE_REQUEST");
  r = await handleHeartbeat(deps, request(CONNECT_PATHS.heartbeat, { ...hbBody(null), report: { ...hbBody(null).report, studentCount: 120 } }));
  ok("a report with a field outside the allow-list is refused (no personal data can ride along)", r.status === 400 && code(r) === "INVALID_BODY");
  r = await handleHeartbeat(deps, request(CONNECT_PATHS.heartbeat, { ...hbBody(null), report: { ...hbBody(null).report, installationId: "bbbbbbbb-1111-4222-8333-bbbbbbbbbbbb" } }));
  ok("a report about another installation id is refused", r.status === 400 && code(r) === "INSTALLATION_MISMATCH");

  section("5. Settings sync");
  clock = new Date(clock.getTime() + 60_000);
  r = await handleHeartbeat(deps, request(CONNECT_PATHS.heartbeat, hbBody(null)));
  const cfg = data(r).config as CoreConfig, v = data(r).configVersion as string;
  ok("first sync: the config is sent (name, colours, contract limits, subscription)", r.status === 200 && cfg.school.name === "مدرسهٔ آزمایشی" && cfg.theme.primaryColor === "#0B6E4F" && cfg.features.disabled[0].moduleKey === "onlineExams" && cfg.subscription?.status === "ACTIVE" && cfg.grading.mode === "AUTO" && cfg.grading.descriptiveMaxGrade === 6 && v === configVersionOf(cfg));
  ok("the config has NO people data and no secret (only the allow-listed groups)", JSON.stringify(Object.keys(cfg).sort()) === JSON.stringify(["features", "grading", "license", "school", "subscription", "theme"]) && !/password|secret|private|student|parent|teacher/i.test(JSON.stringify(cfg).replace(/onlineExams|STUDENT/g, "")));
  clock = new Date(clock.getTime() + 60_000);
  r = await handleHeartbeat(deps, request(CONNECT_PATHS.heartbeat, hbBody(v)));
  ok("same version reported -> no config is sent again (config = null)", r.status === 200 && data(r).config === null && data(r).configVersion === v);
  store.config.school.name = "نام تازه";
  clock = new Date(clock.getTime() + 60_000);
  r = await handleHeartbeat(deps, request(CONNECT_PATHS.heartbeat, hbBody(v)));
  ok("after Central changed something -> a NEW version and the new config", data(r).configVersion !== v && data(r).config.school.name === "نام تازه");
  clock = new Date(clock.getTime() + 60_000);
  r = await handleHeartbeat(deps, request(CONNECT_PATHS.heartbeat, hbBody(data(r).configVersion, { forceConfig: true })));
  ok("forceConfig sends the config even when the version is equal", data(r).config !== null);
  ok("Central stored which version the installation says it applied", store.installations.get(INSTALLATION_ID)?.applied === data(r).configVersion);

  section("6. Heartbeat loss and recovery");
  clock = new Date(clock.getTime() + 20 * 60_000);
  ok("20 minutes of silence (limit 15) -> the sweeper marks it DISCONNECTED once", (await sweepConnections(store, clock, 900)) === 1 && store.installations.get(INSTALLATION_ID)!.status === "DISCONNECTED" && store.events.filter((e) => e.action === "INSTALLATION_DISCONNECTED").length === 1);
  ok("a second sweep does not log it again", (await sweepConnections(store, clock, 900)) === 0 && store.events.filter((e) => e.action === "INSTALLATION_DISCONNECTED").length === 1);
  r = await handleHeartbeat(deps, request(CONNECT_PATHS.heartbeat, hbBody(null)));
  ok("the next heartbeat brings it back to CONNECTED and logs the recovery", r.status === 200 && store.installations.get(INSTALLATION_ID)!.status === "CONNECTED" && store.events.some((e) => e.action === "INSTALLATION_CONNECTED"));
  const before = store.events.length;
  clock = new Date(clock.getTime() + 60_000);
  await handleHeartbeat(deps, request(CONNECT_PATHS.heartbeat, hbBody(null)));
  ok("normal heartbeats log nothing (no flood)", store.events.length === before);

  section("7. Disabled installation");
  store.installations.get(INSTALLATION_ID)!.disabledAt = new Date(clock);
  clock = new Date(clock.getTime() + 60_000);
  const dReq = request(CONNECT_PATHS.heartbeat, hbBody(null));
  r = await handleHeartbeat(deps, dReq);
  ok("a disabled installation gets 403 INSTALLATION_DISABLED, no config, and the answer is signed (so it can trust it)", r.status === 403 && code(r) === "INSTALLATION_DISABLED" && !JSON.stringify(r.body).includes("نام تازه") && answerVerifies(r, dReq));
  clock = new Date(clock.getTime() + 60 * 60_000);
  ok("a disabled installation is not 'lost' by the sweeper", (await sweepConnections(store, clock, 900)) === 0);
  r = await handleHeartbeat(deps, request(CONNECT_PATHS.heartbeat, hbBody(null), { privateKey: other.privateKey }));
  ok("a forged request for a disabled installation is still just 401", r.status === 401);
  store.installations.get(INSTALLATION_ID)!.disabledAt = null;
  r = await handleHeartbeat(deps, request(CONNECT_PATHS.heartbeat, hbBody(null)));
  ok("enabled again -> heartbeats work again", r.status === 200);

  section("8. No secret anywhere");
  const everything = JSON.stringify(store.events) + JSON.stringify([...store.installations.values()]);
  ok("events and the stored installation never contain a private key, the activation code or a signature", !everything.includes(inst.privateKey) && !everything.includes(central.privateKey) && !everything.includes(CODE) && !everything.includes(vh[HEADERS.signature]));
  ok("verifyRequest never needs a private key (Central holds public keys of installations only)", verifyRequest({ method: "POST", path: CONNECT_PATHS.heartbeat, headers: vh, body: '{"a":1}', publicKey: V.pub, now: 1767000001000 }).ok === true);
  ok("protocol version is 1", PROTOCOL_VERSION === 1);

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
