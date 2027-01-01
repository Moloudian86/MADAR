import fs from "fs";
import path from "path";

/**
 * The version of this MADAR School release. The ONE place to change it is "version" in backend/package.json
 * (frontend/package.json is kept equal; a test checks it). Works from src/ (tsx) and from dist/ (npm start).
 */
function readPackageJson(): { name?: string; version?: string } {
  for (const rel of [["..", ".."], ["..", "..", ".."]]) {
    try {
      const p = JSON.parse(fs.readFileSync(path.resolve(__dirname, ...rel, "package.json"), "utf8"));
      if (p && typeof p.version === "string") return p;
    } catch {
      /* try the next candidate */
    }
  }
  return {};
}

export const PRODUCT_VERSION: string = readPackageJson().version ?? "0.0.0";
