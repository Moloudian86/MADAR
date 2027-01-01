import "dotenv/config";
import { createPrompter } from "./prompt";
import { prisma } from "../config/prisma";
import { createFirstOwner } from "../modules/auth/ownerAccounts";

/**
 * Creates the FIRST owner account of MADAR Central from the terminal:   npm run owner:create
 * No account is built into the code and there is no sign-up page. The password is typed without being shown.
 * If an owner already exists nothing happens.
 */
const p = createPrompter();
const ask = p.ask;
const askHidden = p.askHidden;

async function main(): Promise<number> {
  if ((await prisma.ownerUser.count()) > 0) { console.log("A MADAR owner account already exists. Nothing was created."); return 1; }
  console.log("Create the MADAR owner account\n");
  const displayName = await ask("Full name (shown in the panel): ");
  const username = await ask("Username (3-50 chars: a-z 0-9 . _ -): ");
  const password = await askHidden("Password (at least 10 characters, with a letter and a digit): ");
  const again = await askHidden("Repeat the password: ");
  if (password !== again) { console.log("\nThe two passwords are not the same. Nothing was created."); return 1; }
  const r = await createFirstOwner({ username, displayName, password });
  console.log(`\nOwner created. Username: ${r.username}`);
  return 0;
}

main()
  .then((code) => { process.exitCode = code; })
  .catch((e) => { console.error("\nFailed:", e?.issues ? e.issues.map((i: { message: string }) => i.message).join(" | ") : e?.message ?? e); process.exitCode = 1; })
  .finally(() => { p.close(); return prisma.$disconnect(); });
