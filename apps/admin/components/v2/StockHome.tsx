'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { getDb } from '@/lib/supabase';
import { LOW_STOCK, loadStockWines, stockError, wineLabel, type StockWine } from '@/lib/stock';

/**
 * Stock on the admin home (Sacha, 2026-12-06): a Sell button that takes
 * 1, 2, 3 or more bottles of one wine off in one go, and the wines running
 * low, each with Add to order. Shown only to the inventory login (V2Gate).
 */
/**
 * Running low is for every staff login (0068: all staff read the counts).
 * Sell bottles, Stock and Lightspeed only with the Bottle stock tick (`manage`).
 */
export function StockHome({ manage = false }: { manage?: boolean }) {
  const [wines, setWines] = useState<StockWine[]>([]);
  const [onOrder, setOnOrder] = useState<Map<string, number>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [selling, setSelling] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    const [{ wines: list, error: err }, order] = await Promise.all([
      loadStockWines(),
      getDb().from('order_list_items').select('quantity, order_items!inner(wine_id, category)').eq('order_items.category', 'wine'),
    ]);
    setWines(list);
    setError(err);
    const map = new Map<string, number>();
    for (const r of (order.data ?? []) as unknown as { quantity: number; order_items: { wine_id: string | null } }[]) {
      if (r.order_items?.wine_id) map.set(r.order_items.wine_id, Number(r.quantity));
    }
    setOnOrder(map);
    setLoaded(true);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const low = useMemo(
    () =>
      wines
        .filter((w) => w.on_menu !== false && w.quantity != null && w.quantity <= LOW_STOCK)
        .sort((a, b) => (a.quantity ?? 0) - (b.quantity ?? 0) || wineLabel(a).localeCompare(wineLabel(b))),
    [wines],
  );
  const counted = wines.filter((w) => w.quantity != null).length;

  return (
    <section className="mt-5" aria-label="Stock">
      {manage && (
      <>
      <div className="grid grid-cols-2 gap-3">
        <button type="button" onClick={() => setSelling(true)} className="tile tile-main">
          <span className="tile-icon" aria-hidden="true">🍾</span>
          <span>Sell bottles</span>
        </button>
        <Link href="/v2/stock" className="tile tile-main">
          <span className="tile-icon" aria-hidden="true">📋</span>
          <span>Stock</span>
        </Link>
      </div>
      <Link href="/v2/lightspeed" className="tile tile-small mt-3 w-full gap-3">
        <span aria-hidden="true">🧾</span>
        <span className="flex-1">Lightspeed</span>
        <span className="text-[length:var(--fs-label)] font-normal text-[var(--text-muted)]">Menu file, price check, sales import</span>
      </Link>
      </>
      )}

      {error && (
        <p role="alert" className="mt-3 rounded-lg border-2 border-[var(--danger)] px-4 py-3 text-[length:var(--fs-body)] text-[var(--danger)]">
          {error}
        </p>
      )}

      <div className="mt-4 flex items-baseline justify-between gap-3">
        <h2 className="block-title">Running low ({low.length})</h2>
        <span className="text-[length:var(--fs-label)] text-[var(--text-muted)]">
          {LOW_STOCK} bottles or fewer · {counted} {counted === 1 ? 'wine' : 'wines'} counted
        </span>
      </div>
      {!loaded ? (
        <p className="mt-2 text-[length:var(--fs-body)] text-[var(--text-muted)]">Loading…</p>
      ) : low.length === 0 ? (
        <p className="mt-2 text-[length:var(--fs-body)] text-[var(--text-muted)]">
          {counted === 0
            ? manage
              ? 'No wine has been counted yet. Open Stock to enter what is in the cellar.'
              : 'No wine has been counted yet.'
            : 'Nothing is running low.'}
        </p>
      ) : (
        <ul className="card mt-2 divide-y divide-[var(--surface-edge)] overflow-hidden">
          {low.map((w) => (
            <LowRow key={w.id} wine={w} onOrder={onOrder.get(w.id) ?? 0} onOrdered={load} onError={setError} />
          ))}
        </ul>
      )}

      {selling && (
        <SellSheet
          wines={wines.filter((w) => w.on_menu !== false || (w.quantity ?? 0) > 0)}
          onClose={() => setSelling(false)}
          onSold={load}
        />
      )}
    </section>
  );
}

function LowRow({
  wine,
  onOrder,
  onOrdered,
  onError,
}: {
  wine: StockWine;
  onOrder: number;
  onOrdered: () => void;
  onError: (m: string) => void;
}) {
  const [qty, setQty] = useState('6');
  const [busy, setBusy] = useState(false);

  async function order() {
    const n = Number(qty);
    if (!Number.isFinite(n) || n <= 0) return onError('Give a number of bottles to order.');
    setBusy(true);
    const { error } = await getDb().rpc('order_wine', { p_wine: wine.id, p_quantity: n });
    setBusy(false);
    if (error) onError(stockError(error.message));
    else onOrdered();
  }

  const q = wine.quantity ?? 0;
  return (
    <li className="px-4 py-3">
      <div className="flex items-start gap-3">
        <span className={`st-dot mt-1.5 shrink-0 ${q === 0 ? 'is-sold' : 'is-last'}`} aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-[length:var(--fs-emphasis)] font-semibold leading-snug">{wineLabel(wine)}</span>
          <span className="block text-[length:var(--fs-label)] text-[var(--text-muted)]">
            {q === 0 ? 'None left' : q === 1 ? '1 bottle left' : `${q} bottles left`}
            {onOrder > 0 ? ` · ${onOrder} on the order list` : ''}
          </span>
        </span>
      </div>
      <div className="mt-2 flex items-center gap-2 pl-6">
        <input
          value={qty}
          onChange={(e) => setQty(e.target.value)}
          inputMode="numeric"
          aria-label={`Bottles to order of ${wineLabel(wine)}`}
          className="field min-h-11 w-16 text-center tabular-nums"
        />
        <button type="button" onClick={order} disabled={busy} className="btn btn-quiet min-h-11 px-3">
          {busy ? 'Adding…' : 'Add to order'}
        </button>
      </div>
    </li>
  );
}

