/**
 * Pure naming / allocation rules for automatic installation creation (Task 6.3).
 * Everything derived from the owner's slug is built here, in one place, so a slug can never
 * smuggle characters into a SQL identifier, a container name or a volume name.
 */

/** 3-32 chars: starts with a letter, then lowercase letters / digits / hyphens, ends with a letter or digit. */
export const SLUG_RE = /^[a-z][a-z0-9-]{1,30}[a-z0-9]$/;
export const isValidSlug = (v: unknown): v is string => typeof v === "string" && SLUG_RE.test(v) && !v.includes("--");

export interface ProvisioningNames {
  slug: string;
  /** MySQL database of THIS school only (max 64 chars). */
  databaseName: string;
  /** MySQL user of THIS school only (max 32 chars); it can touch only its own database. */
  databaseUser: string;
  containerName: string;
  volumeName: string;
  /** Login cookie name of this installation (unique per school, so logins never mix on localhost ports). */
  cookieName: string;
}

const cut = (s: string, max: number) => (s.length <= max ? s : s.slice(0, max).replace(/[-_]+$/, ""));

export function provisioningNames(schoolId: number, slug: string): ProvisioningNames {
  if (!isValidSlug(slug)) throw new Error(`invalid slug: ${slug}`);
  const u = slug.replace(/-/g, "_");
  return {
    slug,
    databaseName: cut(`madar_school_${schoolId}_${u}`, 64),
    databaseUser: cut(`ms_${schoolId}_${u}`, 32),
    containerName: `madar-school-${slug}`,
    volumeName: `madar-school-${slug}-data`,
    cookieName: cut(`madar_${u}_token`, 50),
  };
}

/** SQL identifiers are only ever taken from provisioningNames(); this is the belt-and-braces check before any raw SQL. */
export const isSafeSqlIdentifier = (v: string) => /^[a-z][a-z0-9_]{2,63}$/.test(v);

/** First free host port in [start, end] that no provisioning row uses. Throws when the range is full. */
export function allocatePort(usedPorts: Iterable<number>, start: number, end: number): number {
  const used = new Set(usedPorts);
  for (let p = start; p <= end; p++) if (!used.has(p)) return p;
  throw new Error(`no free port in the provisioning range ${start}-${end}`);
}

/** Removes every secret value from a message before it is stored or shown. */
export function sanitizeError(message: string, secrets: (string | null | undefined)[]): string {
  let out = message;
  for (const s of secrets) if (s && s.length >= 6) out = out.split(s).join("[hidden]");
  return out.replace(/\s+/g, " ").trim().slice(0, 1000) || "خطای نامشخص در ساخت نصب";
}
