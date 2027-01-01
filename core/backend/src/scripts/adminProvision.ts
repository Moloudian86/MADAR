import { parseArgs } from "node:util";
import { prisma } from "../config/prisma";
import { parseProvisionArgs, provisionFirstAdmin } from "../modules/auth/adminProvision";

/**
 * npm run admin:provision -- --first-name "..." --last-name "..." --username "..." [--phone 09121234567] [--json]
 *
 * Creates the FIRST admin of THIS installation without questions, with a random temporary password shown once (see modules/auth/adminProvision.ts).
 * Exit code: 0 = created, 3 = an admin already exists (nothing created or changed), 1 = invalid input or error.
 * With --json the only thing printed on stdout is one JSON line, so a program can read it; the password is on stdout ONLY, never on stderr.
 */
async function main(): Promise<number> {
  const { values } = parseArgs({ options: { "first-name": { type: "string" }, "last-name": { type: "string" }, username: { type: "string" }, phone: { type: "string" }, json: { type: "boolean" } }, strict: true });
  const out = (o: Record<string, unknown>, human: string[], json: boolean) => console.log(json ? JSON.stringify(o) : human.join("\n"));
  const json = !!values.json;
  const args = parseProvisionArgs(values);
  if (!args.ok) { out({ created: false, reason: "INVALID", message: args.message }, [`Not created: ${args.message}`], json); return 1; }
  if (!process.env.DATABASE_URL) { out({ created: false, reason: "NO_DATABASE", message: "DATABASE_URL is not set" }, ["Not created: DATABASE_URL is not set (run this in the installation's backend folder, with its .env)."], json); return 1; }
  const r = await provisionFirstAdmin(prisma, args.input);
  if (r.status === "CREATED") {
    out({ created: true, username: r.username, temporaryPassword: r.temporaryPassword, mustChangePassword: true },
      [`Admin created. Login name: ${r.username}`, `Temporary password (shown ONLY now, write it down; it must be changed at the first login): ${r.temporaryPassword}`], json);
    return 0;
  }
  out({ created: false, reason: r.status, message: r.message }, [`Nothing was created: ${r.message}`], json);
  return r.status === "EXISTS" ? 3 : 1;
}

main()
  .then((code) => prisma.$disconnect().then(() => process.exit(code)))
  .catch(async (e) => { console.error("Failed:", e instanceof Error ? e.message : "error"); await prisma.$disconnect(); process.exit(1); });