/** Search a wine, pick how many, Sell. Stays open for the next one. */
function SellSheet({ wines, onClose, onSold }: { wines: StockWine[]; onClose: () => void; onSold: () => void }) {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<StockWine | null>(null);
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = before;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const needle = query.trim().toLowerCase();
  const found = needle
    ? wines
        .filter((w) => `${wineLabel(w)} ${w.vintage ?? ''} ${w.region ?? ''} ${w.country ?? ''}`.toLowerCase().includes(needle))
        .slice(0, 30)
    : [];

  async function sell() {
    if (!picked) return;
    setBusy(true);
    setError(null);
    const { data, error: err } = await getDb().rpc('stock_move', { p_wine: picked.id, p_change: -qty, p_reason: 'sale' });
    setBusy(false);
    if (err) return setError(stockError(err.message));
    const left = Number(data);
    setDone(`Sold ${qty} × ${wineLabel(picked)}. ${left === 0 ? 'None left, now sold out.' : `${left} left.`}`);
    setPicked(null);
    setQty(1);
    setQuery('');
    onSold();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-center bg-black/50 sm:items-start sm:px-4 sm:py-8"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="sell-title"
        className="flex h-full w-full flex-col bg-[var(--surface-raised)] sm:h-auto sm:max-h-full sm:max-w-xl sm:rounded-xl sm:border sm:border-[var(--surface-edge)] sm:shadow-2xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[var(--surface-edge)] px-4 py-3">
          <h2 id="sell-title" className="text-[length:var(--fs-emphasis)] font-semibold">
            Sell bottles
          </h2>
          <button type="button" onClick={onClose} className="btn btn-quiet min-h-11 px-4">
            Done
          </button>
        </div>

        <div className="grid flex-1 content-start gap-3 overflow-y-auto overscroll-contain px-4 py-4">
          {error && (
            <p role="alert" className="rounded-lg border-2 border-[var(--danger)] px-3 py-2 text-[length:var(--fs-body)] text-[var(--danger)]">
              {error}
            </p>
          )}
          {done && !picked && (
            <p role="status" className="rounded-lg border-2 border-[var(--st-on)] px-3 py-2 text-[length:var(--fs-body)]">
              ✓ {done}
            </p>
          )}

          {!picked ? (
            <>
              <input
                type="search"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Which wine? Type a few letters…"
                aria-label="Search a wine to sell"
                className="field min-h-12 w-full"
              />
              {found.length > 0 && (
                <ul className="card divide-y divide-[var(--surface-edge)] overflow-hidden">
                  {found.map((w) => (
                    <li key={w.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setPicked(w);
                          setQty(1);
                          setError(null);
                        }}
                        className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block font-semibold leading-snug">{wineLabel(w)}</span>
                          <span className="block text-[length:var(--fs-label)] text-[var(--text-muted)]">
                            {[w.vintage, w.region, w.country].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                        <span className="shrink-0 text-[length:var(--fs-label)] tabular-nums text-[var(--text-muted)]">
                          {w.quantity == null ? 'not counted' : `${w.quantity} in stock`}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {needle && found.length === 0 && (
                <p className="text-[length:var(--fs-body)] text-[var(--text-muted)]">No wine matches that.</p>
              )}
            </>
          ) : (
            <div className="grid gap-4">
              <div>
                <p className="text-[length:var(--fs-emphasis)] font-semibold leading-snug">{wineLabel(picked)}</p>
                <p className="text-[length:var(--fs-label)] text-[var(--text-muted)]">
                  {picked.quantity == null ? 'Not counted yet: set its count on Stock first.' : `${picked.quantity} in stock`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="How many bottles">
                {[1, 2, 3, 4, 6].map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={qty === n}
                    onClick={() => setQty(n)}
                    className={`btn min-h-12 min-w-12 px-4 text-[length:var(--fs-emphasis)] tabular-nums ${qty === n ? 'btn-primary' : 'btn-quiet'}`}
                  >
                    {n}
                  </button>
                ))}
                <span className="flex items-center gap-1">
                  <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} className="btn btn-quiet min-h-12 min-w-12" aria-label="One fewer">
                    −
                  </button>
                  <span className="min-w-10 text-center text-[length:var(--fs-emphasis)] font-bold tabular-nums">{qty}</span>
                  <button type="button" onClick={() => setQty((q) => q + 1)} className="btn btn-quiet min-h-12 min-w-12" aria-label="One more">
                    +
                  </button>
                </span>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={sell}
                  disabled={busy || picked.quantity == null || qty > (picked.quantity ?? 0)}
                  className="btn btn-primary min-h-12 flex-1 px-5"
                >
                  {busy ? 'Selling…' : `Sell ${qty} bottle${qty === 1 ? '' : 's'}`}
                </button>
                <button type="button" onClick={() => setPicked(null)} className="btn btn-quiet min-h-12 px-4">
                  Back
                </button>
              </div>
              {picked.quantity != null && qty > picked.quantity && (
                <p className="text-[length:var(--fs-label)] text-[var(--danger)]">
                  Only {picked.quantity} in stock. If that is wrong, fix the count on Stock.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
