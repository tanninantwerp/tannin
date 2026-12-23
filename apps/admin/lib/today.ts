import type { HoursException, ServiceWindowRow } from '@tannin/supabase';

/**
 * The new home's "today" band (2026-12-23): Ta-nnin's hours for one service
 * day as a strip from 14:00 to 02:00, with the kitchen and afterhours parts
 * and where "now" falls. A service day runs until 06:00 the next morning, so
 * at 00:30 the band still shows the evening that is ending.
 */

export const BAND_START = 14 * 60;
export const BAND_END = 26 * 60;
const DAY_ROLLS_AT = 6 * 60;

export interface TodayBand {
  /** YYYY-MM-DD of the service day. */
  date: string;
  /** "Wednesday 23 December". */
  title: string;
  closed: boolean;
  note: string | null;
  opens: string | null;
  closes: string | null;
  kitchenUntil: string | null;
  /** Minutes since midnight of the service day (past midnight = over 1440). */
  now: number;
  /** One line under the date. */
  line: string;
  open: boolean;
}

function toMin(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** HH:MM to minutes on the band's clock: early-morning times count as after midnight. */
export function bandMinutes(hhmm: string): number {
  const m = toMin(hhmm);
  return m < DAY_ROLLS_AT ? m + 1440 : m;
}

function brussels(at: Date): { date: string; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Brussels',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function niceTime(hhmm: string): string {
  return hhmm === '00:00' ? 'midnight' : hhmm;
}

export function todayBand(
  windows: ServiceWindowRow[],
  exceptions: HoursException[],
  kitchenLastCall: string,
  at: Date = new Date(),
): TodayBand {
  const b = brussels(at);
  const early = b.minutes < DAY_ROLLS_AT;
  const date = early ? addDays(b.date, -1) : b.date;
  const now = early ? b.minutes + 1440 : b.minutes;
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  const title = new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });

  const ex = exceptions.find((e) => e.date === date);
  const w = windows.find((x) => x.weekday === weekday);
  const closed = ex ? ex.closed : !w || w.closed;
  const opens = closed ? null : (ex?.opens ?? w?.opens ?? null);
  const closes = closed ? null : (ex?.closes ?? w?.closes ?? null);
  const note = ex?.note ?? null;

  if (closed || !opens || !closes) {
    return { date, title, closed: true, note, opens: null, closes: null, kitchenUntil: null, now, open: false, line: note ? `Closed today: ${note}.` : 'Closed today.' };
  }

  const o = bandMinutes(opens);
  const c = bandMinutes(closes);
  const k = Math.min(Math.max(bandMinutes(kitchenLastCall), o), c);
  const kitchenUntil = k > o ? kitchenLastCall : null;
  const open = now >= o && now < c;
  let line: string;
  if (now < o) line = `Opens at ${opens}${kitchenUntil ? `, kitchen until ${kitchenUntil}` : ''}.`;
  else if (now >= c) line = 'Closed for tonight.';
  else if (kitchenUntil && now < k) line = `Open now, kitchen until ${kitchenUntil}, then afterhours until ${niceTime(closes)}.`;
  else line = `Open now, afterhours until ${niceTime(closes)}.`;
  if (note) line += ` ${note}.`;
  return { date, title, closed: false, note, opens, closes, kitchenUntil, now, open, line };
}

/** Closures and changed hours in the next days, soonest first, as short phrases. */
export function comingUp(exceptions: HoursException[], fromDate: string, days = 7): { date: string; text: string; closed: boolean }[] {
  const until = addDays(fromDate, days);
  return exceptions
    .filter((e) => e.date > fromDate && e.date <= until)
    .map((e) => {
      const day =
        e.date === addDays(fromDate, 1)
          ? 'tomorrow'
          : new Date(`${e.date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
      const text = e.closed
        ? `Closed ${day}${e.note ? `, ${e.note}` : ''}`
        : `${day[0].toUpperCase()}${day.slice(1)}: ${e.opens} to ${niceTime(e.closes ?? '')}${e.note ? `, ${e.note}` : ''}`;
      return { date: e.date, text, closed: e.closed };
    });
}
