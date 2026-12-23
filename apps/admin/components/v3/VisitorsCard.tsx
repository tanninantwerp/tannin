'use client';

import { useEffect, useState } from 'react';
import { getDb } from '@/lib/supabase';

type Counts = { today: number; yesterday: number; week: number; month: number; days: { day: string; visitors: number }[] };

/**
 * Unique visitors on ta-nnin.be (Sacha, 2026-12-08, same as 58 diamonds; at the foot of the home since 2026-12-09):
 * different people, so someone who opens ten pages or comes back the same day
 * counts once. Written by the website's middleware (apps/web/lib/visitors.ts),
 * read through visitor_counts() (migration 0069), which only the Logs logins
 * may call. V2Gate shows this card to those logins only.
 */
export function VisitorsCard() {
  const [counts, setCounts] = useState<Counts | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    getDb()
      .rpc('visitor_counts')
      .then(
        ({ data, error }) => (error ? setFailed(true) : setCounts(data as Counts)),
        () => setFailed(true),
      );
  }, []);

  // The last 30 days, oldest first, with 0 for days nobody came.
  const byDay = new Map((counts?.days ?? []).map((d) => [d.day, d.visitors]));
  const days = Array.from({ length: 30 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - 29 + i);
    const key = d.toLocaleDateString('en-CA', { timeZone: 'Europe/Brussels' });
    return { key, label: d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), visitors: byDay.get(key) ?? 0 };
  });
  const max = Math.max(1, ...days.map((d) => d.visitors));

  return (
    <section className="card mt-4 px-4 py-3" aria-label="Website visitors">
      <h2 className="block-title">Website visitors</h2>
      {failed ? (
        <p className="mt-2 text-[length:var(--fs-body)] text-[var(--text-muted)]">The visitor counter is not set up yet.</p>
      ) : !counts ? (
        <p className="mt-2 text-[length:var(--fs-body)] text-[var(--text-muted)]">Loading…</p>
      ) : (
        <>
          <div className="mt-2 grid grid-cols-4 gap-3">
            {(
              [
                ['Today', counts.today],
                ['Yesterday', counts.yesterday],
                ['7 days', counts.week],
                ['30 days', counts.month],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <p className="text-[length:var(--fs-label)] text-[var(--text-muted)]">{label}</p>
                <p className="text-[1.3rem] font-bold leading-tight tabular-nums sm:text-[1.6rem]">{value.toLocaleString('nl-BE')}</p>
              </div>
            ))}
          </div>
          <div className="mt-3 flex h-12 items-end gap-[2px]" aria-label="Visitors per day, last 30 days">
            {days.map((d) => (
              <div
                key={d.key}
                title={`${d.label}: ${d.visitors}`}
                className="flex-1 rounded-t-[2px] bg-[var(--st-on)] opacity-80"
                style={{ height: `${Math.max(3, (d.visitors / max) * 100)}%` }}
              />
            ))}
          </div>
          <p className="mt-2 text-[length:var(--fs-label)] text-[var(--text-muted)]">
            Different people on ta-nnin.be, each counted once per period. Bots left out, no IP addresses stored.
          </p>
        </>
      )}
    </section>
  );
}
