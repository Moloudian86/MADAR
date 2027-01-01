import "dotenv/config";
import { publicKeyOf } from "../modules/connect/protocol";

/**
 * Reads the settings of MADAR Central from the environment (.env) in ONE place.
 * There are NO default secrets: a missing / short secret stops the program with a clear message, so a forgotten setting can never become a weak login.
 */
const nodeEnv = process.env.NODE_ENV ?? "development";
const isProd = nodeEnv === "production";

function secret(name: string): string {
  const v = (process.env[name] ?? "").trim();
  if (v.length < 32) throw new Error(`${name} must be set to a random text of at least 32 characters (copy .env.example to .env and fill it in).`);
  if (isProd && v.startsWith("change-this")) throw new Error(`${name} still has the example value: set a real random secret in production.`);
  return v;
}

/** Ed25519 key of Central (PKCS8 DER, base64). Optional: without it the school-connection endpoints answer 503 and the rest of Central works as before. */
function signingKey(): string | null {
  const v = (process.env.CENTRAL_SIGNING_PRIVATE_KEY ?? "").trim();
  if (!v) return null;
  try { if (!publicKeyOf(v)) throw new Error("empty"); } catch { throw new Error("CENTRAL_SIGNING_PRIVATE_KEY is not a valid Ed25519 private key (create one with: npm run connect:keys)."); }
  return v;
}
const intIn = (name: string, min: number, max: number, def: number): number => {
  const n = Number(process.env[name] ?? def);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : def;
};
const heartbeatIntervalSec = intIn("CONNECT_HEARTBEAT_INTERVAL_SEC", 30, 3600, 300);

const origins = (process.env.CENTRAL_CLIENT_URL ?? "http://localhost:5174")
  .split(",")
  .map((s) => s.trim().replace(/\/+$/, ""))
  .filter(Boolean);

export const env = {
  port: Number(process.env.PORT ?? 5100),
  nodeEnv,
  isProd,
  /** every address from which the Central website may call this API (CORS + same-origin check) */
  clientOrigins: origins,
  jwtSecret: secret("CENTRAL_JWT_SECRET"),
  jwtExpiresIn: process.env.CENTRAL_JWT_EXPIRES_IN ?? "8h",
  activationCodePepper: secret("ACTIVATION_CODE_PEPPER"),
  trustProxy: process.env.TRUST_PROXY ? Number(process.env.TRUST_PROXY) : 0,
  /** failed login attempts allowed per address per 15 minutes (the per-account lock is separate). Only the tests change this. */
  loginRateLimit: Math.max(1, Number(process.env.LOGIN_RATE_LIMIT_MAX ?? 10) || 10),
  /** Connection to school installations (Task 5). No secret has a default. */
  connect: {
    signingPrivateKey: signingKey(),
    /** how often an installation is told to report in */
    heartbeatIntervalSec,
    /** no report for this long = DISCONNECTED (at least three missed reports, never under 15 minutes) */
    disconnectAfterSec: intIn("CONNECT_DISCONNECT_AFTER_SEC", heartbeatIntervalSec * 2, 86_400, Math.max(heartbeatIntervalSec * 3, 900)),
  },
  /** Built Central website folder, served by this backend in production (one port, one origin). Empty = API only. */
  frontendDist: (process.env.FRONTEND_DIST ?? "").trim(),
  /**
   * Automatic installation creation (Task 6.3, local Docker mode). OFF unless PROVISIONING_ENABLED=true:
   * it needs the Docker socket, and socket access is root-equivalent on the host, so it is for local/dev use only.
   */
  provisioning: {
    enabled: (process.env.PROVISIONING_ENABLED ?? "").trim().toLowerCase() === "true",
    /** MySQL admin connection (root) used ONLY to create each school's database + user. Never sent to a school. */
    mysqlAdminUrl: (process.env.PROVISIONING_MYSQL_ADMIN_URL ?? "").trim(),
    /** Docker network the school containers join (the compose network, so they reach `mysql` and `central`). */
    network: (process.env.PROVISIONING_NETWORK ?? "madar_default").trim(),
    coreImage: (process.env.PROVISIONING_CORE_IMAGE ?? "madar-core:local").trim(),
    /** Address of Central from INSIDE a school container (activation + heartbeat). */
    centralInternalUrl: (process.env.PROVISIONING_CENTRAL_INTERNAL_URL ?? "http://central:5100").trim().replace(/\/+$/, ""),
    /** Host name used in the school site address shown to the owner. */
    publicHost: (process.env.PROVISIONING_PUBLIC_HOST ?? "localhost").trim(),
    portStart: intIn("PROVISIONING_PORT_START", 1024, 65_000, 5200),
    portEnd: intIn("PROVISIONING_PORT_END", 1024, 65_535, 5299),
  },
} as const;

if (env.jwtSecret === env.activationCodePepper) throw new Error("CENTRAL_JWT_SECRET and ACTIVATION_CODE_PEPPER must be two different secrets.");
