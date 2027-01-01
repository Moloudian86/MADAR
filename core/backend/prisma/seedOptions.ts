/**
 * Command-line options of the SAMPLE seed (prisma/seed.ts). Pure logic, no database.
 *
 *   (no option)  sample CONTENT only: sample school text, news, events, gallery, public teacher profiles. NO login account is created.
 *   --demo       additionally creates the DEMO LOGIN ACCOUNTS (teacher, parent, student) with the fixed passwords of prisma/demoAccounts.ts
 *                and the demo class / students / grades they belong to. For development and tests ONLY: allowed only when NODE_ENV is exactly
 *                "development" or "test"; when it is empty, unset or anything else (production, staging ...) --demo is refused and nothing is created.
 *
 * A real new school does not use the seed at all: it uses  npm run init:school  (see src/scripts/initSchool.ts).
 */
/** The ONLY values of NODE_ENV (exact, case-sensitive) for which --demo is allowed. */
export const DEMO_ALLOWED_ENVS = ["development", "test"] as const;

export interface SeedOptions { demo: boolean; error?: string }

export function parseSeedOptions(argv: readonly string[], nodeEnv?: string): SeedOptions {
  let demo = false;
  for (const arg of argv) {
    if (arg === "--demo") demo = true;
    else return { demo: false, error: `Unknown option "${arg}". The only option is --demo (creates demo login accounts with fixed passwords; development only).` };
  }
  if (demo && !DEMO_ALLOWED_ENVS.includes(nodeEnv as (typeof DEMO_ALLOWED_ENVS)[number])) {
    const seen = nodeEnv === undefined || nodeEnv === "" ? "NODE_ENV is empty or not set" : `NODE_ENV is "${nodeEnv}"`;
    return { demo: false, error: `REFUSED: --demo creates accounts with fixed, publicly known passwords, so it only runs when NODE_ENV is exactly "development" or "test", but ${seen}. Nothing was created. On a development / test database set NODE_ENV=development (backend/.env.example has it); never use --demo on a real school.` };
  }
  return { demo };
}
