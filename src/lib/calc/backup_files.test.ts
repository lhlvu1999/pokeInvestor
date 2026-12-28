import { describe, expect, it } from "vitest";
import {
  DEFAULT_KEEP,
  describeBackup,
  filesToPrune,
  isBackupFileName,
  parseBackupArgs,
} from "./backup_files";
import { backupFileName } from "./backup";

const HOME = "/Users/ble";
const parse = (argv: string[] = [], env: Record<string, string> = {}) =>
  parseBackupArgs(argv, env, HOME);

describe("isBackupFileName", () => {
  it("matches exactly what the app names its backups", () => {
    expect(isBackupFileName(backupFileName(new Date("2026-11-30T12:00:00Z")))).toBe(true);
    for (const n of [
      "poke-investor-backup-2026-11-30.json.tmp",
      "poke-investor-backup-2026-11-30.JSON",
      "poke-investor-backup-26-11-30.json",
      "notes.txt",
      "../poke-investor-backup-2026-11-30.json",
      "poke-investor-backup-2026-11-30.json/",
      "",
    ]) {
      expect(isBackupFileName(n), n).toBe(false);
    }
  });
});

describe("filesToPrune", () => {
  const f = (d: string) => `poke-investor-backup-${d}.json`;
  it("removes the oldest beyond the newest N", () => {
    const names = [f("2026-11-03"), f("2026-11-01"), f("2026-11-05"), f("2026-11-02"), f("2026-11-04")];
    expect(filesToPrune(names, 3)).toEqual([f("2026-11-01"), f("2026-11-02")]);
  });
  it("removes nothing when there are no more than N", () => {
    expect(filesToPrune([f("2026-11-01"), f("2026-11-02")], 2)).toEqual([]);
    expect(filesToPrune([], 5)).toEqual([]);
  });
  it("never lists a file that is not a backup, however many there are", () => {
    const names = ["notes.txt", "photo.jpg", f("2026-11-01"), "poke-investor-backup-today.json", f("2026-11-02")];
    expect(filesToPrune(names, 1)).toEqual([f("2026-11-01")]);
    expect(filesToPrune(["a", "b", "c"], 1)).toEqual([]);
  });
  it("always keeps at least one", () => {
    expect(filesToPrune([f("2026-11-01"), f("2026-11-02")], 0)).toEqual([f("2026-11-01")]);
    expect(filesToPrune([f("2026-11-01"), f("2026-11-02")], -4)).toEqual([f("2026-11-01")]);
  });
});

describe("parseBackupArgs", () => {
  it("defaults to a folder in the home directory and 30 backups", () => {
    expect(parse()).toEqual({ ok: true, dir: "/Users/ble/PokeInvestorBackups", keep: DEFAULT_KEEP });
  });
  it("takes the folder and count from the command line, both spellings", () => {
    expect(parse(["--dir", "/data/pi", "--keep", "7"])).toEqual({ ok: true, dir: "/data/pi", keep: 7 });
    expect(parse(["--dir=/data/pi", "--keep=7"])).toEqual({ ok: true, dir: "/data/pi", keep: 7 });
  });
  it("falls back to the environment, and the command line wins over it", () => {
    expect(parse([], { BACKUP_DIR: "/env/dir", BACKUP_KEEP: "5" })).toEqual({ ok: true, dir: "/env/dir", keep: 5 });
    expect(parse(["--dir", "/cli"], { BACKUP_DIR: "/env/dir" })).toMatchObject({ dir: "/cli" });
  });
  it("expands ~ and drops trailing slashes", () => {
    expect(parse(["--dir", "~/Backups/pi/"])).toMatchObject({ dir: "/Users/ble/Backups/pi" });
  });
  it("ignores empty environment values", () => {
    expect(parse([], { BACKUP_DIR: "  ", BACKUP_KEEP: "" })).toMatchObject({ keep: DEFAULT_KEEP });
  });
  it("refuses a bad count", () => {
    for (const k of ["0", "-1", "2.5", "abc", "1001"]) {
      expect(parse(["--keep", k]), k).toMatchObject({ ok: false });
    }
  });
  it("refuses a relative folder, the disk root and the home folder itself", () => {
    for (const d of ["backups", "./b", "/", "//", "~", "/Users/ble", "/Users/ble/"]) {
      expect(parse(["--dir", d]), d).toMatchObject({ ok: false });
    }
  });
  it("refuses an unknown option or a missing value", () => {
    expect(parse(["--wipe"])).toMatchObject({ ok: false });
    expect(parse(["--dir"])).toMatchObject({ ok: false });
    expect(parse(["--dir", "--keep", "3"])).toMatchObject({ ok: false });
    expect(parse(["--keep="])).toMatchObject({ ok: false });
  });
});

describe("describeBackup", () => {
  it("lists the parts that have rows, in the backup's own order", () => {
    expect(
      describeBackup({ tables: { transactions: new Array(1234).fill({}), items: [{}, {}], fx_rates: [] } }),
    ).toBe("Items 2, Buys and sells 1,234");
  });
  it("is empty for an empty backup", () => {
    expect(describeBackup({ tables: {} })).toBe("");
  });
});
