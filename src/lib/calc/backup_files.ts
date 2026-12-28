/**
 * The rules behind `npm run backup` (pure: no files, no database).
 *
 * The script writes the same backup file the Settings page downloads, one per day, into a
 * folder that is not inside the project, and keeps the newest few. These are the parts
 * that decide where it writes and what it may delete.
 */

import { BACKUP_TABLES, type Backup } from "./backup";

export const DEFAULT_KEEP = 30;
export const MAX_KEEP = 1000;
/** Where backups go when nothing says otherwise: your home folder, outside the project. */
export const DEFAULT_DIR_NAME = "PokeInvestorBackups";

/** The names `backupFileName` makes. Only these are ever listed or removed. */
const BACKUP_FILE = /^poke-investor-backup-\d{4}-\d{2}-\d{2}\.json$/;

export function isBackupFileName(name: string): boolean {
  return BACKUP_FILE.test(name);
}

/**
 * Which backup files to delete so only the newest `keep` remain. Names that are not
 * backup files are never in the result (a folder may hold anything else). The date is in
 * the name, so name order is date order.
 */
export function filesToPrune(names: ReadonlyArray<string>, keep: number): string[] {
  const backups = names.filter(isBackupFileName).sort();
  const n = Math.max(1, Math.floor(keep));
  return backups.length <= n ? [] : backups.slice(0, backups.length - n);
}

export type BackupArgs =
  | { ok: true; dir: string; keep: number }
  | { ok: false; error: string };

const HELP =
  "Usage: npm run backup [-- --dir <folder>] [--keep <number>]  (or BACKUP_DIR, BACKUP_KEEP)";

/**
 * The folder and how many to keep, from the command line (`--dir`, `--keep`), then the
 * environment (`BACKUP_DIR`, `BACKUP_KEEP`), then the defaults. A leading `~` is the home folder.
 */
export function parseBackupArgs(
  argv: ReadonlyArray<string>,
  env: Record<string, string | undefined>,
  home: string,
): BackupArgs {
  let dir: string | undefined;
  let keepRaw: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const eq = a.indexOf("=");
    const [flag, inline] = eq > 0 ? [a.slice(0, eq), a.slice(eq + 1)] : [a, undefined];
    if (flag === "--dir" || flag === "--keep") {
      const value = inline ?? argv[++i];
      if (value === undefined || value === "" || value.startsWith("--")) {
        return { ok: false, error: `${flag} needs a value. ${HELP}` };
      }
      if (flag === "--dir") dir = value;
      else keepRaw = value;
    } else {
      return { ok: false, error: `Unknown option "${a}". ${HELP}` };
    }
  }
  dir = dir ?? (env.BACKUP_DIR?.trim() || undefined);
  keepRaw = keepRaw ?? (env.BACKUP_KEEP?.trim() || undefined);

  const keep = keepRaw === undefined ? DEFAULT_KEEP : Number(keepRaw);
  if (!Number.isInteger(keep) || keep < 1 || keep > MAX_KEEP) {
    return { ok: false, error: `--keep must be a whole number from 1 to ${MAX_KEEP}. ${HELP}` };
  }

  const h = home.replace(/\/+$/, "");
  const chosen = dir ?? `${h}/${DEFAULT_DIR_NAME}`;
  const expanded =
    chosen === "~" ? h : chosen.startsWith("~/") ? `${h}/${chosen.slice(2)}` : chosen;
  if (!expanded.startsWith("/")) {
    return { ok: false, error: `The backup folder must be a full path (or start with ~). ${HELP}` };
  }
  const clean = expanded.replace(/\/+$/, "");
  // Never the root of the disk or the home folder itself: a mistyped path should not
  // put (and later prune) files there.
  if (clean === "" || clean === h) {
    return { ok: false, error: `Pick a folder of its own for backups, not "${expanded}". ${HELP}` };
  }
  return { ok: true, dir: clean, keep };
}

/** "items 171, transactions 568, ...": what a backup holds, for the line the script prints. */
export function describeBackup(backup: Pick<Backup, "tables">): string {
  return BACKUP_TABLES.map((t) => [t.label, backup.tables[t.name]?.length ?? 0] as const)
    .filter(([, n]) => n > 0)
    .map(([label, n]) => `${label} ${n.toLocaleString("en-US")}`)
    .join(", ");
}
