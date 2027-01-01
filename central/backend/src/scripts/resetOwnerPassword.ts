import { createPrompter } from "./prompt";
import { prisma } from "../config/prisma";
import { resetOwnerPassword } from "../modules/auth/ownerAccounts";

/** Sets a new password for an owner from the terminal:   npm run owner:password   (old logins stop working) */
const p = createPrompter();
const ask = p.ask;
const askHidden = p.askHidden;

async function main(): Promise<number> {
  const username = await ask("Owner username: ");
  const password = await askHidden("New password (at least 10 characters, with a letter and a digit): ");
  const again = await askHidden("Repeat the new password: ");
  if (password !== again) { console.log("\nThe two passwords are not the same. Nothing was changed."); return 1; }
  const r = await resetOwnerPassword(username, password);
  console.log(`\nPassword changed for ${r.username}. Every older login was signed out.`);
  return 0;
}

main()
  .then((code) => { process.exitCode = code; })
  .catch((e) => { console.error("\nFailed:", e?.issues ? e.issues.map((i: { message: string }) => i.message).join(" | ") : e?.message ?? e); process.exitCode = 1; })
  .finally(() => { p.close(); return prisma.$disconnect(); });
