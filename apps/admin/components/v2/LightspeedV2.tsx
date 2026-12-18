'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { getDb } from '@/lib/supabase';
import {
  check,
  fileKind,
  linkedKey,
  menuCsv,
  menuLines,
  readProducts,
  readSales,
  suggest,
  TYPE_ORDER,
  type MenuData,
  type MenuLine,
  type PosProduct,
  type SaleLine,
} from '@/lib/lightspeed';
import { stockError, useInventoryUser } from '@/lib/stock';
import { euro, PageHead } from './ui';

interface ImportResult {
  sold: number;
  returned: number;
  already: number;
  unlinked: number;
  other: number;
  uncounted: string[];
  short: string[];
}

/**
 * Lightspeed by file (Sacha, 2026-12-06), until the API is approved.
 *
 * L-Series takes no product file in, so this page does the comparing: drop in
 * Lightspeed's Products export and it lists only what to change by hand in
 * Restaurant Manager. Drop in a Receipt items export and the bottles sold come
 * off the stock. And the whole menu (wine by the glass and bottle, bar, kitchen,
 * afterhours) downloads as one CSV. Only the inventory login (migration 0066).
 */
export function LightspeedV2() {
  const allowed = useInventoryUser();
  const [checked, setChecked] = useState(false);
  const [menu, setMenu] = useState<MenuData | null>(null);
  const [products, setProducts] = useState<PosProduct[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sales, setSales] = useState<SaleLine[] | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const db = getDb();
    const [w, ws, d, ds, i, ms, p] = await Promise.all([
      db.from('wines').select('id, producer, name, colour, country, region, vintage, glass, bottle, available, last_bottle, on_menu, section_id, position'),
      db.from('wine_sections').select('id, title, position'),
      db.from('drinks').select('id, section_id, name, note, price, sold_out, on_menu, position'),
      db.from('drink_sections').select('id, title, position'),
      db.from('menu_items').select('id, section_id, name, note, price, price_mid, price_max, sold_out, on_menu, position'),
      db.from('menu_sections').select('id, title, service, position'),
      db.from('pos_products').select('*').order('name'),
    ]);
    const err = [w, ws, d, ds, i, ms, p].find((r) => r.error)?.error?.message ?? null;
    setError(err);
    setMenu({
      wines: (w.data ?? []) as MenuData['wines'],
      wineSections: (ws.data ?? []) as MenuData['wineSections'],
      drinks: (d.data ?? []) as MenuData['drinks'],
      drinkSections: (ds.data ?? []) as MenuData['drinkSections'],
      items: (i.data ?? []) as MenuData['items'],
      menuSections: (ms.data ?? []) as MenuData['menuSections'],
    });
    setProducts(((p.data ?? []) as PosProduct[]).map((x) => ({ ...x, price: x.price == null ? null : Number(x.price) })));
    setChecked(true);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setChecked(true), 1500);
    if (allowed) void load();
    return () => clearTimeout(t);
  }, [allowed, load]);

  const lines = useMemo(() => (menu ? menuLines(menu) : []), [menu]);
  const todo = useMemo(() => check(products, lines), [products, lines]);
  const byProduct = useMemo(() => new Map(products.map((p) => [p.product_id, p])), [products]);

  function download() {
    const blob = new Blob([menuCsv(lines)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' }).format(new Date());
    a.download = `tannin-menu-${day}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function openFile(file: File) {
    setError(null);
    setNotice(null);
    setResult(null);
    const text = await file.text();
    const kind = fileKind(text);
    if (kind === 'products') {
      const rows = readProducts(text);
      setBusy(true);
      const { error: err } = await getDb().rpc('pos_products_save', { p_rows: rows });
      setBusy(false);
      if (err) return setError(stockError(err.message));
      setNotice(`Read ${rows.length} Lightspeed products. The lists below are up to date with this file.`);
      void load();
    } else if (kind === 'sales') {
      const lines = readSales(text);
      // Keep every product the sales name, so the unlinked ones can be linked below.
      const names = new Map(lines.map((l) => [l.product, l.name]));
      const fresh = [...names].filter(([id]) => !byProduct.has(id)).map(([product_id, name]) => ({ product_id, name: name || `Product ${product_id}` }));
      if (fresh.length > 0) {
        const { error: err } = await getDb().rpc('pos_products_save', { p_rows: fresh });
        if (err) return setError(stockError(err.message));
        void load();
      }
      setSales(lines);
    } else {
      setError('That file is not a Lightspeed Products or Receipt items export. In Restaurant Manager, open Export data and download one of those two.');
    }
  }

  const preview = useMemo(() => {
    if (!sales) return null;
    let bottles = 0;
    const unlinked = new Set<string>();
    for (const l of sales) {
      const p = byProduct.get(l.product);
      if (!p || p.kind == null) unlinked.add(l.product);
      else if (p.kind === 'bottle' && p.wine_id) bottles += l.quantity;
    }
    const receipts = new Set(sales.map((l) => l.receipt)).size;
    return { bottles, unlinked: unlinked.size, receipts };
  }, [sales, byProduct]);

  async function importSales() {
    if (!sales) return;
    setBusy(true);
    setError(null);
    const { data, error: err } = await getDb().rpc('pos_import_sales', { p_lines: sales });
    setBusy(false);
    if (err) return setError(stockError(err.message));
    setResult(data as ImportResult);
    setSales(null);
  }

  async function link(product: PosProduct, key: string) {
    setError(null);
    const [kind, id] = key === 'none' ? ['none', null] : key === '' ? [null, null] : key.split(':');
    const { error: err } = await getDb().rpc('pos_link', { p_product: product.product_id, p_kind: kind, p_target: id });
    if (err) return setError(stockError(err.message));
    setProducts((list) =>
      list.map((p) =>
        p.product_id === product.product_id
          ? {
              ...p,
              kind: kind as PosProduct['kind'],
              wine_id: kind === 'bottle' || kind === 'glass' ? id : null,
              drink_id: kind === 'drink' ? id : null,
              menu_item_id: kind === 'food' ? id : null,
            }
          : p,
      ),
    );
  }

  if (!allowed) {
    return (
      <main className="admin-main">
        <PageHead title="Lightspeed" />
        <p className="mt-4 text-[length:var(--fs-body)] text-[var(--text-muted)]">{checked ? 'This is not open to this login yet.' : 'Loading…'}</p>
      </main>
    );
  }

  const changes = todo.price.length + todo.hide.length + todo.show.length + todo.missing.length;
  const linkedCount = products.filter((p) => p.kind != null && (p.kind === 'none' || linkedKey(p))).length;

  return (
    <main className="admin-main">
      <PageHead
        title="Lightspeed"
        intro="Until the Lightspeed link is approved: the menu as a file, what to change in Lightspeed, and bottles sold off the stock."
        more={
          <>
            In Lightspeed Restaurant Manager, open <b>Export data</b>. Download <b>Products</b> to check prices and what is shown on the
            till; download <b>Receipt items</b> for a day to take the bottles sold off the stock. Drop either file below; the admin
            tells them apart. Link each Lightspeed product once to what it sells here; after that it is remembered. Importing the same
            sales twice changes nothing. Glasses poured do not come off the bottle stock.
          </>
        }
      />
      {error && (
        <p role="alert" className="mt-4 rounded-lg border-2 border-[var(--danger)] px-4 py-3 text-[length:var(--fs-body)] text-[var(--danger)]">
          {error}
        </p>
      )}
      {notice && <p className="mt-4 rounded-lg border border-[var(--surface-edge)] px-4 py-3 text-[length:var(--fs-body)]">{notice}</p>}

      <section className="card mt-5 p-4">
        <h2 className="block-title">The menu as a file</h2>
        <p className="mt-1 text-[length:var(--fs-body)] text-[var(--text-muted)]">
          Everything on the menu now with its price: wine by the glass and by the bottle, bar, kitchen and afterhours (
          {lines.filter((l) => l.onMenu).length} lines). Opens in Excel.
        </p>
        <button type="button" onClick={download} disabled={!menu} className="btn btn-primary mt-3 min-h-12">
          Download the menu (CSV)
        </button>
      </section>

      <section className="card mt-4 p-4">
        <h2 className="block-title">Drop in a Lightspeed file</h2>
        <p className="mt-1 text-[length:var(--fs-body)] text-[var(--text-muted)]">Products or Receipt items, from Export data.</p>
        <input
          type="file"
          accept=".csv,text/csv"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void openFile(f);
            e.target.value = '';
          }}
          aria-label="Lightspeed export file"
          className="field mt-3 min-h-12 w-full"
        />
        {sales && preview && (
          <div className="mt-3 rounded-lg border border-[var(--surface-edge)] p-3">
            <p className="text-[length:var(--fs-body)]">
              {preview.receipts} receipts. <b>{preview.bottles} bottles</b> of linked wines to take off the stock.
              {preview.unlinked > 0 && ` ${preview.unlinked} products in this file are not linked yet; link them below first if any is a bottle.`}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => void importSales()} disabled={busy} className="btn btn-primary min-h-12">
                Take the bottles off
              </button>
              <button type="button" onClick={() => setSales(null)} className="btn btn-quiet min-h-12">
                Cancel
              </button>
            </div>
          </div>
        )}
        {result && (
          <div className="mt-3 rounded-lg border border-[var(--surface-edge)] p-3 text-[length:var(--fs-body)]">
            <p>
              <b>{result.sold} bottles</b> came off the stock{result.returned > 0 && `, ${result.returned} went back from voided receipts`}.
              {result.already > 0 && ` ${result.already} lines were already imported.`}
            </p>
            {result.short.length > 0 && <p className="mt-1">Sold more than were counted, set to 0: {result.short.join(', ')}. Worth a recount.</p>}
            {result.uncounted.length > 0 && <p className="mt-1">Not counted yet, so left alone: {result.uncounted.join(', ')}.</p>}
            {result.unlinked > 0 && <p className="mt-1">{result.unlinked} lines were for products not linked yet.</p>}
          </div>
        )}
      </section>

      <h2 className="block-title mt-8">To change in Lightspeed{products.length > 0 ? ` (${changes})` : ''}</h2>
      {products.length === 0 ? (
        <p className="mt-2 text-[length:var(--fs-body)] text-[var(--text-muted)]">Drop in the Products file from Lightspeed to see what differs.</p>
      ) : changes === 0 ? (
        <p className="mt-2 text-[length:var(--fs-body)] text-[var(--text-muted)]">Nothing: Lightspeed matches the menu for every linked product.</p>
      ) : (
        <div className="mt-2 space-y-4">
          <ChangeList
            title="Price differs"
            rows={todo.price.map(({ product, line }) => ({
              key: product.product_id,
              name: product.name,
              sub: `${line.type} · ${line.name}`,
              action: `${euro(product.price)} → ${line.prices.map((x) => euro(x)).join(' / ')}`,
            }))}
          />
          <ChangeList
            title="Hide in Lightspeed (sold out or off the menu here)"
            rows={todo.hide.map(({ product, line }) => ({ key: product.product_id, name: product.name, sub: `${line.type} · ${line.name}`, action: line.status }))}
          />
          <ChangeList
            title="Show again in Lightspeed"
            rows={todo.show.map(({ product, line }) => ({ key: product.product_id, name: product.name, sub: `${line.type} · ${line.name}`, action: line.prices.map((x) => euro(x)).join(' / ') }))}
          />
          <ChangeList
            title="On the menu, not in Lightspeed"
            rows={todo.missing.map((l) => ({ key: l.key, name: l.name, sub: `${l.type}${l.section ? ` · ${l.section}` : ''}`, action: l.prices.map((x) => euro(x)).join(' / ') }))}
          />
        </div>
      )}

      {todo.unlinked.length > 0 && (
        <>
          <h2 className="block-title mt-8">Link Lightspeed products ({todo.unlinked.length})</h2>
          <p className="mt-1 text-[length:var(--fs-body)] text-[var(--text-muted)]">
            Once each. A best guess is filled in where the name is close; check it, then Link. Pick “Not on our menu” for anything else
            (staff meals, deposits, old items).
          </p>
          <ul className="card mt-2 divide-y divide-[var(--surface-edge)] overflow-hidden">
            {todo.unlinked.map((p) => (
              <LinkRow key={p.product_id} product={p} lines={lines} onLink={link} />
            ))}
          </ul>
        </>
      )}

      {linkedCount > 0 && (
        <details className="mt-8">
          <summary className="block-title cursor-pointer">Linked products ({linkedCount})</summary>
          <ul className="card mt-2 divide-y divide-[var(--surface-edge)] overflow-hidden">
            {products
              .filter((p) => p.kind === 'none' || linkedKey(p))
              .map((p) => {
                const line = lines.find((l) => l.key === linkedKey(p));
                return (
                  <li key={p.product_id} className="flex items-center gap-3 px-4 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{p.name}</span>
                      <span className="block text-[length:var(--fs-label)] text-[var(--text-muted)]">
                        {p.kind === 'none' ? 'Not on our menu' : line ? `${line.type} · ${line.name}` : ''}
                      </span>
                    </span>
                    <button type="button" onClick={() => void link(p, '')} className="btn btn-quiet min-h-11 px-3">
                      Unlink
                    </button>
                  </li>
                );
              })}
          </ul>
        </details>
      )}
    </main>
  );
}

function ChangeList({ title, rows }: { title: string; rows: { key: string; name: string; sub: string; action: string }[] }) {
  if (rows.length === 0) return null;
  return (
    <div>
      <h3 className="text-[length:var(--fs-label)] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
        {title} ({rows.length})
      </h3>
      <ul className="card mt-1 divide-y divide-[var(--surface-edge)] overflow-hidden">
        {rows.map((r) => (
          <li key={r.key} className="flex items-center gap-3 px-4 py-2">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{r.name}</span>
              <span className="block truncate text-[length:var(--fs-label)] text-[var(--text-muted)]">{r.sub}</span>
            </span>
            <span className="shrink-0 text-right font-semibold tabular-nums">{r.action}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function LinkRow({ product, lines, onLink }: { product: PosProduct; lines: MenuLine[]; onLink: (p: PosProduct, key: string) => Promise<void> }) {
  const guess = useMemo(() => suggest(product, lines), [product, lines]);
  const [value, setValue] = useState(guess?.key ?? '');
  const groups = useMemo(
    () => TYPE_ORDER.map((type) => ({ type, lines: lines.filter((l) => l.type === type).sort((a, b) => a.name.localeCompare(b.name)) })),
    [lines],
  );
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-2.5">
      <span className="min-w-48 flex-1">
        <span className="block font-semibold leading-snug">{product.name}</span>
        <span className="block text-[length:var(--fs-label)] text-[var(--text-muted)]">
          {[product.category, product.price != null ? euro(product.price) : null, product.visible === false ? 'hidden on the till' : null].filter(Boolean).join(' · ')}
        </span>
      </span>
      <select value={value} onChange={(e) => setValue(e.target.value)} aria-label={`What ${product.name} sells`} className="field min-h-11 max-w-full flex-1">
        <option value="">Pick what it sells…</option>
        <option value="none">Not on our menu</option>
        {groups.map((g) => (
          <optgroup key={g.type} label={g.type}>
            {g.lines.map((l) => (
              <option key={l.key} value={l.key}>
                {l.name} · {l.prices.map((x) => euro(x)).join(' / ')}
                {l.selling ? '' : ` (${l.status.toLowerCase()})`}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <button type="button" disabled={!value} onClick={() => void onLink(product, value)} className="btn btn-quiet min-h-11 px-3">
        Link
      </button>
    </li>
  );
}
