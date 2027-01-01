import "dotenv/config";
import { isPublicKey, publicKeyOf } from "../modules/central/protocol";
import { DEV_JWT_SECRET, jwtSecretProblem } from "./secrets";
import { resolveStorageDirs } from "./storagePaths";

/**
 * Reads settings from the .env file in one place,
 * so the rest of the code never touches process.env directly.
 */
const nodeEnv = process.env.NODE_ENV ?? "development";

/** Names of cookies: letters, digits, "_" and "-" only (3-50 characters). A wrong value stops the program at start-up. */
const cookieName = (raw: string, what: string): string => {
  if (!/^[A-Za-z0-9_-]{3,50}$/.test(raw)) throw new Error(`${what} must be 3-50 characters: letters, digits, "_" or "-" (got "${raw}").`);
  return raw;
};

/**
 * Connection to MADAR Central (Task 5). All three values come from .env and are SECRET or security-relevant; none has a default.
 * Not configured (or incomplete) = the installation simply works on its own, exactly as before. `centralProblem` says what is wrong (never a value).
 */
function readCentral(): { central: { url: string; publicKey: string; privateKey: string; timeoutMs: number } | null; problem: string | null } {
  const url = (process.env.MADAR_CENTRAL_URL ?? "").trim().replace(/\/+$/, "");
  const pub = (process.env.MADAR_CENTRAL_PUBLIC_KEY ?? "").trim();
  const priv = (process.env.MADAR_INSTALLATION_PRIVATE_KEY ?? "").trim();
  if (!url && !pub && !priv) return { central: null, problem: null };
  const missing = [!url && "MADAR_CENTRAL_URL", !pub && "MADAR_CENTRAL_PUBLIC_KEY", !priv && "MADAR_INSTALLATION_PRIVATE_KEY"].filter(Boolean);
  if (missing.length) return { central: null, problem: `the connection to Central is incomplete: ${missing.join(", ")} not set` };
  let parsed: URL;
  try { parsed = new URL(url); } catch { return { central: null, problem: "MADAR_CENTRAL_URL is not a valid address" }; }
  // Plain http is refused in production, except the explicit local-Docker mode (Task 6.3): Central is reached over the
  // private container network (http://central:5100) and every message is still Ed25519-signed. Never set this on a public server.
  const allowHttp = (process.env.MADAR_ALLOW_HTTP_CENTRAL ?? "").trim().toLowerCase() === "true";
  if (nodeEnv === "production" && parsed.protocol !== "https:" && !allowHttp) return { central: null, problem: "MADAR_CENTRAL_URL must start with https:// in production" };
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return { central: null, problem: "MADAR_CENTRAL_URL must be an http(s) address" };
  if (!isPublicKey(pub)) return { central: null, problem: "MADAR_CENTRAL_PUBLIC_KEY is not a valid Ed25519 public key" };
  try { publicKeyOf(priv); } catch { return { central: null, problem: "MADAR_INSTALLATION_PRIVATE_KEY is not a valid Ed25519 private key" }; }
  return { central: { url, publicKey: pub, privateKey: priv, timeoutMs: Math.min(60_000, Math.max(1000, Number(process.env.MADAR_CENTRAL_TIMEOUT_MS ?? 10_000) || 10_000)) }, problem: null };
}
const centralConfig = readCentral();
const storage = resolveStorageDirs(process.env, process.cwd()); // UPLOADS_DIR / PRIVATE_UPLOADS_DIR (defaults = the old behaviour)

export const env = {
  port: Number(process.env.PORT ?? 5000),
  nodeEnv,
  isProd: nodeEnv === "production",
  clientUrl: process.env.CLIENT_URL ?? "http://localhost:5173",
  jwtSecret: process.env.JWT_SECRET ?? DEV_JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? "7d",
  /**
   * Name of the login cookie of THIS installation. A new installation can keep the default; an installation that already has logged-in users keeps
   * the name it always had (for example AUTH_COOKIE_NAME=old_name in its .env), so nobody is signed out when the program is updated.
   */
  authCookieName: cookieName((process.env.AUTH_COOKIE_NAME ?? "").trim() || "madar_school_token", "AUTH_COOKIE_NAME"),
  /** Older cookie names that are still ACCEPTED (read only) while people move to the new name; they are removed at the next login / logout. */
  authCookieLegacyNames: (process.env.AUTH_COOKIE_LEGACY_NAMES ?? "").split(",").map((x) => x.trim()).filter(Boolean).map((x) => cookieName(x, "AUTH_COOKIE_LEGACY_NAMES")),
  // Public uploaded pictures (served at /uploads). Default: backend/uploads (the server is started from the backend folder); override with UPLOADS_DIR.
  uploadsDir: storage.uploadsDir,
  // PRIVATE files (homework attachments and answers). NOT served as static files: only the API sends them, after a permission check.
  // Skyroom web service (personal login links). Everything that belongs to the Skyroom ACCOUNT lives here, so changing the account = changing .env only.
  // No key -> the feature is simply off and every room keeps using its manually registered link.
  skyroom: {
    apiKey: (process.env.SKYROOM_API_KEY ?? "").trim(),
    apiUrl: (process.env.SKYROOM_API_URL ?? "https://www.skyroom.online/skyroom/api").trim().replace(/\/+$/, ""),
    linkTtlSeconds: Math.max(60, Number(process.env.SKYROOM_LINK_TTL_SECONDS ?? 900) || 900),
    maxRequestsPerMinute: Math.max(1, Number(process.env.SKYROOM_MAX_REQUESTS_PER_MINUTE ?? 400) || 400), // Skyroom's own limit is 500 / minute
    timeoutMs: Math.max(1000, Number(process.env.SKYROOM_TIMEOUT_MS ?? 8000) || 8000),
  },
  /** the link to MADAR Central, or null (see readCentral above) */
  central: centralConfig.central,
  centralProblem: centralConfig.problem,
  privateUploadsDir: storage.privateUploadsDir,
};

// Safety net: never run a real (production) server without its own secret, or with an example / development one.
const secretCheck = jwtSecretProblem(process.env.JWT_SECRET, env.isProd);
if (secretCheck.error) throw new Error(secretCheck.error);
if (secretCheck.warning) console.warn(`[security] ${secretCheck.warning}`);
