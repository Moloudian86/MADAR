/**
 * Safety net for FUTURE database migrations (an installed school must be updatable without losing or rewriting its data).
 * A migration newer than the baseline may only ADD things (tables, nullable / defaulted columns, indexes) and may fill NEW columns.
 * Anything that drops, truncates, deletes, renames or changes the type of existing structure is reported, unless the file contains
 * a line  `-- allow-destructive: <reason>`  (a deliberate, reviewed exception that must be explained in the release notes).
 */
export interface LintFinding { line: number; rule: string; text: string }

const RULES: { rule: string; re: RegExp }[] = [
  { rule: "DROP of existing structure", re: /\bDROP\s+(TABLE|COLUMN|INDEX|KEY|FOREIGN\s+KEY|PRIMARY\s+KEY|VIEW|DATABASE|SCHEMA|CONSTRAINT)\b/i },
  { rule: "TRUNCATE", re: /\bTRUNCATE\b/i },
  { rule: "DELETE of rows", re: /\bDELETE\s+FROM\b/i },
  { rule: "RENAME", re: /\bRENAME\b/i },
  { rule: "MODIFY / CHANGE of an existing column", re: /\b(MODIFY|CHANGE)\s+(COLUMN\s+)?`?\w/i },
];

export function hasDestructiveAllowance(sql: string): boolean {
  return /^[ \t]*--[ \t]*allow-destructive[ \t]*:[ \t]*\S+/im.test(sql);
}

export function scanMigrationSql(sql: string): LintFinding[] {
  const out: LintFinding[] = [];
  sql.split(/\r?\n/).forEach((raw, i) => {
    const text = raw.replace(/--.*$/, "").trim(); // comments are not SQL
    if (!text) return;
    for (const { rule, re } of RULES) if (re.test(text)) out.push({ line: i + 1, rule, text: raw.trim().slice(0, 120) });
  });
  return out;
}

/** Folder names look like 20261220090000_what_it_does */
export const MIGRATION_NAME = /^\d{14}_[a-z0-9_]+$/;
/** Migrations up to this one were written before the rule existed and are already installed: they are not re-judged. */
export const MIGRATION_BASELINE = "20261220090000_installation_identity";
