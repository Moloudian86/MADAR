import { parseArgs } from "node:util";
import { prisma } from "../config/prisma";
import { FEATURE_ROLES } from "../utils/featureModules";
import { describeInstallation, listFeatures, setBrand, setFeature } from "../modules/owner/owner.service";

/**
 * Server tool of the PRODUCT OWNER (not part of the school's website; nobody can reach it through the browser).
 * It is run in the backend folder, on the server, with the installation's own .env / database:
 *
 *   npm run owner -- info [--json]
 *   npm run owner -- brand [--name "..."] [--short-name "..."] [--type "..."] [--logo /uploads/file.png | --clear-logo] [--primary #RRGGBB] [--accent #RRGGBB | --reset-colors]
 *   npm run owner -- features list
 *   npm run owner -- features set --module grades --role STUDENT [--hidden true|false] [--disabled true|false]
 *
 * Nothing is deleted: a name / logo / feature choice only changes what the website shows or allows. Student, parent, teacher, grade and every other record is untouched.
 * (Later, MADAR Central will call the same service functions instead of this tool.)
 */
const USAGE = `Usage:
  npm run owner -- info [--json]
  npm run owner -- brand [--name X] [--short-name X] [--type X] [--logo /uploads/file.png | --clear-logo] [--primary #RRGGBB] [--accent #RRGGBB] [--reset-colors]
  npm run owner -- features list
  npm run owner -- features set --module <key> --role <ADMIN|STAFF|TEACHER|STUDENT|PARENT> [--hidden true|false] [--disabled true|false]
(for brand: on a brand-new installation --name creates the school record; --short-name "" or --type "" removes that value; --reset-colors goes back to the product colours #1E3A8A / #F59E0B)`;

const bool = (v: string | undefined, name: string): boolean => {
  if (v === undefined) return false;
  if (v === "true") return true;
  if (v === "false") return false;
  throw new Error(`--${name} must be true or false`);
};

async function main(argv: string[]): Promise<number> {
  const [cmd, sub, ...rest] = argv;
  if (cmd === "info") {
    const { values } = parseArgs({ args: argv.slice(1), options: { json: { type: "boolean" } } });
    const d = await describeInstallation();
    if (values.json) { console.log(JSON.stringify(d.centralReport, null, 2)); return 0; }
    console.log(`installation id : ${d.installationId}`);
    console.log(`product         : ${d.product.name} ${d.product.version}`);
    console.log(`database version: ${d.schemaVersion ?? "unknown"}`);
    console.log(`school          : ${d.brand.name} | short: ${d.brand.shortName} | type: ${d.brand.schoolType ?? "-"} | logo: ${d.brand.logoUrl ?? "-"}`);
    console.log(`theme colours   : primary ${d.theme.palette.primary} | accent ${d.theme.palette.accent}${d.theme.customized ? "" : " (product defaults)"}`);
    console.log(`central link    : ${d.central.configured ? `${d.central.state} (last report ${d.central.lastSuccessAt ? new Date(d.central.lastSuccessAt).toISOString() : "never"}${d.central.lastErrorCode ? `, last error ${d.central.lastErrorCode}` : ""})` : d.central.problem ? `NOT ACTIVE: ${d.central.problem}` : "not connected (works on its own)"}`);
    console.log(`feature choices : ${d.featureOverrides} (hidden/disabled parts)`);
    console.log("\n(--json prints the only report an installation may ever send to MADAR Central; nothing is sent today)");
    return 0;
  }
  if (cmd === "brand") {
    const { values } = parseArgs({ args: argv.slice(1), options: { name: { type: "string" }, "short-name": { type: "string" }, type: { type: "string" }, logo: { type: "string" }, "clear-logo": { type: "boolean" }, primary: { type: "string" }, accent: { type: "string" }, "reset-colors": { type: "boolean" } } });
    const input: Record<string, unknown> = {};
    if (values.name !== undefined) input.name = values.name;
    if (values["short-name"] !== undefined) input.shortName = values["short-name"];
    if (values.type !== undefined) input.schoolType = values.type;
    if (values.logo !== undefined && values["clear-logo"]) throw new Error("use either --logo or --clear-logo");
    if (values.logo !== undefined) input.logoUrl = values.logo;
    if (values["clear-logo"]) input.logoUrl = null;
    if (values["reset-colors"] && (values.primary !== undefined || values.accent !== undefined)) throw new Error("use either --reset-colors or --primary / --accent");
    if (values.primary !== undefined) input.primaryColor = values.primary;
    if (values.accent !== undefined) input.accentColor = values.accent;
    if (values["reset-colors"]) { input.primaryColor = null; input.accentColor = null; }
    const brand = await setBrand(input);
    if (brand.created) console.log("This installation had no school record yet: it was created from your input (the school's own texts start empty).");
    console.log("Saved. The website now shows:", JSON.stringify(brand.school));
    return 0;
  }
  if (cmd === "features" && sub === "list") {
    const v = await listFeatures();
    for (const m of v.modules) {
      const set = m.roles.filter((r) => r.hiddenFromMenu || r.disabled).map((r) => `${r.role}:${r.disabled ? "disabled" : "hidden"}`);
      console.log(`${m.key.padEnd(18)} ${m.label.padEnd(28)} ${set.length ? set.join(", ") : "(all available)"}`);
    }
    return 0;
  }
  if (cmd === "features" && sub === "set") {
    const { values } = parseArgs({ args: rest, options: { module: { type: "string" }, role: { type: "string" }, hidden: { type: "string" }, disabled: { type: "string" } } });
    if (!values.module || !values.role) throw new Error("--module and --role are required");
    if (!(FEATURE_ROLES as readonly string[]).includes(values.role)) throw new Error(`--role must be one of ${FEATURE_ROLES.join(", ")}`);
    const r = await setFeature({ moduleKey: values.module, role: values.role as (typeof FEATURE_ROLES)[number], hiddenFromMenu: bool(values.hidden, "hidden"), disabled: bool(values.disabled, "disabled") });
    console.log("Saved:", JSON.stringify(r));
    return 0;
  }
  console.log(USAGE);
  return cmd ? 1 : 0;
}

main(process.argv.slice(2))
  .then((code) => { process.exitCode = code; })
  .catch((e) => { console.error("Failed:", e?.issues ? JSON.stringify(e.issues.map((i: { path: unknown[]; message: string }) => `${i.path.join(".")}: ${i.message}`)) : e?.message ?? e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
