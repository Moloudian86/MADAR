import { parseArgs } from "node:util";
import { prisma } from "../config/prisma";
import { initializeSchool } from "../modules/owner/owner.service";

/**
 * First-time set-up of a NEW school installation: the minimum the website needs, nothing else.
 *
 *   npm run init:school -- --name "School name" [--short-name "..."] [--type "..."] [--logo /uploads/logo.png] [--primary #RRGGBB] [--accent #RRGGBB]
 *
 * Creates ONLY: the school record (school_info) with the name (and optional short name / type / logo / colours) that YOU give, and the installation id.
 * The school's own texts (slogan, about, address, phone ...) start empty. It creates NO student, teacher, parent, class, news, grade, sample text or login account.
 * Run it once, after  npm run db:deploy  and  npm run admin:create. Running it again changes nothing. Later changes: npm run owner -- brand ...
 * (The sample content seed, prisma/seed.ts, is a separate tool for demos and is NOT part of installing a real school.)
 */
async function main(args: string[]): Promise<number> {
  const { values } = parseArgs({
    args,
    options: { name: { type: "string" }, "short-name": { type: "string" }, type: { type: "string" }, logo: { type: "string" }, primary: { type: "string" }, accent: { type: "string" } },
  });
  if (!values.name?.trim()) throw new Error('--name is required, e.g.  npm run init:school -- --name "School name"');
  const input: Record<string, unknown> = { name: values.name };
  if (values["short-name"] !== undefined) input.shortName = values["short-name"];
  if (values.type !== undefined) input.schoolType = values.type;
  if (values.logo !== undefined) input.logoUrl = values.logo;
  if (values.primary !== undefined) input.primaryColor = values.primary;
  if (values.accent !== undefined) input.accentColor = values.accent;
  const r = await initializeSchool(input);
  if (!r.created) {
    console.log("This installation already has its school record: identity was not changed (missing default categories/photos were added if needed).");
    return 0;
  }
  console.log("Done. The school record was created:", JSON.stringify(r.brand.school));
  console.log("Default categories, grade levels and gallery photos were added. No sample news/teachers/students or demo accounts. Main info and texts are managed by the owner in MADAR Central.");
  return 0;
}

main(process.argv.slice(2))
  .then((code) => { process.exitCode = code; })
  .catch((e) => { console.error("Failed:", e?.issues ? JSON.stringify(e.issues.map((i: { path: unknown[]; message: string }) => `${i.path.join(".")}: ${i.message}`)) : e?.message ?? e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
