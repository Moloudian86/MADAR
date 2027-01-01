/**
 * Rules for the JWT secret of an installation (pure, no side effects).
 * Every installation needs its OWN random secret: with a shared secret, a login cookie of one school would be accepted by another.
 *
 * Production: the secret must be set, must not be an example / development value (refused at start-up, so the server cannot run on a default),
 * and should be at least 32 characters (shorter = a loud warning, not a failure, so an already running production site is not stopped by an update).
 * Development / test: unchanged, a built-in development value is used when nothing is set.
 */
export const DEV_JWT_SECRET = "dev-secret-change-me";
export const MIN_RECOMMENDED_SECRET_LENGTH = 32;

export function jwtSecretProblem(secret: string | undefined, isProd: boolean): { error: string | null; warning: string | null } {
  if (!isProd) return { error: null, warning: null };
  const v = (secret ?? "").trim();
  if (!v) return { error: "JWT_SECRET must be set in production: a long random text that is UNIQUE to this installation (never shared with another school).", warning: null };
  if (v === DEV_JWT_SECRET || /^change-this/i.test(v) || /^dev-secret/i.test(v) || /^(secret|password|changeme|example)/i.test(v)) {
    return { error: "JWT_SECRET still has an example or development value: set a long random text that is UNIQUE to this installation.", warning: null };
  }
  if (v.length < MIN_RECOMMENDED_SECRET_LENGTH) {
    return { error: null, warning: `JWT_SECRET is shorter than ${MIN_RECOMMENDED_SECRET_LENGTH} characters: replace it with a longer random text (changing it signs everybody out once).` };
  }
  return { error: null, warning: null };
}
