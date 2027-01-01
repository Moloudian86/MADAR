import crypto from "crypto";
import fs from "fs";
import path from "path";

/**
 * Downloads the school logo that Central names and stores it in this installation's own uploads folder (the logo of a school is always an internal /uploads/ file).
 * Careful on purpose: https only, no redirects, no private / local addresses, a small size limit, and the file must really be a PNG, JPEG or WEBP picture
 * (checked by its first bytes, not by what the server claims). SVG is not accepted (it can carry scripts).
 */
export const MAX_LOGO_BYTES = 512 * 1024;

export function isBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
    const [a, b] = h.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  if (h.includes(":")) return h === "::1" || h === "::" || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80") || h.startsWith("::ffff:");
  return false;
}

export function imageKind(b: Uint8Array): "png" | "jpg" | "webp" | null {
  if (b.length > 12 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length > 12 && String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP") return "webp";
  return null;
}

export class LogoError extends Error { constructor(public readonly code: string, public readonly temporary = false) { super(code); } }

/** Returns the internal address ("/uploads/central-logo-<hash>.png") of the stored logo. Throws LogoError with a short code. */
export async function downloadLogo(url: string, uploadsDir: string, fetchImpl: typeof fetch = fetch, timeoutMs = 8000): Promise<string> {
  let u: URL;
  try { u = new URL(url); } catch { throw new LogoError("BAD_URL"); }
  if (u.protocol !== "https:" || u.username || u.password) throw new LogoError("NOT_HTTPS");
  if (isBlockedHost(u.hostname)) throw new LogoError("BLOCKED_HOST");
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let bytes: Buffer;
  try {
    const res = await fetchImpl(u.toString(), { redirect: "error", signal: ctl.signal, headers: { Accept: "image/png,image/jpeg,image/webp" } });
    if (res.status >= 500) throw new LogoError("SERVER_ERROR", true);
    if (!res.ok) throw new LogoError(`HTTP_${res.status}`);
    const declared = Number(res.headers.get("content-length") ?? 0);
    if (declared > MAX_LOGO_BYTES) throw new LogoError("TOO_LARGE");
    bytes = Buffer.from(await res.arrayBuffer());
  } catch (e) {
    if (e instanceof LogoError) throw e;
    throw new LogoError("DOWNLOAD_FAILED", true);
  } finally { clearTimeout(timer); }
  if (bytes.length === 0 || bytes.length > MAX_LOGO_BYTES) throw new LogoError("TOO_LARGE");
  const kind = imageKind(bytes);
  if (!kind) throw new LogoError("NOT_AN_IMAGE");
  const name = `central-logo-${crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 16)}.${kind}`;
  fs.mkdirSync(uploadsDir, { recursive: true });
  const file = path.join(uploadsDir, name);
  if (!fs.existsSync(file)) fs.writeFileSync(file, bytes, { flag: "wx" });
  return `/uploads/${name}`;
}
