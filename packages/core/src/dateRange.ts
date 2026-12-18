/**
 * Date ranges for closures and events (2026-12-18).
 *
 * Sacha asked that a yearly closure or a three-day holiday be entered once,
 * from one date to another, instead of one day at a time. Closures stay one
 * row per date in the database (hours_exceptions, shop_hours_exceptions), so
 * everything that reads them keeps working; the admin writes one row per day
 * of the range, and the admin list and the website group the days back into
 * runs with these helpers.
 *
 * Dates are plain YYYY-MM-DD strings, counted in UTC so no daylight saving
 * change ever skips or repeats a day.
 */

/** The longest range the admin accepts in one go: a full year. */
export const MAX_RANGE_DAYS = 366;

/** YYYY-MM-DD plus `n` days. */
export function addDaysISO(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Every date from `from` to `to`, both included. An empty or earlier `to`
 * gives just `from`. Stops at MAX_RANGE_DAYS.
 */
export function datesBetween(from: string, to?: string | null): string[] {
  if (!from) return [];
  const end = to && to > from ? to : from;
  const out: string[] = [];
  for (let d = from; d <= end && out.length < MAX_RANGE_DAYS; d = addDaysISO(d, 1)) out.push(d);
  return out;
}

/** How many days from `from` to `to`, both included (1 for one day). */
export function rangeLength(from: string, to?: string | null): number {
  if (!to || to <= from) return 1;
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Math.round(ms / 86_400_000) + 1;
}

/** A run of back-to-back dates that read the same. */
export interface DateRun<T> {
  from: string;
  to: string;
  /** The first day's row: every row in a run reads the same. */
  first: T;
  rows: T[];
}

/**
 * Groups rows with a `date` into runs of back-to-back days that share the
 * same `key` (closed or the same hours, and the same note). Rows are sorted by
 * date first. A single day is a run whose `from` equals `to`.
 */
export function groupDateRuns<T extends { date: string }>(
  rows: readonly T[],
  key: (row: T) => string,
): DateRun<T>[] {
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date));
  const runs: DateRun<T>[] = [];
  for (const row of sorted) {
    const last = runs[runs.length - 1];
    if (last && addDaysISO(last.to, 1) === row.date && key(last.first) === key(row)) {
      last.to = row.date;
      last.rows.push(row);
    } else {
      runs.push({ from: row.date, to: row.date, first: row, rows: [row] });
    }
  }
  return runs;
}

/** The grouping key for an opening-hours exception: same state, hours and note. */
export function hoursExceptionKey(r: {
  closed: boolean;
  opens: string | null;
  closes: string | null;
  note: string | null;
}): string {
  return r.closed ? `closed|${r.note ?? ''}` : `${r.opens}-${r.closes}|${r.note ?? ''}`;
}

/**
 * Is an event still to come (or running today)? An event with an end date
 * counts until its last day; an undated one always counts.
 */
export function eventIsUpcoming(e: { startsOn: string | null; endsOn: string | null }, today: string): boolean {
  if (!e.startsOn) return true;
  return (e.endsOn && e.endsOn > e.startsOn ? e.endsOn : e.startsOn) >= today;
}
