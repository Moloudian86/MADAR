import fs from "fs";

/** Appends the three lines to an env file only if none of the three names is already in it (it never overwrites or edits an existing line). */
export function appendEnvFile(file: string, lines: string[]): "written" | "already-present" {
  const current = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  if (/^\s*(MADAR_CENTRAL_URL|MADAR_CENTRAL_PUBLIC_KEY|MADAR_INSTALLATION_PRIVATE_KEY)\s*=/m.test(current)) return "already-present";
  fs.appendFileSync(file, (current && !current.endsWith("\n") ? "\n" : "") + "\n# MADAR Central connection (added by: npm run central -- activate)\n" + lines.join("\n") + "\n", { mode: 0o600 });
  return "written";
}
