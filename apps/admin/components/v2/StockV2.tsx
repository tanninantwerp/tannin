'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { getDb } from '@/lib/supabase';
import {
  LOW_STOCK,
  loadStockWines,
  REASON_LABEL,
  stockError,
  useInventoryUser,
  when,
  wineLabel,
  type Movement,
  type StockWine,
} from '@/lib/stock';
import Link from 'next/link';
import { unlockBeep } from '@/components/BarcodeScanner';
import { CameraIcon } from '@/components/BarcodeField';
import { PageHead, SavedTick, useSaved } from './ui';

type Filter = 'all' | 'uncounted' | 'low';

/**
 * Stock (Sacha, 2026-12-06): every wine on the menu with its bottle count,
 * typed in after counting the shelf, plus bottles in for a delivery, and the
 * last changes. Only the inventory login (migration 0066) gets past the gate.
 */
export function StockV2() {
  const allowed = useInventoryUser();
  const [checked, setChecked] = useState(false);
  const [wines, setWines] = useState<StockWine[]>([]);
  const [moves, setMoves] = useState<Movement[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sections, setSections] = useState<{ id: string; title: string }[]>([]);
  const [section, setSection] = useState('');
  const [saved, flash] = useSaved();

  const load = useCallback(async () => {
    const [{ wines: list, error: err }, m, sec] = await Promise.all([
      loadStockWines(),
      getDb().from('stock_movements').select('*').order('created_at', { ascending: false }).limit(30),
      getDb().from('wine_sections').select('id, title').order('position'),
    ]);
    setSections((sec.data ?? []) as { id: string; title: string }[]);
    setWines(list.filter((w) => w.on_menu !== false || w.quantity != null));
    setMoves((m.data ?? []) as Movement[]);
    setError(err ?? m.error?.message ?? null);
    setChecked(true);
  }, []);

  useEffect(() => {
    // Wait a moment for the access check; a refused read would only show an error.
    const t = setTimeout(() => setChecked(true), 1500);
    if (allowed) void load();
    return () => clearTimeout(t);
  }, [allowed, load]);

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return wines
      .filter((w) => (filter === 'uncounted' ? w.quantity == null : filter === 'low' ? w.quantity != null && w.quantity <= LOW_STOCK : true))
      .filter((w) => !section || (section === 'none' ? !w.section_id : w.section_id === section))
      .filter((w) => !needle || `${wineLabel(w)} ${w.vintage ?? ''} ${w.region ?? ''} ${w.country ?? ''}`.toLowerCase().includes(needle))
      .sort((a, b) => wineLabel(a).localeCompare(wineLabel(b)));
  }, [wines, query, filter, section]);

  async function setCount(w: StockWine, raw: string) {
    const v = raw.trim();
    if (v === '' || Number(v) === w.quantity) return;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0) return setError('A count is a whole number, 0 or more.');
    setError(null);
    const { error: err } = await getDb().rpc('stock_count', { p_wine: w.id, p_quantity: n });
    if (err) setError(stockError(err.message));
    else flash();
    void load();
  }

  async function delivery(w: StockWine, raw: string) {
    const n = Number(raw.trim());
    if (!Number.isInteger(n) || n <= 0) return setError('Bottles in is a whole number above 0.');
    setError(null);
    const { error: err } = await getDb().rpc('stock_move', { p_wine: w.id, p_change: n, p_reason: 'delivery' });
    if (err) setError(stockError(err.message));
    else flash();
    void load();
  }

  if (!allowed) {
    return (
      <main className="admin-main">
        <PageHead title="Stock" />
        <p className="mt-4 text-[length:var(--fs-body)] text-[var(--text-muted)]">{checked ? 'Stock is not open to this login yet.' : 'Loading…'}</p>
      </main>
    );
  }

  const counted = wines.filter((w) => w.quantity != null).length;
  const bottles = wines.reduce((sum, w) => sum + (w.quantity ?? 0), 0);

  return (
    <main className="admin-main">
      <PageHead
        title="Stock"
        intro={`${counted} of ${wines.length} wines counted · ${bottles} bottles`}
        more={
          <>
            Type the count after counting the shelf; it saves when you leave the field. <b>Bottles in</b> adds a delivery on top.
            Selling from the home page takes bottles off. At 0 a wine goes to Sold out by itself, and bottles in puts it back.
            Last bottle stays a button on Wine. Glasses poured are not counted.
          </>
        }
      />
      {error && (
        <p role="alert" className="mt-4 rounded-lg border-2 border-[var(--danger)] px-4 py-3 text-[length:var(--fs-body)] text-[var(--danger)]">
          {error}
        </p>
      )}

      <Link href="/v2/stock/scan" onClick={unlockBeep} className="btn btn-primary mt-5 flex min-h-14 w-full items-center justify-center gap-2 text-[length:var(--fs-emphasis)] font-semibold sm:w-auto sm:px-6">
        <CameraIcon /> Scan bottles
      </Link>

      <div className="mt-4 flex flex-wrap gap-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search a wine…"
          aria-label="Search the stock list"
          className="field min-h-12 min-w-56 flex-1"
        />
        <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)} aria-label="Which wines" className="field min-h-12">
          <option value="all">All wines</option>
          <option value="uncounted">Not counted yet</option>
          <option value="low">Running low ({LOW_STOCK} or fewer)</option>
        </select>
        <select value={section} onChange={(e) => setSection(e.target.value)} aria-label="Wine list section" className="field min-h-12">
          <option value="">All sections</option>
          {sections.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
          {wines.some((w) => !w.section_id) && <option value="none">No section</option>}
        </select>
      </div>

      <div className="mt-4 flex items-center justify-between">
        <h2 className="block-title">{shown.length} wines</h2>
        <SavedTick shown={saved} />
      </div>
      <ul className="card mt-2 divide-y divide-[var(--surface-edge)] overflow-hidden">
        {shown.map((w) => (
          <StockRow key={`${w.id}-${w.quantity}`} wine={w} onCount={setCount} onDelivery={delivery} />
        ))}
        {shown.length === 0 && <li className="px-4 py-3 text-[var(--text-muted)]">No wine matches.</li>}
      </ul>

      <h2 className="block-title mt-8">Last changes</h2>
      {moves.length === 0 ? (
        <p className="mt-2 text-[length:var(--fs-body)] text-[var(--text-muted)]">Nothing yet.</p>
      ) : (
        <ul className="card mt-2 divide-y divide-[var(--surface-edge)] overflow-hidden">
          {moves.map((m) => (
            <li key={m.id} className="flex items-center gap-3 px-4 py-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{m.wine_label}</span>
                <span className="block text-[length:var(--fs-label)] text-[var(--text-muted)]">
                  {REASON_LABEL[m.reason]}
                  {m.source === 'lightspeed' ? ' (Lightspeed)' : ''} · {when(m.created_at)}
                  {m.created_by_name ? ` · ${m.created_by_name}` : ''}
                </span>
              </span>
              <span className="shrink-0 text-right tabular-nums">
                <span className={`block font-bold ${m.change < 0 ? 'text-[var(--danger)]' : ''}`}>
                  {m.change > 0 ? `+${m.change}` : m.change}
                </span>
                <span className="block text-[length:var(--fs-label)] text-[var(--text-muted)]">now {m.quantity_after}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

function StockRow({
  wine,
  onCount,
  onDelivery,
}: {
  wine: StockWine;
  onCount: (w: StockWine, raw: string) => void;
  onDelivery: (w: StockWine, raw: string) => void;
}) {
  const [inn, setInn] = useState('');
  const q = wine.quantity;
  const dot = q == null ? '' : q === 0 ? 'is-sold' : q <= LOW_STOCK ? 'is-last' : '';
  const status = q == null ? 'Not counted' : q === 0 ? 'Sold out' : q === 1 ? '1 bottle' : `${q} bottles`;
  const tone = q == null ? 'text-[var(--text-muted)] font-normal' : q === 0 ? 'text-[var(--danger)]' : '';
  return (
    <li className="px-4 py-3">
      {/* Name on its own full-width line, so a phone never squeezes it into one word a line. */}
      <div className="flex items-start gap-3">
        <span
          className={`st-dot mt-1.5 shrink-0 ${dot}`}
          style={q == null ? { background: 'transparent', border: '2px solid var(--st-off)' } : undefined}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold leading-snug">{wineLabel(wine)}</span>
          <span className="block text-[length:var(--fs-label)] text-[var(--text-muted)]">
            {[wine.vintage, wine.region, wine.country].filter(Boolean).join(' · ')}
            {wine.on_menu === false ? ' · off the menu' : !wine.available && q !== 0 ? ' · sold out' : ''}
          </span>
        </span>
        <span className={`shrink-0 font-semibold tabular-nums ${tone}`}>{status}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2 pl-6">
        <label className="flex items-center gap-2">
          <span className="text-[length:var(--fs-label)] text-[var(--text-muted)]">In stock</span>
          <input
            defaultValue={q ?? ''}
            placeholder="?"
            inputMode="numeric"
            onBlur={(e) => onCount(wine, e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            aria-label={`Bottles in stock of ${wineLabel(wine)}`}
            className="field min-h-11 w-16 text-center tabular-nums"
          />
        </label>
        <span className="flex items-center gap-2">
          <span className="text-[length:var(--fs-label)] text-[var(--text-muted)]">Bottles in</span>
          <input
            value={inn}
            onChange={(e) => setInn(e.target.value)}
            placeholder="0"
            inputMode="numeric"
            aria-label={`Bottles in for ${wineLabel(wine)}`}
            className="field min-h-11 w-16 text-center tabular-nums"
          />
          <button
            type="button"
            disabled={!inn.trim()}
            onClick={() => {
              onDelivery(wine, inn);
              setInn('');
            }}
            className="btn btn-quiet min-h-11 px-3"
          >
            Add
          </button>
        </span>
      </div>
    </li>
  );
}
