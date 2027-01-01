/**
 * Connection of a school installation (Task 5), through the REAL HTTP API and a REAL test database.
 * The installation is simulated here with the same protocol code that MADAR School uses (Ed25519 signatures).
 * Run through `npm run test:it` (needs TEST_DATABASE_URL like the other integration tests).
 */
import { generateKeyPair } from "../modules/connect/protocol";
const CENTRAL_KEYS = generateKeyPair();
process.env.CENTRAL_SIGNING_PRIVATE_KEY = CENTRAL_KEYS.privateKey; // before the app is loaded by boot()
import path from "path";
import { createRequire } from "module";
import { B, boot, check, finish, loginOwner, schoolBody, section } from "./testkit";
import { CONNECT_PATHS, HEADERS, signRequest, verifyResponse } from "../modules/connect/protocol";

(async () => {
  const ctx = await boot();
  const { db, call, server } = ctx;
  const cookie = await loginOwner(ctx);
  const c = { cookie };
  const port = (server.address() as { port: number }).port;
  const origin = `http://127.0.0.1:${port}`;
  const req = createRequire(path.join(B, "package.json"));
  const connectMod = req(path.join(B, "src/modules/connect/connect.core"));
  const storeMod = req(path.join(B, "src/modules/connect/connect.store"));

  const inst = generateKeyPair();
  const ID = "aaaaaaaa-1111-4222-8333-bbbbbbbbbbbb";
  // a signed request over HTTP; returns status, json and whether Central's signature on the answer is valid for THIS request
  async function signed(p: string, body: unknown, over: { privateKey?: string; id?: string; now?: number; nonce?: string; raw?: string } = {}) {
    const raw = over.raw ?? JSON.stringify(body);
    const h = signRequest({ privateKey: over.privateKey ?? inst.privateKey, installationId: over.id ?? ID, method: "POST", path: p, body: raw, now: over.now, nonce: over.nonce });
    const res = await fetch(origin + p, { method: "POST", headers: { "Content-Type": "application/json", ...h }, body: raw });
    const text = await res.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* */ }
    const headers: Record<string, string> = {}; res.headers.forEach((v, k) => { headers[k] = v; });
    return { status: res.status, json, text, headers, nonce: h[HEADERS.nonce], valid: verifyResponse({ centralPublicKey: pub, status: res.status, requestNonce: h[HEADERS.nonce], headers, body: text }) };
  }
  const hb = (configVersion: string | null = null, extra: object = {}) => ({ protocol: 1, report: { installationId: ID, product: { name: "MADAR School", version: "1.2.0" }, schemaVersion: "m1", featureOverrides: 0 }, configVersion, ...extra });
  const act = (code: string, over: object = {}) => ({ protocol: 1, activationCode: code, installationId: ID, publicKey: inst.publicKey, coreVersion: "1.2.0", schemaVersion: "m1", ...over });

  section("A. Central publishes its public key");
  let r: any = await fetch(origin + CONNECT_PATHS.publicKey); const pk = await r.json();
  const pub: string = pk.data.publicKey;
  check("GET /connect/public-key -> the PUBLIC key + fingerprint, never the private key", r.status === 200 && pub === (await import("../modules/connect/protocol.js")).publicKeyOf(CENTRAL_KEYS.privateKey) && !JSON.stringify(pk).includes(CENTRAL_KEYS.privateKey));

  section("B. Activation over HTTP");
  const school = (await call("POST", "/schools", schoolBody({ name: "مدرسهٔ اتصال" }), c)).json.data;
  await call("PUT", `/schools/${school.id}`, { primaryColor: "#0b6e4f", accentColor: "#fb923c", logoUrl: "https://example.com/logo.png" }, c);
  r = await call("GET", `/schools/${school.id}/installation`, undefined, c);
  check("before activation the state is PENDING_ACTIVATION", r.json.data.state === "PENDING_ACTIVATION" && r.json.data.installation === null);
  const code: string = (await call("POST", `/schools/${school.id}/activation-codes`, {}, c)).json.data.code;
  let a = await signed(CONNECT_PATHS.activate, act("MADAR-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ"));
  check("a wrong code -> 400 CODE_INVALID", a.status === 400 && a.json.code === "CODE_INVALID");
  const forged = generateKeyPair();
  a = await signed(CONNECT_PATHS.activate, act(code), { privateKey: forged.privateKey });
  check("signed with a key that is not the announced one -> 401", a.status === 401);
  check("after those failures the code is still unused", (await db.activationCode.findFirst({ where: { schoolId: school.id } })).usedAt === null);
  a = await signed(CONNECT_PATHS.activate, act(code), { nonce: "0123456789abcdef0123456789abcdef" });
  check("the right code + signature -> 200 CONNECTED and Central's answer is signed for this request", a.status === 200 && a.json.data.status === "CONNECTED" && a.valid, a.text.slice(0, 200));
  a = await signed(CONNECT_PATHS.activate, act(code), { nonce: "0123456789abcdef0123456789abcdef" });
  check("the identical request again -> 401 REPLAY", a.status === 401 && a.json.code === "REPLAY");
  const inst2 = generateKeyPair();
  a = await signed(CONNECT_PATHS.activate, act(code, { installationId: "cccccccc-1111-4222-8333-bbbbbbbbbbbb", publicKey: inst2.publicKey }), { privateKey: inst2.privateKey, id: "cccccccc-1111-4222-8333-bbbbbbbbbbbb" });
  check("the used code with another installation -> 409 CODE_USED", a.status === 409 && a.json.code === "CODE_USED");
  const stored = await db.schoolInstallation.findFirst();
  check("Central stored the installation with the PUBLIC key; the school became ACTIVE and shows the installation id", stored.publicKey === inst.publicKey && stored.installationId === ID && (await db.school.findUnique({ where: { id: school.id } })).status === "ACTIVE");
  const ev = await db.activityLog.findFirst({ where: { action: "INSTALLATION_ACTIVATED" } });
  check("the activation was recorded in the activity log", !!ev && ev.schoolId === school.id && ev.ownerUserId === null);

  section("C. Two installations race for one code");
  const s2 = (await call("POST", "/schools", schoolBody({ name: "مدرسهٔ رقابت" }), c)).json.data;
  const code2: string = (await call("POST", `/schools/${s2.id}/activation-codes`, {}, c)).json.data.code;
  const ids = ["d1", "d2", "d3", "d4"].map((x) => `${x}000000-1111-4222-8333-bbbbbbbbbbbb`);
  const keys = ids.map(() => generateKeyPair());
  const results = await Promise.all(ids.map((id, i) => signed(CONNECT_PATHS.activate, act(code2, { installationId: id, publicKey: keys[i].publicKey }), { privateKey: keys[i].privateKey, id })));
  check("exactly ONE of four simultaneous activations wins", results.filter((x) => x.status === 200).length === 1 && (await db.schoolInstallation.count({ where: { schoolId: s2.id } })) === 1, results.map((x) => x.status).join());

  section("D. Heartbeat and settings sync");
  let h = await signed(CONNECT_PATHS.heartbeat, hb(null));
  const cfg = h.json.data.config;
  check("heartbeat -> 200, signed, with the school's settings", h.status === 200 && h.valid && cfg.school.name === "مدرسهٔ اتصال" && cfg.theme.primaryColor === "#0B6E4F" && cfg.theme.accentColor === "#FB923C" && cfg.school.logoUrl === "https://example.com/logo.png");
  const v = h.json.data.configVersion;
  h = await signed(CONNECT_PATHS.heartbeat, hb(v));
  check("same version -> no config repeated", h.status === 200 && h.json.data.config === null);
  await call("PUT", `/schools/${school.id}/features`, { changes: [{ moduleKey: "onlineExams", role: "STUDENT", enabled: false }] }, c);
  await call("PUT", `/schools/${school.id}`, { name: "مدرسهٔ اتصال (نام تازه)" }, c);
  h = await signed(CONNECT_PATHS.heartbeat, hb(v));
  check("a feature limit and a new name change the version and arrive in the config", h.json.data.configVersion !== v && h.json.data.config.school.name.includes("نام تازه") && h.json.data.config.features.disabled.some((f: any) => f.moduleKey === "onlineExams" && f.role === "STUDENT"));
  const rep = hb(v); (rep.report as any).studentCount = 5;
  h = await signed(CONNECT_PATHS.heartbeat, rep);
  check("a report with a field outside the allow-list is refused", h.status === 400);
  h = await signed(CONNECT_PATHS.heartbeat, hb(v), { privateKey: forged.privateKey });
  check("a forged heartbeat -> 401", h.status === 401);
  h = await signed(CONNECT_PATHS.heartbeat, hb(v), { now: Date.now() - 10 * 60_000 });
  check("a 10-minute-old heartbeat -> 401 STALE_REQUEST", h.status === 401 && h.json.code === "STALE_REQUEST");
  r = await call("GET", `/schools/${school.id}/installation`, undefined, c);
  const info = r.json.data;
  check("the owner sees: CONNECTED, technical facts, a key FINGERPRINT (no key), and 'not in sync' until the school applies the new settings", info.state === "CONNECTED" && info.installation.installationId === ID && info.installation.coreVersion === "1.2.0" && /^[0-9a-f ]{19}$/.test(info.installation.keyFingerprint) && !r.text.includes(inst.publicKey) && info.installation.inSync === false);
  h = await signed(CONNECT_PATHS.heartbeat, hb(info.installation.currentConfigVersion));
  r = await call("GET", `/schools/${school.id}/installation`, undefined, c);
  check("after the school reports the current version: inSync", r.json.data.installation.inSync === true);

  section("E. Lost heartbeat and recovery");
  await db.schoolInstallation.updateMany({ where: { schoolId: school.id }, data: { lastSeenAt: new Date(Date.now() - 3 * 3600_000) } });
  r = await call("GET", `/schools/${school.id}/installation`, undefined, c);
  check("with no report for 3 hours the owner already sees DISCONNECTED (derived, even before the sweeper runs)", r.json.data.state === "DISCONNECTED");
  const n = await connectMod.sweepConnections(storeMod.prismaConnectStore, new Date(), 900);
  check("the sweeper marks it DISCONNECTED once and logs it", n >= 1 && (await db.activityLog.count({ where: { action: "INSTALLATION_DISCONNECTED", schoolId: school.id } })) === 1);
  h = await signed(CONNECT_PATHS.heartbeat, hb(null));
  check("the next heartbeat -> CONNECTED again, recovery logged", h.status === 200 && (await db.schoolInstallation.findFirst({ where: { schoolId: school.id } })).status === "CONNECTED" && (await db.activityLog.count({ where: { action: "INSTALLATION_CONNECTED", schoolId: school.id } })) === 1);

  section("F. Disable, enable, reset (owner)");
  r = await call("POST", `/schools/${school.id}/installation/disable`, { reason: "پرداخت نشده" }, c);
  check("disable -> state DISABLED", r.status === 200 && r.json.data.state === "DISABLED" && r.json.data.installation.disabledReason === "پرداخت نشده");
  h = await signed(CONNECT_PATHS.heartbeat, hb(null));
  check("a disabled installation is told so (403, signed) and gets no settings", h.status === 403 && h.json.code === "INSTALLATION_DISABLED" && h.valid && !h.text.includes("نام تازه"));
  r = await call("POST", `/schools/${school.id}/installation/disable`, {}, c); check("disable twice -> 409", r.status === 409);
  r = await call("POST", `/schools/${school.id}/installation/enable`, undefined, c);
  check("enable -> DISCONNECTED until the next heartbeat", r.status === 200 && r.json.data.state === "DISCONNECTED");
  h = await signed(CONNECT_PATHS.heartbeat, hb(null)); check("heartbeat after enable -> 200", h.status === 200);
  r = await call("GET", `/schools/${school.id}/installation`, undefined, c); check("... and the state is CONNECTED", r.json.data.state === "CONNECTED");
  r = await call("POST", `/schools/${school.id}/installation/reset`, undefined, c);
  check("reset -> PENDING_ACTIVATION", r.status === 200 && r.json.data.state === "PENDING_ACTIVATION");
  h = await signed(CONNECT_PATHS.heartbeat, hb(null));
  check("the old key stops working at once (401)", h.status === 401);
  const owner = await call("GET", `/schools/${school.id}/installation`, undefined);
  check("the installation endpoints need the owner login", owner.status === 401);
  r = await call("GET", "/schools/99999/installation", undefined, c); check("unknown school -> 404", r.status === 404);

  section("G. No secret anywhere");
  const dump = JSON.stringify({ n: await db.connectionNonce.findMany(), i: await db.schoolInstallation.findMany(), l: await db.activityLog.findMany(), s: await db.school.findMany(), c: await db.activationCode.findMany() });
  check("no private key, no raw activation code in any table", !dump.includes(inst.privateKey) && !dump.includes(CENTRAL_KEYS.privateKey) && !dump.includes(code) && !dump.includes(code.replace("MADAR-", "")));
  r = await call("GET", "/activity", undefined, c);
  check("the activity answer shows the connection events and no secret", r.json.data.some((e: any) => e.action === "INSTALLATION_ACTIVATED") && !r.text.includes(code) && !r.text.includes(inst.publicKey));
  check("nonces are stored (replay protection) and can be purged", (await db.connectionNonce.count()) > 0 && (await (async () => { await storeMod.prismaConnectStore.purgeNonces(new Date(Date.now() + 60_000)); return db.connectionNonce.count(); })()) === 0);
  await finish(ctx);
})();
