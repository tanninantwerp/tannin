'use client';

import { useCallback, useEffect, useState } from 'react';
import { fetchHoursExceptions, removeHoursExceptions, setHoursExceptions } from '@tannin/supabase';
import type { HoursException, HoursPlace } from '@tannin/supabase';
import { MAX_RANGE_DAYS, datesBetween, groupDateRuns, hoursExceptionKey, rangeLength, toISODate } from '@tannin/core';
import { getDb } from '@/lib/supabase';

/**
 * Exceptional opening hours, shown on the website.
 *
 * Two kinds, one row per date: the door is shut all day (Christmas), or it opens
 * for a one-off window (closing at 23:00 for an event). A holiday or a yearly
 * closure is entered once with From and Until (2026-12-18): the save writes one
 * row per day, and the list below groups back-to-back days that read the same
 * into one line, removed together. Nothing here touches
 * bookings - Ta-nnin books through Zenchef; this only changes what the site's
 * hours block says. The regular week lives in the editor below it.
 *
 * `place="shop"` keeps CE-LLAR's closures (migration 0073), shown on the CE-LLAR page.
 */
export function HoursExceptions({ place = 'bar' }: { place?: HoursPlace }) {
  const shop = place === 'shop';
  const [rows, setRows] = useState<HoursException[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [date, setDate] = useState('');
  const [until, setUntil] = useState('');
  const [closedAllDay, setClosedAllDay] = useState(true);
  const [opens, setOpens] = useState(shop ? '15:00' : '17:00');
  const [closes, setCloses] = useState(shop ? '19:00' : '23:00');
  const [note, setNote] = useState('');

  const todayISO = toISODate(new Date());

  const load = useCallback(async () => {
    setError(null);
    try {
      setRows(await fetchHoursExceptions(getDb(), todayISO, place));
    } catch {
      // No exceptions yet reads the same as an empty list - don't put a scary
      // banner over an empty panel. A real failure surfaces when you try to save.
      setRows([]);
    }
  }, [todayISO, place]);

  useEffect(() => {
    load();
  }, [load]);

  // Until is optional: empty, or the same day, is a single day.
  const days = date ? rangeLength(date, until) : 0;
  const tooLong = days > MAX_RANGE_DAYS;
  const badUntil = Boolean(date && until && until < date);
  const dates = date && !badUntil && !tooLong ? datesBetween(date, until) : [];
  const taken = rows ? dates.filter((d) => rows.some((r) => r.date === d)).length : 0;

  function pickFrom(value: string) {
    setDate(value);
    // Moving From past Until would leave an empty range: clear Until.
    if (until && value && until < value) setUntil('');
  }

  async function add() {
    if (dates.length === 0) return;
    if (!closedAllDay && (!opens || !closes)) return;
    setBusy(true);
    setError(null);
    try {
      await setHoursExceptions(getDb(), dates, {
        closed: closedAllDay,
        opens: closedAllDay ? null : opens,
        closes: closedAllDay ? null : closes,
        note: note.trim() || null,
      }, place);
      setDate('');
      setUntil('');
      setNote('');
      setClosedAllDay(true);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save that.');
    }
    setBusy(false);
  }

  async function remove(ds: string[]) {
    const what = ds.length > 1 ? `these ${ds.length} days` : 'this day';
    if (!confirm(`Remove ${what} from the closed days and one-off hours? The website goes back to the regular week for ${ds.length > 1 ? 'them' : 'it'}.`)) return;
    setError(null);
    try {
      await removeHoursExceptions(getDb(), ds, place);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not remove that.');
    }
  }

  const fmt = (d: string) =>
    new Intl.DateTimeFormat('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(new Date(`${d}T00:00:00`));

  return (
    <section>
      {error && <p className="mt-4 text-[length:var(--fs-body)] text-[var(--danger)]">{error}</p>}

      <div className="card mt-6 p-4">
        <p className="mb-3 text-sm font-medium">
          {shop ? 'CE-LLAR: closed days and one-off hours' : 'Ta-nnin: closed days and one-off hours'}
        </p>
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex flex-col gap-1 text-[length:var(--fs-label)] text-[var(--text-muted)]">
              From
              <input
                type="date"
                min={todayISO}
                value={date}
                onChange={(e) => pickFrom(e.target.value)}
                aria-label="From"
                className="field min-h-11 w-auto"
              />
            </label>
            <label className="flex flex-col gap-1 text-[length:var(--fs-label)] text-[var(--text-muted)]">
              Until (optional)
              <input
                type="date"
                min={date || todayISO}
                value={until}
                onChange={(e) => setUntil(e.target.value)}
                aria-label="Until, optional"
                className="field min-h-11 w-auto"
              />
            </label>
          </div>
          {days > 1 && !badUntil && !tooLong && (
            <p className="text-sm text-[var(--text-muted)]">
              {days} days, {fmt(date)} to {fmt(until)}.
              {taken > 0 ? ` Replaces what is already set for ${taken === 1 ? '1 of them' : `${taken} of them`}.` : ''}
            </p>
          )}
          {days === 1 && taken > 0 && (
            <p className="text-sm text-[var(--text-muted)]">Replaces what is already set for that day.</p>
          )}
          {badUntil && <p className="text-sm text-[var(--danger)]">Until is before From.</p>}
          {tooLong && <p className="text-sm text-[var(--danger)]">At most a year in one go.</p>}
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-sm">
              <input
                type="checkbox"
                checked={closedAllDay}
                onChange={(e) => setClosedAllDay(e.target.checked)}
              />
              Closed all day
            </label>
            {!closedAllDay && (
              <>
                <input
                  type="time"
                  step={900}
                  value={opens}
                  onChange={(e) => setOpens(e.target.value)}
                  aria-label="Opens"
                  className="field min-h-11 w-auto"
                />
                <span className="text-[var(--text-muted)]">–</span>
                <input
                  type="time"
                  step={900}
                  value={closes}
                  onChange={(e) => setCloses(e.target.value)}
                  aria-label="Closes"
                  className="field min-h-11 w-auto"
                />
              </>
            )}
          </div>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Shown on the site - Christmas, Private event…"
            aria-label="Note shown on the website"
            className="field min-h-11"
          />
          <div>
            <button onClick={add} disabled={busy || dates.length === 0} className="btn btn-primary min-h-11">
              {busy ? 'Saving…' : dates.length > 1 ? `Add ${dates.length} days` : 'Add exception'}
            </button>
          </div>
        </div>

        {rows === null ? (
          <p className="mt-4 text-sm text-[var(--text-muted)]">One moment…</p>
        ) : rows.length === 0 ? (
          <p className="mt-4 text-sm text-[var(--text-muted)]">No exceptions coming up.</p>
        ) : (
          <ul className="mt-5 flex flex-col gap-2 border-t border-[var(--surface-edge)] pt-4">
            {groupDateRuns(rows, hoursExceptionKey).map((run) => {
              const r = run.first;
              const many = run.rows.length > 1;
              return (
                <li key={run.from} className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[0.85rem]">
                    <span className="tabular-nums">
                      {many ? `${fmt(run.from)} to ${fmt(run.to)}` : fmt(run.from)}
                    </span>
                    {many ? <span className="text-[var(--text-muted)]"> ({run.rows.length} days)</span> : null} -{' '}
                    {r.closed ? 'Closed' : `${r.opens} – ${r.closes}`}
                    {r.note ? <span className="text-[var(--text-muted)]"> · {r.note}</span> : null}
                  </span>
                  <button onClick={() => remove(run.rows.map((x) => x.date))} className="btn btn-quiet min-h-11">
                    {many ? 'Remove all' : 'Remove'}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
