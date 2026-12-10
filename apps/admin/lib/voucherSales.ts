/**
 * Helpers for the daily gift voucher sales email (api/cron/voucher-sales).
 * Kept apart from the route so they can be tested without a database.
 */

/** `2026-12-09` plus `n` days, as a calendar date (no time zone involved). */
export function isoAddDays(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Today in Antwerp. */
export function antwerpDate(at: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Brussels',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

/**
 * A wide UTC window that surely holds the whole Antwerp day (Antwerp is UTC+1
 * or UTC+2). The rows are then kept by their Antwerp date, so the edges are
 * exact whatever the season.
 */
export function utcWindow(day: string): { from: string; to: string } {
  return { from: `${isoAddDays(day, -1)}T12:00:00Z`, to: `${isoAddDays(day, 1)}T12:00:00Z` };
}

/** `VOUCHER_REPORT_TO`: addresses separated by commas, spaces or semicolons. */
export function reportRecipients(raw: string | undefined): string[] {
  return Array.from(
    new Set(
      (raw ?? '')
        .split(/[\s,;]+/)
        .map((s) => s.trim().toLowerCase())
        .filter((s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s)),
    ),
  );
}

/** A `?date=` the caller asked for, or yesterday in Antwerp. */
export function reportDay(param: string | null, now: Date): string | null {
  if (param == null || param === '') return isoAddDays(antwerpDate(now), -1);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(param)) return null;
  return param;
}
