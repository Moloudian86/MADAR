/*
 * The link to MADAR Central against a REAL, SEPARATE test database. "Central" is a small local HTTP server written in this file that uses the same protocol code.
 * Proves: the real heartbeat loop code signs, a forged answer changes nothing, the settings really reach the school (identity, colours, feature limits, subscription),
 * a disabled installation is told so, and no secret ends up in the database.
 * Run: TEST_DATABASE_URL=mysql://root:@localhost:3306/madar_school_test npx tsx src/scripts/centralIntegrationTest.ts
 * Safety: the database name must end with _test or _it; the test needs an EMPTY database (no users, no school record). NEVER point it at a real one.
 */
import http from "http";
import { createRequire } from "module";
const B = process.env.BACKEND ?? process.cwd();
const req = createRequire(B + "/package.json");
const TEST_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? "";
const dbName = (() => { try { return new URL(TEST_URL).pathname.replace(/^\//, ""); } catch { return ""; } })();
if (!/_(test|it)$/.test(dbName)) { console.error("REFUSED: TEST_DATABASE_URL must point at a database whose name ends with _test or _it."); process.exit(2); }
process.env.DATABASE_URL = TEST_URL;

import { CONNECT_PATHS, HEADERS, generateKeyPair, publicKeyOf, readRequestHeaders, signResponse, verifyRequest } from "../modules/central/protocol";
let passed = 0, failed = 0;
const check = (name: string, ok: boolean, detail = "") => { if (ok) { passed++; console.log(`  ✔ ${name}`); } else { failed++; console.log(`  ✘ ${name}${detail ? "  →  " + detail : ""}`); } };
const section = (t: string) => console.log(`\n${t}`);

const central = generateKeyPair(), inst = generateKeyPair(), impostor = generateKeyPair();
let config: any = { school: { name: "مدرسهٔ مرکزی", shortName: "مرکزی", schoolType: "دبیرستان", logoUrl: null }, theme: { primaryColor: "#0B6E4F", accentColor: "#FB923C" }, features: { disabled: [{ moduleKey: "onlineExams", role: "STUDENT" }] }, subscription: { status: "ACTIVE", planName: "پایه", startsAt: "2026-01-01", endsAt: "2027-01-01" }, license: { schoolStatus: "ACTIVE" } };
let mode: "ok" | "disabled" | "forged" = "ok";
let installationId = "";
const received: string[] = [];

async function main() {
  const server = http.createServer((rq, rs) => {
    const chunks: Buffer[] = [];
    rq.on("data", (c) => chunks.push(c));
    rq.on("end", () => {
      const raw = Buffer.concat(chunks);
      const h = readRequestHeaders(rq.headers);
      const good = h.ok && verifyRequest({ method: "POST", path: rq.url ?? "", headers: rq.headers, body: raw, publicKey: inst.publicKey }).ok;
      received.push(raw.toString());
      const status = !good ? 401 : mode === "disabled" ? 403 : 200;
      const body = JSON.stringify(status === 200 ? { success: true, data: { serverTime: new Date().toISOString(), status: "CONNECTED", heartbeatIntervalSec: 300, configVersion: "0123456789abcdef", config: JSON.parse(raw.toString()).configVersion === "0123456789abcdef" ? null : config } } : { success: false, code: status === 403 ? "INSTALLATION_DISABLED" : "UNAUTHORIZED", message: "x" });
      const sig = h.ok ? signResponse({ privateKey: mode === "forged" ? impostor.privateKey : central.privateKey, status, requestNonce: h.nonce, body }) : {};
      rs.writeHead(status, { "Content-Type": "application/json", ...sig }).end(body);
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.MADAR_CENTRAL_URL = `http://127.0.0.1:${(server.address() as any).port}`;
  process.env.MADAR_CENTRAL_PUBLIC_KEY = publicKeyOf(central.privateKey);
  process.env.MADAR_INSTALLATION_PRIVATE_KEY = inst.privateKey;

  const { PrismaClient } = process.env.GEN ? require(process.env.GEN) : req("@prisma/client");
  const { PrismaMariaDb } = process.env.ADAPTER ? require(process.env.ADAPTER) : ({} as any);
  const u = new URL(TEST_URL);
  const db = process.env.ADAPTER
    ? new PrismaClient({ adapter: new PrismaMariaDb({ host: u.hostname, port: Number(u.port || 3306), user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: dbName }) })
    : new PrismaClient({ datasources: { db: { url: TEST_URL } } });
  if ((await db.user.count()) > 0 || (await db.schoolInfo.count()) > 0) { console.error("REFUSED: the test database must be empty (no users, no school record)."); process.exit(2); }
  const prismaPath = req.resolve(B + "/src/config/prisma");
  req.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: { prisma: db } } as any;
  const owner = req(B + "/src/modules/owner/owner.service");
  const svc = req(B + "/src/modules/central/central.service");
  installationId = await owner.getInstallationId();

  try {
    section("A. First report: the settings arrive (even on an installation that has no school record yet)");
    let o = await svc.runHeartbeat();
    check("the heartbeat succeeds and applies the settings", o.ok === true && o.configApplied === true, JSON.stringify(o));
    const info = await db.schoolInfo.findFirst();
    check("the school record was created / updated from Central: name, short name, type, both colours", info.name === "مدرسهٔ مرکزی" && info.shortName === "مرکزی" && info.schoolType === "دبیرستان" && info.primaryColor === "#0B6E4F" && info.accentColor === "#FB923C");
    const fs = await db.featureSetting.findMany();
    check("the contract limit is applied as a disabled feature", fs.length === 1 && fs[0].moduleKey === "onlineExams" && fs[0].role === "STUDENT" && fs[0].disabled === true);
    const link = await db.centralLink.findUnique({ where: { id: 1 } });
    check("the link state is saved: CONNECTED, applied version, subscription and school status", link.state === "CONNECTED" && link.appliedConfigVersion === "0123456789abcdef" && link.subscriptionStatus === "ACTIVE" && link.schoolStatus === "ACTIVE" && link.consecutiveFailures === 0);
    check("what was sent is only the allow-listed report (no personal data)", received.length === 1 && Object.keys(JSON.parse(received[0]).report).sort().join() === "featureOverrides,installationId,product,schemaVersion" && JSON.parse(received[0]).report.installationId === installationId);

    section("B. The same version again; then a change by Central");
    o = await svc.runHeartbeat();
    check("same version -> nothing applied again", o.ok === true && o.configApplied === false);
    config = { ...config, school: { ...config.school, name: "نام تازه" }, features: { disabled: [] } };
    o = await svc.runHeartbeat({ forceConfig: true });
    check("forced sync applies the new name and lifts the limit (only the one Central had set)", (await db.schoolInfo.findFirst()).name === "نام تازه" && (await db.featureSetting.count()) === 0);
    check("the people of the school were not touched (still none)", (await db.user.count()) === 0);

    section("C. A forged or disabled Central");
    mode = "forged"; config = { ...config, school: { ...config.school, name: "نام جعلی" } };
    o = await svc.runHeartbeat({ forceConfig: true });
    check("an answer signed by another key is refused and NOTHING changes", o.ok === false && o.code === "BAD_RESPONSE_SIGNATURE" && (await db.schoolInfo.findFirst()).name === "نام تازه");
    check("the failure is recorded as a short code", (await db.centralLink.findUnique({ where: { id: 1 } })).lastErrorCode === "BAD_RESPONSE_SIGNATURE" && (await db.centralLink.findUnique({ where: { id: 1 } })).consecutiveFailures >= 1);
    mode = "disabled";
    o = await svc.runHeartbeat();
    check("a signed 'disabled' answer -> state DISABLED, no settings applied", o.ok === false && o.state === "DISABLED" && (await db.centralLink.findUnique({ where: { id: 1 } })).state === "DISABLED" && (await db.schoolInfo.findFirst()).name === "نام تازه");
    mode = "ok"; config = { ...config, school: { ...config.school, name: "نام نهایی" } };
    o = await svc.runHeartbeat({ forceConfig: true });
    check("when Central enables it again the link recovers and the settings apply", o.ok === true && (await db.centralLink.findUnique({ where: { id: 1 } })).state === "CONNECTED" && (await db.schoolInfo.findFirst()).name === "نام نهایی");

    section("D. No secret in the database");
    const dump = JSON.stringify({ link: await db.centralLink.findMany(), info: await db.schoolInfo.findMany(), fs: await db.featureSetting.findMany() });
    check("neither key (private / Central public) is stored in any table", !dump.includes(inst.privateKey) && !dump.includes(central.privateKey) && !dump.includes(publicKeyOf(central.privateKey)));
    const status = await (await import("../modules/central/centralStatus")).readCentralStatus();
    check("the status for the owner shows fingerprints only, never a key", !JSON.stringify(status).includes(inst.privateKey) && !JSON.stringify(status).includes(process.env.MADAR_CENTRAL_PUBLIC_KEY!) && /^[0-9a-f ]{19}$/.test(String(status.centralKeyFingerprint)));
  } finally { server.close(); await db.$disconnect(); }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
