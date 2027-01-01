import { parseArgs } from "node:util";
import { env } from "../config/env";
import { prisma } from "../config/prisma";
import { ActivationError, CentralNotConfigured, activateInstallation, appendEnvFile, envLines, markActivated, runHeartbeat } from "../modules/central/central.service";
import { readCentralStatus } from "../modules/central/centralStatus";

/**
 * The link to MADAR Central, from the server's terminal (run it from the backend folder). Prints no secret except the new private key ONCE at activation.
 *
 *   npm run central -- status
 *   npm run central -- activate --url https://central.example.org --central-key <PUBLIC key from Central> --code MADAR-XXXX-...  [--write-env .env]
 *   npm run central -- sync          report to Central now and apply its settings (asks for the full settings again)
 */
const HELP = `Usage:
  npm run central -- status
  npm run central -- activate --url <Central address> --central-key <Central PUBLIC key> --code <activation code> [--write-env .env] [--force]
  npm run central -- sync`;

async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  const { values } = parseArgs({ args: rest, options: { url: { type: "string" }, "central-key": { type: "string" }, code: { type: "string" }, "write-env": { type: "string" }, force: { type: "boolean" } } });

  if (cmd === "status") {
    console.log(JSON.stringify(await readCentralStatus(), null, 2));
    return 0;
  }

  if (cmd === "activate") {
    const url = values.url ?? process.env.MADAR_CENTRAL_URL, key = values["central-key"] ?? process.env.MADAR_CENTRAL_PUBLIC_KEY;
    if (!url || !key || !values.code) throw new Error("--url, --central-key and --code are required (the Central public key can be copied from Central: npm run connect:keys)");
    if (env.central && !values.force) throw new Error("This installation already has a Central connection configured in .env. Remove the three MADAR_* lines (and reset the connection in Central) before activating again, or use --force.");
    const r = await activateInstallation({ centralUrl: url, centralPublicKey: key, code: values.code });
    const lines = envLines(r, { centralUrl: url, centralPublicKey: key });
    console.log("Activated. Central accepted this installation and its answer is signed by the Central key you gave.");
    console.log(`  installation id        : ${r.installationId}`);
    console.log(`  Central key fingerprint: ${r.centralFingerprint}`);
    console.log(`  this installation's key: ${r.installationFingerprint}`);
    if (values["write-env"]) {
      const w = appendEnvFile(values["write-env"], lines);
      console.log(w === "written" ? `\nThe three lines were added to ${values["write-env"]}.` : `\n${values["write-env"]} already has MADAR_* connection lines: NOT changed. Add these lines yourself:`);
      if (w !== "written") console.log(lines.join("\n"));
    } else {
      console.log("\nAdd these three lines to backend/.env NOW (the private key is shown only this once and is stored nowhere else; keep it secret):\n");
      console.log(lines.join("\n"));
    }
    await markActivated();
    console.log("\nThen restart the server. It will report to Central every few minutes and apply the school's settings.");
    return 0;
  }

  if (cmd === "sync") {
    const o = await runHeartbeat({ forceConfig: true });
    console.log(JSON.stringify(o, null, 2));
    return o.ok ? 0 : 1;
  }

  console.log(HELP);
  return cmd ? 2 : 0;
}

main(process.argv.slice(2))
  .then((code) => { process.exitCode = code; })
  .catch((e) => {
    if (e instanceof ActivationError) console.error(`Activation failed [${e.code}]: ${e.message}`);
    else if (e instanceof CentralNotConfigured) console.error(`Not connected: ${e.message}`);
    else console.error("Failed:", e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
