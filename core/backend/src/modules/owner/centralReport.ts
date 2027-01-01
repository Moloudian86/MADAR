/**
 * The ONLY facts an installation is allowed to tell MADAR Central (sent with every signed heartbeat since Task 5; see modules/central).
 * It is an allow-list: a fixed set of technical keys. Nothing about students, parents, teachers, grades, attendance, homework, accounts,
 * passwords or the content of the school's database can be added here by accident (a test checks the exact key list).
 * `npm run owner -- info --json` prints the same report on the server, so the owner can always see exactly what leaves the installation.
 */
export interface InstallationReport {
  installationId: string;
  product: { name: string; version: string };
  /** name of the newest applied database migration (tells Central which database structure this school has) */
  schemaVersion: string | null;
  /** how many parts of the product the owner has hidden or disabled for some role (a number, not who or what) */
  featureOverrides: number;
}

export const INSTALLATION_REPORT_KEYS = ["installationId", "product", "schemaVersion", "featureOverrides"] as const;

export function buildInstallationReport(input: { installationId: string; productName: string; productVersion: string; schemaVersion: string | null; featureOverrides: number }): InstallationReport {
  return {
    installationId: input.installationId,
    product: { name: input.productName, version: input.productVersion },
    schemaVersion: input.schemaVersion,
    featureOverrides: input.featureOverrides,
  };
}
