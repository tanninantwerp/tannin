'use client';

import { useEffect, useState } from 'react';
import { setDrinkSoldOut, updateMenuItem } from '@tannin/supabase';
import { getDb } from '@/lib/supabase';
import { euro, PageHead, SoldOutButton, StatusDot, type Status } from './ui';

type Kind = 'food' | 'bar' | 'wine';

interface Item {
  kind: Kind;
  id: string;
  name: string;
  detail: string;
  price: number;
  soldOut: boolean;
  last: boolean;
}

const KIND_LABEL: Record<Kind, string> = { food: 'Food', bar: 'Bar', wine: 'Wine' };

/**
 * One search across the food menu, the bar list and the wine list, so
 * "we're out of X" is: type a few letters, tap Sold out. Only items on the
 * menu are searched; everything else is on its own page.
 */
export function FindV2({ initialQuery }: { initialQuery: string }) {
  const [items, setItems] = useState<Item[]>([]);
  const [query, setQuery] = useState(initialQuery);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const db = getDb();
      const [m, d, w] = await Promise.all([
        db.from('menu_items').select('id, name, note, price, sold_out, on_menu'),
        db.from('drinks').select('id, name, note, price, sold_out, on_menu'),
        db.from('wines').select('id, producer, name, country, region, vintage, bottle, available, on_menu, last_bottle'),
      ]);
      const failed = m.error ?? d.error ?? w.error;
      if (failed) setError(failed.message);
      type R = Record<string, unknown>;
      const on = (r: R) => r.on_menu !== false;
      setItems([
        ...((m.data ?? []) as R[]).filter(on).map((r) => ({
          kind: 'food' as const,
          id: String(r.id),
          name: String(r.name),
          detail: String(r.note ?? ''),
          price: Number(r.price),
          soldOut: Boolean(r.sold_out),
          last: false,
        })),
        ...((d.data ?? []) as R[]).filter(on).map((r) => ({
          kind: 'bar' as const,
          id: String(r.id),
          name: String(r.name),
          detail: String(r.note ?? ''),
          price: Number(r.price),
          soldOut: Boolean(r.sold_out),
          last: false,
        })),
        ...((w.data ?? []) as R[]).filter(on).map((r) => ({
          kind: 'wine' as const,
          id: String(r.id),
          name: `${r.producer} - ${r.name}`,
          detail: [r.country, r.region, r.vintage].filter(Boolean).join(' · '),
          price: Number(r.bottle),
          soldOut: r.available === false,
          last: Boolean(r.last_bottle),
        })),
      ]);
      setLoading(false);
    })();
  }, []);

  async function toggle(item: Item) {
    const next = !item.soldOut;
    setItems((p) => p.map((x) => (x.kind === item.kind && x.id === item.id ? { ...x, soldOut: next } : x)));
    try {
      const db = getDb();
      if (item.kind === 'food') await updateMenuItem(db, item.id, { soldOut: next });
      else if (item.kind === 'bar') await setDrinkSoldOut(db, item.id, next);
      else {
        const { error: err } = await db.from('wines').update({ available: !next }).eq('id', item.id);
        if (err) throw err;
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save that.');
      setItems((p) => p.map((x) => (x.kind === item.kind && x.id === item.id ? { ...x, soldOut: !next } : x)));
    }
  }

  const needle = query.trim().toLowerCase();
  const found = needle
    ? items.filter((i) => `${i.name} ${i.detail}`.toLowerCase().includes(needle)).slice(0, 60)
    : items.filter((i) => i.soldOut);
  const statusOf = (i: Item): Status => (i.soldOut ? 'sold' : i.last ? 'last' : 'on');

  return (
    <main className="admin-main">
      <PageHead title="Find an item" intro="Search food, bar and wine at once. Tap Sold out when something runs out." />
      {error && (
        <p role="alert" className="mt-4 rounded-lg border-2 border-[var(--danger)] px-4 py-3 text-[length:var(--fs-body)] text-[var(--danger)]">
          {error}
        </p>
      )}
      <input
        type="search"
        autoFocus
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Type a few letters…"
        aria-label="Search food, bar and wine"
        className="field mt-5 min-h-12 w-full"
      />
      {loading ? (
        <p className="mt-4 text-[length:var(--fs-body)] text-[var(--text-muted)]">Loading…</p>
      ) : (
        <>
          <p className="mt-4 block-title">{needle ? `${found.length} found` : `Sold out now (${found.length})`}</p>
          {found.length > 0 ? (
            <ul className="card mt-2 divide-y divide-[var(--surface-edge)] overflow-hidden">
              {found.map((i) => (
                <li key={`${i.kind}-${i.id}`} className="flex items-center gap-3 px-4 py-2.5">
                  <StatusDot status={statusOf(i)} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[length:var(--fs-emphasis)] font-semibold leading-snug">{i.name}</span>
                    <span className="block truncate text-[length:var(--fs-label)] text-[var(--text-muted)]">
                      {KIND_LABEL[i.kind]}
                      {i.detail ? ` · ${i.detail}` : ''}
                    </span>
                  </span>
                  <span className="shrink-0 font-bold tabular-nums">{euro(i.price)}</span>
                  <SoldOutButton soldOut={i.soldOut} name={i.name} onToggle={() => toggle(i)} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-[length:var(--fs-body)] text-[var(--text-muted)]">
              {needle ? 'Nothing on the menu matches that.' : 'Nothing is sold out right now.'}
            </p>
          )}
        </>
      )}
    </main>
  );
}
