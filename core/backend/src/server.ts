import type { Server } from "http";
import app from "./app";
import { env } from "./config/env";
import { prisma } from "./config/prisma";
import { startCentralLink } from "./modules/central/central.service";
import { getInstallationId } from "./modules/owner/owner.service";
import { verifyStorageOwnership } from "./modules/owner/storageOwner";

/**
 * Before the server accepts anybody: make sure the upload folders belong to THIS installation (see modules/owner/storageOwner.ts).
 * If the database cannot be read right now the check is skipped with a warning (the server starts as it always did).
 */
async function checkStorage(): Promise<void> {
  if (process.env.MADAR_SKIP_STORAGE_CHECK === "1") { console.warn("[storage] ownership check skipped (MADAR_SKIP_STORAGE_CHECK=1)"); return; }
  let id: string;
  try { id = await getInstallationId(); } catch { console.warn("[storage] ownership check skipped: the installation id could not be read (is the database reachable?)"); return; }
  const r = verifyStorageOwnership([env.uploadsDir, env.privateUploadsDir], id);
  if (!r.ok) {
    console.error(`[storage] REFUSING TO START: the folder "${r.dir}" belongs to another installation (${r.foundId}). Give every school its own UPLOADS_DIR / PRIVATE_UPLOADS_DIR.`);
    process.exit(1);
  }
  for (const w of r.warnings) console.warn(`[storage] ${w}`);
}

let server: Server | undefined;
let centralLink: { stop(): void } | null = null;

async function start() {
  await checkStorage();
  server = app.listen(env.port, () => {
    console.log(`Server is running on http://localhost:${env.port}`);
  });
  // Link to MADAR Central (only when .env has the connection; otherwise nothing happens and the installation works on its own).
  centralLink = startCentralLink();
}

// Ctrl+C: close the server and the database connection politely.
async function shutdown() {
  centralLink?.stop();
  server?.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

start().catch((e) => { console.error("Start-up failed:", e instanceof Error ? e.message : "error"); process.exit(1); });
