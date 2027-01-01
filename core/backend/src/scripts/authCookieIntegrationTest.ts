/*
 * The login cookie of an installation is configurable (AUTH_COOKIE_NAME, AUTH_COOKIE_LEGACY_NAMES). Real EMPTY test database, real HTTP.
 * Run it twice to prove both setups:
 *   TEST_DATABASE_URL=mysql://root:@localhost:3306/madar_school_test npx tsx src/scripts/authCookieIntegrationTest.ts                              (new install: default name)
 *   AUTH_COOKIE_NAME=an_old_name TEST_DATABASE_URL=... npx tsx src/scripts/authCookieIntegrationTest.ts                                          (existing install keeps its name)
 * Safety: the database name must end with _test or _it and the database must have no users. NEVER point it at the real database.
 */
import { createRequire } from "module";
import { spawnSync } from "child_process";
const B = process.env.BACKEND ?? process.cwd();
const req = createRequire(B + "/package.json");
const TEST_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? "";
const dbName = (() => { try { return new URL(TEST_URL).pathname.replace(/^\//, ""); } catch { return ""; } })();
if (!/_(test|it)$/.test(dbName)) { console.error("REFUSED: TEST_DATABASE_URL must point at a database whose name ends with _test or _it."); process.exit(2); }
process.env.DATABASE_URL = TEST_URL;
const EXPECTED = (process.env.AUTH_COOKIE_NAME ?? "").trim() || "madar_school_token";
const LEGACY = ["legacy_one", "legacy_two"].filter((n) => n !== EXPECTED);
process.env.AUTH_COOKIE_LEGACY_NAMES = LEGACY.join(",");
const { PrismaClient } = process.env.GEN ? require(process.env.GEN) : req("@prisma/client");
const { PrismaMariaDb } = process.env.ADAPTER ? require(process.env.ADAPTER) : ({} as any);

let passed = 0, failed = 0;
const check = (name: string, ok: boolean, detail = "") => { if (ok) { passed++; console.log(`  ✔ ${name}`); } else { failed++; console.log(`  ✘ ${name}${detail ? "  →  " + detail : ""}`); } };
const section = (t: string) => console.log(`\n${t}`);

async function main() {
  const u = new URL(TEST_URL);
  const db = process.env.ADAPTER
    ? new PrismaClient({ adapter: new PrismaMariaDb({ host: u.hostname, port: Number(u.port || 3306), user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: dbName, connectionLimit: 10 }) })
    : new PrismaClient({ datasources: { db: { url: TEST_URL } } });
  if ((await db.user.count()) > 0) { console.error("REFUSED: the test database is not empty."); process.exit(2); }
  const prismaPath = req.resolve(B + "/src/config/prisma");
  req.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: { prisma: db } } as any;
  const bcrypt = req("bcryptjs");
  const { env } = req(B + "/src/config/env");
  const app = req(B + "/src/app").default;
  const { signAuthToken } = req(B + "/src/middlewares/auth");
  await db.user.create({ data: { id: 1, role: "ADMIN", firstName: "م", lastName: "د", username: "cookie.admin", phone: "09120000001", passwordHash: await bcrypt.hash("Cookie-Test-1", 10) } });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as any).port}/api/v1`;
  const call = async (method: string, p: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(base + p, { method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await res.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json, text, setCookie: (res.headers as any).getSetCookie?.() ?? [] as string[] };
  };

  section(`A. The configured name is "${EXPECTED}"`);
  check("config: authCookieName = the name from .env (or the default)", env.authCookieName === EXPECTED, env.authCookieName);
  check("config: legacy names are read from AUTH_COOKIE_LEGACY_NAMES", JSON.stringify(env.authCookieLegacyNames) === JSON.stringify(LEGACY));

  section("B. Login sets exactly that cookie");
  let r = await call("POST", "/auth/login", { identifier: "cookie.admin", password: "Cookie-Test-1" });
  const mine = r.setCookie.find((c: string) => c.startsWith(EXPECTED + "="));
  check("login works (200)", r.status === 200, r.text.slice(0, 120));
  check(`Set-Cookie carries "${EXPECTED}" (HttpOnly, Path=/)`, !!mine && /HttpOnly/i.test(mine) && /Path=\//i.test(mine), r.setCookie.join(" | "));
  check("the answer does not contain the token", !!mine && !r.text.includes(mine.split(";")[0].split("=")[1]));
  for (const old of LEGACY) check(`a fresh login also clears the old name "${old}"`, r.setCookie.some((c: string) => c.startsWith(old + "=;") && /Expires=Thu, 01 Jan 1970/i.test(c)));
  const cookie = mine!.split(";")[0];

  section("C. Only the configured name (and the listed old names) are accepted");
  r = await call("GET", "/auth/me", undefined, { Cookie: cookie }); check("the configured cookie is accepted", r.status === 200 && r.json.data.user?.username === "cookie.admin" || r.status === 200, String(r.status));
  const token = cookie.split("=")[1];
  r = await call("GET", "/auth/me", undefined, { Cookie: `some_other_name=${token}` }); check("the same token under an unknown cookie name is NOT accepted (401)", r.status === 401);
  r = await call("GET", "/auth/me", undefined, { Cookie: `farhang_token=${token}` }); check("a name that is not configured (even a former project name) is NOT accepted (401)", EXPECTED === "farhang_token" || r.status === 401);
  for (const old of LEGACY) { r = await call("GET", "/auth/me", undefined, { Cookie: `${old}=${token}` }); check(`the listed old name "${old}" is still accepted (existing logins keep working)`, r.status === 200, String(r.status)); }
  r = await call("GET", "/auth/me", undefined, { Cookie: `${LEGACY[0]}=garbage` }); check("a garbage value in an old cookie -> 401", r.status === 401);
  r = await call("GET", "/auth/me", undefined, { Authorization: `Bearer ${token}` }); check("the Authorization: Bearer header still works", r.status === 200);
  r = await call("GET", "/auth/me"); check("no cookie -> 401", r.status === 401);

  section("D. Logout clears the configured name and every old name");
  r = await call("POST", "/auth/logout", {}, { Cookie: cookie });
  const cleared = (n: string) => r.setCookie.some((c: string) => c.startsWith(n + "=;") && /Expires=Thu, 01 Jan 1970/i.test(c));
  check(`logout clears "${EXPECTED}"`, r.status === 200 && cleared(EXPECTED), r.setCookie.join(" | "));
  for (const old of LEGACY) check(`logout clears the old name "${old}"`, cleared(old));

  section("E. A wrong name stops the program at start-up");
  const probe = (name: string, key = "AUTH_COOKIE_NAME") => spawnSync(process.execPath, [req.resolve("tsx/cli"), "-e", "require('./src/config/env')"], { cwd: B, env: { ...process.env, [key]: name }, encoding: "utf8" }).status;
  check("valid names start", probe("farhang_token") === 0 && probe("my-school_01") === 0);
  check("names with spaces, ';', '=' or a bad length are refused", ["bad name", "a;b", "a=b", "ab", "x".repeat(51)].every((n) => probe(n) !== 0));
  check("the same rule applies to the old-names list", probe("ok_name,bad name", "AUTH_COOKIE_LEGACY_NAMES") !== 0);

  server.close(); await db.$disconnect();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
