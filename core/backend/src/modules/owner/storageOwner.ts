import fs from "fs";
import path from "path";

/**
 * "This folder belongs to THIS installation" (pure logic with an injectable file system, so it is easy to test).
 *
 * Every installation writes a small marker file with its own installation id into its upload folders the first time it starts. If a later start finds the
 * marker of ANOTHER installation, the folder is shared by accident (two schools pointed at the same folder, or a folder copied from another school): the server
 * refuses to start, because pictures and private homework files of one school must never mix with another's. A folder without a marker (every folder of an
 * installation that existed before this check) is simply claimed. Escape hatch for a deliberate move / restore: MADAR_SKIP_STORAGE_CHECK=1.
 * The marker is a dot-file: the static /uploads route never serves it.
 */
export const STORAGE_MARKER = ".madar-installation";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Io = Pick<typeof fs, "mkdirSync" | "existsSync" | "readFileSync" | "writeFileSync">;
export type StorageCheck = { ok: true; claimed: string[]; warnings: string[] } | { ok: false; dir: string; foundId: string };

export function verifyStorageOwnership(dirs: string[], installationId: string, io: Io = fs): StorageCheck {
  const mine = installationId.toLowerCase();
  const claimed: string[] = [], warnings: string[] = [];
  for (const dir of dirs) {
    const marker = path.join(dir, STORAGE_MARKER);
    try {
      io.mkdirSync(dir, { recursive: true });
      if (io.existsSync(marker)) {
        const found = String(io.readFileSync(marker, "utf8")).trim().toLowerCase();
        if (found === mine) continue;
        if (UUID.test(found)) return { ok: false, dir, foundId: found };
        warnings.push(`${dir}: the marker file is not readable as an installation id (left unchanged)`);
        continue;
      }
      io.writeFileSync(marker, mine + "\n", { flag: "wx", mode: 0o644 });
      claimed.push(dir);
    } catch {
      warnings.push(`${dir}: could not check or write the installation marker (read-only or missing folder?)`);
    }
  }
  return { ok: true, claimed, warnings };
}
