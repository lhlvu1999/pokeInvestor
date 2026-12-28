/**
 * The date range on the History page: from one calendar day to another, both included, by the day
 * as the viewer's own calendar shows it (the page prints dates in the browser's time zone, so a
 * range follows the dates on screen). Pure: no database.
 */

/** A day written "YYYY-MM-DD" that is a real calendar day. */
export function isDayKey(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/** The calendar day of a moment in the viewer's time zone, "YYYY-MM-DD". */
export function localDayOf(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * Whether a moment falls on a day from `from` to `to` inclusive; an end that is null or not a day
 * is open. A range given the wrong way round (from after to) holds nothing.
 */
export function inDayRange(
  iso: string,
  from: string | null,
  to: string | null,
): boolean {
  const day = localDayOf(iso);
  if (isDayKey(from) && day < from) return false;
  if (isDayKey(to) && day > to) return false;
  return true;
}
