/**
 * Shared helpers of the integration tests of MADAR Central. They run against a REAL, SEPARATE test database through the real HTTP API.
 *
 *   TEST_DATABASE_URL=mysql://root:@localhost:3306/madar_central_test npm run test:it
 *
 * Safety: the database name must end with _test or _it. The tests EMPTY that database before each file, so it must never be the real
 * Central database and never a school's database. (The tests run migrations of Central only: create the empty test database and run
 * `DATABASE_URL=<test url> npx prisma migrate deploy` once.)
 */
import { createRequire } from "module";
import path from "path";

export const B = process.env.BACKEND ?? process.cwd();
const req = createRequire(path.join(B, "package.json"));
export const TEST_URL = process.env.TEST_DATABASE_URL ?? "";
export const dbName = (() => { try { return new URL(TEST_URL).pathname.replace(/^\//, ""); } catch { return ""; } })();
if (!/_(test|it)$/.test(dbName)) { console.error("REFUSED: TEST_DATABASE_URL must point at a database whose name ends with _test or _it (never the real Central database, never a school database)."); process.exit(2); }

// fixed, test-only secrets (the tests never read the real .env)
process.env.NODE_ENV = process.env.TEST_NODE_ENV ?? "test";
process.env.DATABASE_URL = TEST_URL;
process.env.CENTRAL_JWT_SECRET = "test-jwt-secret-0123456789-0123456789-abcdef";
process.env.ACTIVATION_CODE_PEPPER = "test-pepper-0123456789-0123456789-abcdefgh";
process.env.CENTRAL_CLIENT_URL = "http://localhost:5174";
process.env.CENTRAL_JWT_EXPIRES_IN = "8h";
process.env.LOGIN_RATE_LIMIT_MAX = process.env.LOGIN_RATE_LIMIT_MAX ?? "1000"; // the rate-limit test sets its own value

export let passed = 0, failed = 0;
export const check = (name: string, ok: boolean, detail = "") => { if (ok) { passed++; console.log(`  ✔ ${name}`); } else { failed++; console.log(`  ✘ ${name}${detail ? "  →  " + detail : ""}`); } };
export const section = (t: string) => console.log(`\n${t}`);

export const PASSWORD = "Str0ng-Passw0rd!";
export interface Reply { status: number; json: any; text: string; setCookie: string[] }

export async function boot() {
  const { PrismaClient } = process.env.GEN ? require(process.env.GEN) : req("@prisma/client");
  const { PrismaMariaDb } = process.env.ADAPTER ? require(process.env.ADAPTER) : ({} as any);
  const u = new URL(TEST_URL);
  const db = process.env.ADAPTER
    ? new PrismaClient({ adapter: new PrismaMariaDb({ host: u.hostname, port: Number(u.port || 3306), user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: dbName, connectionLimit: 20 }) })
    : new PrismaClient({ datasources: { db: { url: TEST_URL } } });
  // empty the test database (allowed: its name was checked above)
  for (const t of ["activity_logs", "activation_codes", "school_disabled_features", "school_subscriptions", "school_installations", "connection_nonces", "schools", "owner_users"]) await db.$executeRawUnsafe(`DELETE FROM \`${t}\``);
  const prismaPath = req.resolve(path.join(B, "src/config/prisma"));
  req.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: { prisma: db } } as any;
  const app = req(path.join(B, "src/app")).default;
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as any).port}/api/v1`;
  const call = async (method: string, p: string, body?: unknown, opts: { cookie?: string; origin?: string; referer?: string; raw?: string } = {}): Promise<Reply> => {
    const headers: Record<string, string> = {};
    if (body !== undefined || opts.raw !== undefined) headers["Content-Type"] = "application/json";
    if (opts.cookie) headers.Cookie = opts.cookie;
    if (opts.origin) headers.Origin = opts.origin;
    if (opts.referer) headers.Referer = opts.referer;
    const res = await fetch(base + p, { method, headers, body: opts.raw ?? (body !== undefined ? JSON.stringify(body) : undefined) });
    const text = await res.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json, text, setCookie: (res.headers as any).getSetCookie?.() ?? [] };
  };
  const mods = {
    accounts: req(path.join(B, "src/modules/auth/ownerAccounts")),
    authService: req(path.join(B, "src/modules/auth/auth.service")),
    codes: req(path.join(B, "src/utils/activationCode")),
  };
  return { db, call, server, mods, close: async () => { server.close(); await db.$disconnect(); } };
}

/** Creates the owner (through the same service as the CLI), logs in over HTTP and returns the cookie header. */
export async function loginOwner(ctx: Awaited<ReturnType<typeof boot>>, username = "owner", displayName = "مالک مادر") {
  await ctx.mods.accounts.createFirstOwner({ username, displayName, password: PASSWORD });
  const r = await ctx.call("POST", "/auth/login", { username, password: PASSWORD });
  const raw = r.setCookie.find((c) => c.startsWith("madar_central_token="));
  if (!raw) throw new Error("login did not set the cookie: " + r.text);
  return raw.split(";")[0];
}

export const finish = async (ctx: { close: () => Promise<void> }) => { await ctx.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0); };

export const schoolBody = (over: Record<string, unknown> = {}) => ({ name: "دبستان نمونه", phone: "02112345678", contactName: "خانم احمدی", ...over });
