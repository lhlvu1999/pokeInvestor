/** Your own per-coin notes: horizons, review dates and what is due (pure). */

export const HORIZONS = [
  { id: "short", label: "Short term", hint: "up to about 3 months" },
  { id: "mid", label: "Mid term", hint: "3 to 12 months" },
  { id: "long", label: "Long term", hint: "more than a year" },
] as const;

export type Horizon = (typeof HORIZONS)[number]["id"];

export const isHorizon = (v: string): v is Horizon => HORIZONS.some((h) => h.id === v);

export const horizonLabel = (v: string): string => HORIZONS.find((h) => h.id === v)?.label ?? v;

export const NOTE_MAX = 1000;

const DAY = 86_400_000;
const dayNumber = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY);

export type ReviewStatus = { kind: "overdue" | "soon" | "later"; days: number } | null;

/** Whole days from `today` to `reviewOn` (negative when past), and a bucket: overdue, within a week, or later. */
export function reviewStatus(reviewOn: string | null, today: string, soonDays = 7): ReviewStatus {
  if (!reviewOn || Number.isNaN(Date.parse(`${reviewOn}T00:00:00Z`))) return null;
  const days = dayNumber(reviewOn) - dayNumber(today);
  return { kind: days < 0 ? "overdue" : days <= soonDays ? "soon" : "later", days };
}

export function reviewText(s: ReviewStatus): string {
  if (!s) return "No review date";
  if (s.kind === "overdue") return `Review overdue by ${-s.days} day${s.days === -1 ? "" : "s"}`;
  if (s.days === 0) return "Review today";
  return `Review in ${s.days} day${s.days === 1 ? "" : "s"}`;
}

/** Collapse runs of whitespace at the ends and cap the length; empty stays empty. */
export function cleanNote(text: string): string {
  return text.replace(/\r\n/g, "\n").trim().slice(0, NOTE_MAX);
}
