/**
 * The installation's side of the link to Central, WITHOUT a database or a network:  npm run central:test
 * A small "Central" is simulated in this file with the same protocol code; the real client logic, the real settings-applying logic and the real logo
 * downloader run against it.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { applyCentralConfig, ApplyIO } from "../modules/central/central.apply";
import { CoreConfig, HeartbeatDeps, LinkRecord, SyncSummary, heartbeatOnce, nextDelayMs } from "../modules/central/central.core";
import { appendEnvFile } from "../modules/central/envFile";
import { LogoError, downloadLogo, imageKind, isBlockedHost } from "../modules/central/logoSync";
import { CONNECT_PATHS, HEADERS, generateKeyPair, publicKeyOf, readRequestHeaders, sha256Hex, signRequest, signResponse, verifyRequest } from "../modules/central/protocol";
import { INSTALLATION_REPORT_KEYS, buildInstallationReport } from "../modules/owner/centralReport";

let passed = 0, failed = 0;
const ok = (name: string, cond: boolean, detail = "") => { if (cond) { passed++; console.log(`  ✔ ${name}`); } else { failed++; console.log(`  ✘ ${name}${detail ? "  →  " + detail : ""}`); } };
const section = (t: string) => console.log(`\n${t}`);

const central = generateKeyPair(), inst = generateKeyPair(), impostor = generateKeyPair();
const ID = "aaaaaaaa-1111-4222-8333-bbbbbbbbbbbb";
const CONFIG: CoreConfig = { school: { name: "مدرسهٔ آزمایشی", shortName: null, schoolType: "دبیرستان", logoUrl: null, slogan: "شعار آزمایشی", shortIntro: "معرفی کوتاه", about: "دربارهٔ مدرسهٔ آزمایشی", philosophy: "فلسفهٔ آزمایشی", storyText: "آغاز | متن آغاز", address: "نشانی آزمایشی", phone: "02112345678", email: "info@test.example", workingHours: "شنبه تا چهارشنبه", principalName: "مدیر آزمایشی", experienceYears: 12 }, theme: { primaryColor: "#0B6E4F", accentColor: null }, features: { disabled: [{ moduleKey: "onlineExams", role: "STUDENT" }] }, subscription: { status: "ACTIVE", planName: "پایه", startsAt: "2026-01-01", endsAt: "2027-01-01" }, license: { schoolStatus: "ACTIVE" } };
const VERSION = "0123456789abcdef";

// ---------- a simulated Central (transport) ----------
interface Seen { path: string; body: string; headers: Record<string, string>; ok: boolean }
function fakeCentral(over: { sign?: string; status?: number; body?: (n: number) => object; tamper?: boolean; wrongNonce?: boolean; throwTimes?: number; statusFirst?: number[]; unsigned?: boolean } = {}) {
  const seen: Seen[] = []; const nonces = new Set<string>(); let calls = 0;
  const post: HeartbeatDeps["post"] = async (p, body, headers) => {
    calls++;
    if (over.throwTimes && calls <= over.throwTimes) { const e = new Error("net"); (e as Error).name = over.sign === "abort" ? "AbortError" : "Error"; throw e; }
    const check = verifyRequest({ method: "POST", path: p, headers, body, publicKey: inst.publicKey });
    const h = readRequestHeaders(headers);
    const good = check.ok && h.ok && !nonces.has(h.nonce);
    if (h.ok) nonces.add(h.nonce);
    seen.push({ path: p, body, headers, ok: good });
    const status = over.statusFirst && calls <= over.statusFirst.length ? over.statusFirst[calls - 1] : over.status ?? (good ? 200 : 401);
    const payload = status === 200 ? (over.body ? over.body(calls) : { success: true, data: { serverTime: new Date().toISOString(), status: "CONNECTED", heartbeatIntervalSec: 300, configVersion: VERSION, config: CONFIG } }) : { success: false, code: status === 403 ? "INSTALLATION_DISABLED" : status === 401 ? "UNAUTHORIZED" : "BUSY", message: "x" };
    let text = JSON.stringify(payload);
    const nonce = over.wrongNonce ? "f".repeat(32) : headers[HEADERS.nonce];
    const sigHeaders = over.unsigned ? {} : signResponse({ privateKey: over.sign === "impostor" ? impostor.privateKey : central.privateKey, status, requestNonce: nonce, body: text });
    if (over.tamper) text = text.replace("مدرسهٔ آزمایشی", "نام جعلی");
    return { status, headers: sigHeaders, text };
  };
  return { post, seen, calls: () => calls };
}

// ---------- a memory link store + fake world ----------
function world(transport: ReturnType<typeof fakeCentral>, applyImpl?: (c: CoreConfig) => Promise<SyncSummary>, link0: Partial<LinkRecord> = {}) {
  const state: LinkRecord = { state: "DISCONNECTED", appliedConfigVersion: null, consecutiveFailures: 0, heartbeatIntervalSec: 300, ...link0 };
  const saves: any[] = []; const applied: CoreConfig[] = []; const sleeps: number[] = [];
  const deps: HeartbeatDeps = {
    post: transport.post, installationId: ID, privateKey: inst.privateKey, centralPublicKey: publicKeyOf(central.privateKey),
    report: async () => buildInstallationReport({ installationId: ID, productName: "MADAR School", productVersion: "1.2.0", schemaVersion: "m1", featureOverrides: 1 }),
    link: { read: async () => ({ ...state }), save: async (p) => { saves.push(p); Object.assign(state, p); } },
    applyConfig: applyImpl ?? (async (c) => { applied.push(c); return { applied: ["brand", "logo", "features", "license"], skipped: [], retry: false }; }),
    now: () => new Date(), sleep: async (ms) => { sleeps.push(ms); }, retry: { attempts: 3, baseDelayMs: 500 },
  };
  return { deps, state, saves, applied, sleeps };
}

async function main() {
  section("0. Protocol test vector (same as in Central)");
  const V = { priv: "MC4CAQAwBQYDK2VwBCIEIPdze/Kt/DDEwPdS+N2obGDpjsXj5HPL+64Ia4eKgAgJ", pub: "MCowBQYDK2VwAyEAeNkRnqQVRpV8XfYvdWffz5WZMXAQIB0Wn7SW8Io9HTc=", sig: "ztmvK6omD8jbctVoqumc2NW2A0WtGYEDgndIrMfqsUWWwbenk6BjGrlxo9hfdFa3ZQcFitSu4sqt3hDJmBsqBQ==" };
  const vh = signRequest({ privateKey: V.priv, installationId: "11111111-2222-3333-4444-555555555555", method: "POST", path: CONNECT_PATHS.heartbeat, body: '{"a":1}', now: 1767000000000, nonce: "0123456789abcdef0123456789abcdef" });
  ok("fixed key + fixed message -> the fixed signature", vh[HEADERS.signature] === V.sig && publicKeyOf(V.priv) === V.pub);

  section("1. A normal report and sync");
  let c = fakeCentral(), w = world(c);
  let o = await heartbeatOnce(w.deps);
  ok("200 + valid signature -> CONNECTED, the settings are applied once", o.ok && o.state === "CONNECTED" && w.applied.length === 1 && w.applied[0].school.name === "مدرسهٔ آزمایشی");
  ok("the applied version is saved (so the next report can say 'I have it')", w.state.appliedConfigVersion === VERSION && w.state.consecutiveFailures === 0 && w.saves.some((s) => s.lastSyncAt && s.schoolStatus === "ACTIVE" && s.subscription?.status === "ACTIVE"));
  const sent = c.seen[0], parsedBody = JSON.parse(sent.body);
  ok("the request is signed and verifies at 'Central' (installation key, right path, body hash)", sent.ok && sent.path === CONNECT_PATHS.heartbeat && sent.headers[HEADERS.installation] === ID);
  ok("the report holds exactly the allow-listed keys (no student / parent / teacher / grade data)", JSON.stringify(Object.keys(parsedBody.report)) === JSON.stringify([...INSTALLATION_REPORT_KEYS]) && !/student|parent|teacher|grade|password|private/i.test(sent.body));
  ok("the private key is not in the request body or headers", !sent.body.includes(inst.privateKey) && !JSON.stringify(sent.headers).includes(inst.privateKey));
  c = fakeCentral({ body: () => ({ success: true, data: { serverTime: "x", status: "CONNECTED", heartbeatIntervalSec: 300, configVersion: VERSION, config: null } }) }); w = world(c, undefined, { appliedConfigVersion: VERSION });
  o = await heartbeatOnce(w.deps);
  ok("config = null (nothing changed) -> nothing applied, version kept", o.ok && !o.configApplied && w.applied.length === 0 && w.state.appliedConfigVersion === VERSION);
  ok("the version the school already has is reported to Central", JSON.parse(c.seen[0].body).configVersion === VERSION);
  c = fakeCentral(); w = world(c); await heartbeatOnce(w.deps, { forceConfig: true });
  ok("sync now (force) asks for the full settings", JSON.parse(c.seen[0].body).forceConfig === true);

  section("2. Answers that are not from Central are NEVER trusted");
  for (const [name, over] of [["signed by another key", { sign: "impostor" }], ["no signature at all", { unsigned: true }], ["the body changed after signing", { tamper: true }], ["a signature made for a DIFFERENT request (replayed answer)", { wrongNonce: true }]] as const) {
    c = fakeCentral(over as never); w = world(c);
    o = await heartbeatOnce(w.deps);
    ok(`${name} -> BAD_RESPONSE_SIGNATURE, nothing applied, not marked connected`, !o.ok && (o as any).code === "BAD_RESPONSE_SIGNATURE" && w.applied.length === 0 && w.state.state === "DISCONNECTED" && w.state.consecutiveFailures === 1 && w.state.appliedConfigVersion === null);
  }
  c = fakeCentral({ status: 403, sign: "impostor" }); w = world(c);
  o = await heartbeatOnce(w.deps);
  ok("a FORGED 'you are disabled' answer cannot switch the installation to DISABLED", !o.ok && w.state.state !== "DISABLED");
  c = fakeCentral({ body: () => ({ success: true, data: { serverTime: "x", status: "CONNECTED", heartbeatIntervalSec: 5, configVersion: "zz", config: null } }) }); w = world(c);
  o = await heartbeatOnce(w.deps);
  ok("a signed but malformed answer is refused (BAD_RESPONSE)", !o.ok && (o as any).code === "BAD_RESPONSE");

  section("3. Disabled installation");
  c = fakeCentral({ status: 403 }); w = world(c);
  o = await heartbeatOnce(w.deps);
  ok("a signed 403 INSTALLATION_DISABLED -> state DISABLED, nothing applied", !o.ok && o.state === "DISABLED" && w.state.state === "DISABLED" && w.applied.length === 0);

  section("4. Retry and timeout");
  c = fakeCentral({ throwTimes: 99 }); w = world(c);
  o = await heartbeatOnce(w.deps);
  ok("network down: 3 attempts, waits 0.5 s then 1 s, then DISCONNECTED (NETWORK)", !o.ok && (o as any).code === "NETWORK" && c.calls() === 3 && JSON.stringify(w.sleeps) === "[500,1000]" && w.state.state === "DISCONNECTED" && w.state.consecutiveFailures === 1);
  c = fakeCentral({ throwTimes: 99, sign: "abort" }); w = world(c);
  o = await heartbeatOnce(w.deps);
  ok("a timeout is reported as TIMEOUT", !o.ok && (o as any).code === "TIMEOUT");
  c = fakeCentral({ statusFirst: [503, 502] }); w = world(c);
  o = await heartbeatOnce(w.deps);
  ok("two 5xx answers then success -> the third attempt succeeds", o.ok && c.calls() === 3);
  const nonces = c.seen.map((s) => s.headers[HEADERS.nonce]);
  ok("every attempt uses a NEW nonce (a retry is never a replay)", new Set(nonces).size === nonces.length);
  c = fakeCentral({ status: 401 }); w = world(c);
  o = await heartbeatOnce(w.deps);
  ok("a 401 is a decision: no retry, the code is kept", !o.ok && c.calls() === 1 && (o as any).code === "UNAUTHORIZED");
  ok("failures are counted and the error code is saved (a code, never a message with a secret)", w.state.consecutiveFailures === 1 && w.saves.some((s) => s.lastErrorCode === "UNAUTHORIZED"));

  section("5. Invalid or partly failing settings");
  c = fakeCentral({ body: () => ({ success: true, data: { serverTime: "x", status: "CONNECTED", heartbeatIntervalSec: 300, configVersion: VERSION, config: { ...CONFIG, extraPart: 1 } } }) }); w = world(c);
  o = await heartbeatOnce(w.deps);
  ok("settings with an unknown part are refused and reported, nothing applied", o.ok && w.applied.length === 0 && (o as any).summary.skipped[0].reason === "INVALID_CONFIG" && w.state.appliedConfigVersion === VERSION);
  c = fakeCentral({ body: () => ({ success: true, data: { serverTime: "x", status: "CONNECTED", heartbeatIntervalSec: 300, configVersion: VERSION, config: { ...CONFIG, theme: { primaryColor: "red", accentColor: null } } } }) }); w = world(c);
  o = await heartbeatOnce(w.deps);
  ok("a bad colour in the settings makes the whole settings object invalid (not half applied)", w.applied.length === 0);
  c = fakeCentral(); w = world(c, async () => ({ applied: ["brand"], skipped: [{ part: "logo", reason: "DOWNLOAD_FAILED" }], retry: true }));
  o = await heartbeatOnce(w.deps);
  ok("a TEMPORARY failure keeps the old version, so the next report asks again", o.ok && w.state.appliedConfigVersion === null);
  c = fakeCentral(); w = world(c, async () => ({ applied: ["brand"], skipped: [{ part: "logo", reason: "NOT_AN_IMAGE" }], retry: false }));
  o = await heartbeatOnce(w.deps);
  ok("a PERMANENT skip is reported but the version is saved (no endless retry)", o.ok && w.state.appliedConfigVersion === VERSION && (o as any).summary.skipped[0].reason === "NOT_AN_IMAGE");

  section("6. Applying the settings (brand, logo, features)");
  const log: string[] = []; let logoSource: string | null = null; let managed: string[] = [];
  const io = (over: Partial<ApplyIO> = {}): ApplyIO => ({
    setBrand: async (i) => { log.push("brand:" + JSON.stringify(i)); }, setFeature: async (i) => { log.push(`feature:${i.moduleKey}:${i.role}:${i.disabled}`); }, downloadLogo: async (u) => { log.push("download:" + u); return "/uploads/central-logo-abc.png"; },
    state: { logoSource: async () => logoSource, saveLogoSource: async (v) => { logoSource = v; }, managedFeatures: async () => managed, saveManagedFeatures: async (v) => { managed = v; } }, ...over,
  });
  let s = await applyCentralConfig(CONFIG, io());
  ok("brand, features and license are applied; no logo configured = nothing downloaded", JSON.stringify(s.applied) === '["brand","features","license"]' && !log.some((l) => l.startsWith("download")) && log[0].includes('"name":"مدرسهٔ آزمایشی"') && log[0].includes('"primaryColor":"#0B6E4F"') && log.includes("feature:onlineExams:STUDENT:true"));
  ok("Central's limit is remembered as managed by Central", JSON.stringify(managed) === '["onlineExams:STUDENT"]');
  log.length = 0;
  s = await applyCentralConfig({ ...CONFIG, features: { disabled: [] } }, io());
  ok("when Central lifts the limit, exactly that pair is switched on again", log.includes("feature:onlineExams:STUDENT:false") && managed.length === 0);
  log.length = 0; managed = [];
  s = await applyCentralConfig({ ...CONFIG, features: { disabled: [] } }, io());
  ok("a limit set locally by the school's owner (not by Central) is NEVER switched on by a sync", !log.some((l) => l.startsWith("feature:")));
  log.length = 0;
  s = await applyCentralConfig({ ...CONFIG, school: { ...CONFIG.school, logoUrl: "https://cdn.example.org/l.png" } }, io());
  ok("a new logo address -> downloaded, set as the internal file, source remembered", log.includes("download:https://cdn.example.org/l.png") && log.some((l) => l.includes('"logoUrl":"/uploads/central-logo-abc.png"')) && logoSource === "https://cdn.example.org/l.png" && s.applied.includes("logo"));
  log.length = 0;
  s = await applyCentralConfig({ ...CONFIG, school: { ...CONFIG.school, logoUrl: "https://cdn.example.org/l.png" } }, io());
  ok("the same logo address again -> not downloaded again", !log.some((l) => l.startsWith("download")) && !s.applied.includes("logo"));
  log.length = 0;
  s = await applyCentralConfig(CONFIG, io());
  ok("Central removed the logo -> the logo is cleared here too", log.some((l) => l.includes('"logoUrl":null')) && logoSource === null);
  s = await applyCentralConfig({ ...CONFIG, school: { ...CONFIG.school, logoUrl: "https://cdn.example.org/x.png" } }, io({ downloadLogo: async () => { throw new LogoError("DOWNLOAD_FAILED", true); } }));
  ok("a failed temporary download is skipped, reported, asks for a retry - and the brand still applied", s.applied.includes("brand") && s.skipped[0].part === "logo" && s.retry === true);
  s = await applyCentralConfig(CONFIG, io({ setBrand: async () => { throw Object.assign(new Error("x"), { name: "ZodError" }); } }));
  ok("if the brand cannot be applied, features and license still are", s.skipped.some((k) => k.part === "brand") && s.applied.includes("features"));

  section("7. Safe logo download");
  ok("local / private addresses are blocked", ["localhost", "127.0.0.1", "10.1.2.3", "192.168.0.5", "172.16.0.1", "169.254.169.254", "[::1]", "x.local"].every(isBlockedHost) && !isBlockedHost("cdn.example.org") && !isBlockedHost("8.8.8.8"));
  ok("pictures are recognised by their first bytes", imageKind(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 6, 7, 8, 9])) === "png" && imageKind(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0])) === "jpg" && imageKind(Buffer.from("<svg xmlns='x'></svg>")) === null);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "logo-"));
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 1)]);
  const respond = (body: Buffer, status = 200, type = "image/png") => (async () => new Response(body as unknown as BodyInit, { status, headers: { "content-type": type } })) as unknown as typeof fetch;
  const p1 = await downloadLogo("https://cdn.example.org/a.png", tmp, respond(png));
  ok("a real PNG is stored under a hash-based internal name", /^\/uploads\/central-logo-[0-9a-f]{16}\.png$/.test(p1) && fs.existsSync(path.join(tmp, path.basename(p1))));
  const bad = async (url: string, f: typeof fetch) => { try { await downloadLogo(url, tmp, f); return "ok"; } catch (e) { return e instanceof LogoError ? e.code : "other"; } };
  ok("http:// is refused", (await bad("http://cdn.example.org/a.png", respond(png))) === "NOT_HTTPS");
  ok("a private address is refused before any request", (await bad("https://127.0.0.1/a.png", (async () => { throw new Error("must not be called"); }) as never)) === "BLOCKED_HOST");
  ok("an SVG (even served as image/png) is refused: not a real picture", (await bad("https://cdn.example.org/a.png", respond(Buffer.from("<svg onload=alert(1)></svg>")))) === "NOT_AN_IMAGE");
  ok("a file over 512 KB is refused", (await bad("https://cdn.example.org/a.png", respond(Buffer.concat([png, Buffer.alloc(600 * 1024)])))) === "TOO_LARGE");
  ok("a 404 is a permanent refusal, a 500 a temporary one", (await bad("https://cdn.example.org/a.png", respond(png, 404))) === "HTTP_404" && (await bad("https://cdn.example.org/a.png", respond(png, 500))) === "SERVER_ERROR");
  ok("a network error is temporary", (await bad("https://cdn.example.org/a.png", (async () => { throw new Error("boom"); }) as never)) === "DOWNLOAD_FAILED");
  fs.rmSync(tmp, { recursive: true, force: true });

  section("8. Timing and env file");
  ok("normal: the interval Central asked for (within +-20 %)", [0, 0.5, 1].every((r) => { const d = nextDelayMs({ state: "CONNECTED", failures: 0, intervalSec: 300, rand: r }); return d >= 240_000 && d <= 360_000; }));
  ok("after failures: 15 s, 30 s, 60 s ... never above the normal interval", [1, 2, 3, 10].map((f) => Math.round(nextDelayMs({ state: "DISCONNECTED", failures: f, intervalSec: 300, rand: 0.5 }) / 1000)).join() === "15,30,60,300");
  ok("disabled: slower (3 x), at most one hour", nextDelayMs({ state: "DISABLED", failures: 0, intervalSec: 300, rand: 0.5 }) === 900_000 && nextDelayMs({ state: "DISABLED", failures: 0, intervalSec: 3600, rand: 0.5 }) === 3_600_000);
  const ef = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "env-")), ".env");
  fs.writeFileSync(ef, "JWT_SECRET=abc");
  ok("the env file gets the 3 lines appended (existing content untouched)", appendEnvFile(ef, ["MADAR_CENTRAL_URL=https://c", "MADAR_CENTRAL_PUBLIC_KEY=K", "MADAR_INSTALLATION_PRIVATE_KEY=P"]) === "written" && fs.readFileSync(ef, "utf8").startsWith("JWT_SECRET=abc\n") && fs.readFileSync(ef, "utf8").includes("MADAR_INSTALLATION_PRIVATE_KEY=P"));
  ok("... and is NEVER touched if a connection line is already there", appendEnvFile(ef, ["MADAR_CENTRAL_URL=https://other", "MADAR_CENTRAL_PUBLIC_KEY=K2", "MADAR_INSTALLATION_PRIVATE_KEY=P2"]) === "already-present" && !fs.readFileSync(ef, "utf8").includes("P2"));
  ok("hash helper sanity (body hash is what is signed)", sha256Hex("") === "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
