/**
 * Writes a backup of your data to a folder, so it is on disk and not only in the database.
 *
 *   npm run backup                              (to ~/PokeInvestorBackups, newest 30 kept)
 *   npm run backup -- --dir ~/Backups/pi --keep 14
 *   BACKUP_DIR=/Volumes/Disk/pi npm run backup  (or BACKUP_KEEP)
 *
 * It is the same file the Settings page downloads (see src/lib/calc/backup.ts for what is
 * in it) and restores the same way, there. One file per day: running it twice in a day
 * replaces that day's file. The file is checked by reading it back before it is kept, and
 * only then does the dashboard's "last backup" move. Only files named like its own
 * (poke-investor-backup-YYYY-MM-DD.json) are ever removed, and only the oldest beyond
 * the number to keep.
 *
 * To run it every day, see "Backups" in the README.
 */
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { backupFileName, validateBackup } from "../src/lib/calc/backup";
import { describeBackup, filesToPrune, parseBackupArgs } from "../src/lib/calc/backup_files";

async function main() {
  const args = parseBackupArgs(process.argv.slice(2), process.env, homedir());
  if (!args.ok) {
    console.error(args.error);
    process.exit(2);
  }
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is not set (it is read from .env).");
    process.exit(1);
  }

  // Imported here, not at the top: the database client reads its settings when loaded.
  const { exportBackup, markBackupDone } = await import("../src/lib/server/backup");
  const { pgClient } = await import("../src/db/client");

  try {
    const now = new Date();
    const backup = await exportBackup(now, { stamp: false });

    // Only people who can read your home folder can read your numbers.
    mkdirSync(args.dir, { recursive: true, mode: 0o700 });
    const file = join(args.dir, backupFileName(now));
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, JSON.stringify(backup), { mode: 0o600 });
    chmodSync(tmp, 0o600);

    // Read it back with the same checks a restore uses before trusting it.
    const check = validateBackup(JSON.parse(readFileSync(tmp, "utf8")));
    if (!check.ok) {
      unlinkSync(tmp);
      throw new Error(`The file written could not be read back: ${check.error}`);
    }
    renameSync(tmp, file);
    await markBackupDone(now);

    const removed = filesToPrune(readdirSync(args.dir), args.keep);
    for (const name of removed) unlinkSync(join(args.dir, name));

    const kb = Math.round(statSync(file).size / 1024);
    console.log(`Backed up to ${file} (${kb.toLocaleString("en-US")} KB)`);
    console.log(describeBackup(backup));
    if (removed.length > 0) console.log(`Removed ${removed.length} older backup(s); keeping the newest ${args.keep}.`);
  } finally {
    await pgClient.end({ timeout: 5 });
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
