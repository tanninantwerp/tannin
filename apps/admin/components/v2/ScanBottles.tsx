'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getDb } from '@/lib/supabase';
import { findBarcode, wineHitLabel, type BarcodeHit } from '@/lib/barcode';
import { stockError, useInventoryUser } from '@/lib/stock';
import { beep, CameraView, TypeCode } from '@/components/BarcodeScanner';
import { saveBarcode } from '@/components/BarcodeField';
import { LABEL_PHOTO_MAIN, LabelPhoto, labelTitle } from '@/components/LabelPhoto';
import { matchLabel } from '@/lib/labelMatch';
import type { LabelFields } from '@/lib/labelScan';
import { PageHead } from './ui';

interface ScanWine {
  id: string;
  producer: string;
  name: string;
  vintage: string | null;
  on_menu?: boolean;
  barcodes: string[] | null;
}

interface ScanDrink {
  id: string;
  name: string;
  barcodes: string[] | null;
}

/** The count so far, kept on the phone so a locked screen or a reload loses nothing. */
interface Session {
  /** wine id -> bottles scanned. */
  tallies: Record<string, number>;
  /** A code on two wines (two vintages): which one this count means. */
  picks: Record<string, string>;
  /** Wine ids in the order first scanned, newest first. */
  order: string[];
  started: string;
}

const KEY = 'tannin-scan-bottles';
const EMPTY: Session = { tallies: {}, picks: {}, order: [], started: '' };

function readSession(): Session {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...EMPTY, ...(JSON.parse(raw) as Session) } : EMPTY;
  } catch {
    return EMPTY;
  }
}

type Panel =
  | { kind: 'unknown'; code: string }
  | { kind: 'choose'; code: string; hits: BarcodeHit[] }
  | { kind: 'label'; read: LabelFields; hits: ScanWine[] }
  | null;
type Flash = { tone: 'ok' | 'odd'; title: string; detail: string; at: number } | null;

/**
 * Scan bottles (Sacha, 2026-12-06): stock taking with the camera. Every scan
 * finds the bottle by its barcode and adds one to its count for this round.
 * A code nobody knows yet is linked to a wine there and then (and saved on it
 * for next time). Nothing touches the stock until Check and save, where each
 * scanned wine's count is set to what was scanned; wines not scanned keep
 * theirs. Only the inventory login (0066) gets in.
 */
export function ScanBottles() {
  const allowed = useInventoryUser();
  const [checked, setChecked] = useState(false);
  const [wines, setWines] = useState<ScanWine[]>([]);
  const [drinks, setDrinks] = useState<ScanDrink[]>([]);
  const [stock, setStock] = useState<Map<string, number>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<Session>(EMPTY);
  const [panel, setPanel] = useState<Panel>(null);
  const [flash, setFlash] = useState<Flash>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // On a phone the question would open below the fold: bring it up.
    if (panel) panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [panel]);
  const [view, setView] = useState<'scan' | 'review' | 'done'>('scan');
  const [done, setDone] = useState<{ label: string; before: number | null; after: number }[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const db = getDb();
    const [w, s, d] = await Promise.all([
      db.from('wines').select('id, producer, name, vintage, on_menu, barcodes').order('producer'),
      db.from('wine_stock').select('wine_id, quantity'),
      db.from('drinks').select('id, name, barcodes'),
    ]);
    const err = w.error ?? s.error ?? d.error;
    if (err) {
      setError(/barcodes/.test(err.message) ? 'Barcodes are not switched on yet: run migration 0067 in the Supabase SQL editor first.' : err.message);
    }
    setWines((w.data ?? []) as ScanWine[]);
    setDrinks((d.data ?? []) as ScanDrink[]);
    setStock(new Map(((s.data ?? []) as { wine_id: string; quantity: number }[]).map((r) => [r.wine_id, r.quantity])));
    setChecked(true);
  }, []);

  useEffect(() => {
    setSession(readSession());
    const t = setTimeout(() => setChecked(true), 1500);
    if (allowed) void load();
    return () => clearTimeout(t);
  }, [allowed, load]);

  const save = useCallback((next: Session) => {
    setSession(next);
    try {
      if (Object.keys(next.tallies).length) localStorage.setItem(KEY, JSON.stringify(next));
      else localStorage.removeItem(KEY);
    } catch {
      // Private mode: the count still works, it just does not survive a reload.
    }
  }, []);

  const byId = useMemo(() => new Map(wines.map((w) => [w.id, w])), [wines]);

  const count = useCallback(
    (wineId: string, by: number, base: Session = session) => {
      const n = Math.max(0, (base.tallies[wineId] ?? 0) + by);
      const tallies = { ...base.tallies, [wineId]: n };
      if (n === 0) delete tallies[wineId];
      const order = [wineId, ...base.order.filter((id) => id !== wineId)].filter((id) => tallies[id]);
      save({ ...base, tallies, order, started: base.started || new Date().toISOString() });
      return n;
    },
    [save, session],
  );

  function counted(wineId: string, base?: Session) {
    const n = count(wineId, 1, base);
    const w = byId.get(wineId);
    beep('ok');
    setFlash({ tone: 'ok', title: w ? wineHitLabel(w) : 'Bottle counted', detail: n === 1 ? 'First bottle of this wine' : `${n} bottles of this wine so far`, at: Date.now() });
  }

  function onCode(code: string) {
    if (panel || view !== 'scan') return;
    const hits = findBarcode(code, wines, drinks);
    const wineHits = hits.filter((h) => h.kind === 'wine');
    if (wineHits.length === 1) return counted(wineHits[0].id);
    if (wineHits.length > 1) {
      const pick = session.picks[code];
      if (pick && wineHits.some((h) => h.id === pick)) return counted(pick);
      beep('odd');
      return setPanel({ kind: 'choose', code, hits: wineHits });
    }
    beep('odd');
    if (hits.length) {
      return setFlash({ tone: 'odd', title: hits[0].label, detail: 'This is on the bar list. Stock counts wine bottles only, so nothing was added.', at: Date.now() });
    }
    setPanel({ kind: 'unknown', code });
  }

  /** A bottle with no barcode: the label photo was read; count it when one wine clearly matches, else ask. */
  function onLabel(read: LabelFields) {
    if (panel || view !== 'scan') return;
    const listed = wines.filter((w) => w.on_menu !== false);
    let found = matchLabel(read, listed);
    if (!found.hits.length) found = matchLabel(read, wines);
    if (found.sure) return counted(found.hits[0].id);
    beep('odd');
    setPanel({ kind: 'label', read, hits: found.hits });
  }

  async function link(wineId: string, code: string) {
    setBusy(true);
    try {
      const barcodes = await saveBarcode('wines', wineId, code, true);
      setWines((prev) => prev.map((w) => (w.id === wineId ? { ...w, barcodes } : w)));
      setPanel(null);
      setError(null);
      counted(wineId);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save that barcode.');
    } finally {
      setBusy(false);
    }
  }

  async function saveCounts(rows: { id: string; n: number }[]) {
    setBusy(true);
    setError(null);
    const results: typeof done = [];
    const failed: string[] = [];
    for (const r of rows) {
      const w = byId.get(r.id);
      const label = w ? wineHitLabel(w) : r.id;
      const { error: err } = await getDb().rpc('stock_count', { p_wine: r.id, p_quantity: r.n, p_note: 'Scanned' });
      if (err) failed.push(`${label}: ${stockError(err.message)}`);
      else results.push({ label, before: stock.get(r.id) ?? null, after: r.n });
    }
    setBusy(false);
    if (failed.length) {
      // Keep only what did not save, so Save again does not count twice.
      const left = rows.filter((r) => failed.some((f) => f.startsWith(wineHitLabel(byId.get(r.id) ?? { id: '', producer: r.id, name: '' }))));
      save({ ...session, tallies: Object.fromEntries(left.map((r) => [r.id, r.n])), order: left.map((r) => r.id) });
      setError(`Not saved: ${failed.join('; ')}`);
      if (!results.length) return;
    } else {
      save(EMPTY);
    }
    setDone(results);
    setView('done');
    void load();
  }

  if (!allowed) {
    return (
      <main className="admin-main">
        <PageHead title="Scan bottles" />
        <p className="mt-4 text-[length:var(--fs-body)] text-[var(--text-muted)]">{checked ? 'Stock is not open to this login yet.' : 'Loading…'}</p>
      </main>
    );
  }

  const rows = session.order.map((id) => ({ id, n: session.tallies[id] ?? 0, wine: byId.get(id) })).filter((r) => r.n > 0);
  const bottles = rows.reduce((sum, r) => sum + r.n, 0);

  const errorBox = error && (
    <p role="alert" className="mt-4 rounded-lg border-2 border-[var(--danger)] px-4 py-3 text-[length:var(--fs-body)] text-[var(--danger)]">
      {error}
    </p>
  );

  if (view === 'done') {
    return (
      <main className="admin-main">
        <PageHead title="Counts saved" intro={`${done.length} wine${done.length === 1 ? '' : 's'} counted by scanning.`} />
        {errorBox}
        <ul className="card mt-4 divide-y divide-[var(--surface-edge)] overflow-hidden">
          {done.map((d) => (
            <li key={d.label} className="flex items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1 font-semibold leading-snug">{d.label}</span>
              <span className="shrink-0 text-right tabular-nums">
                <span className="block font-bold">{d.after}</span>
                <span className="block text-[length:var(--fs-label)] text-[var(--text-muted)]">{d.before == null ? 'first count' : `was ${d.before}`}</span>
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-5 flex flex-wrap gap-2">
          <Link href="/v2/stock" className="btn btn-primary min-h-12 px-5">
            Back to Stock
          </Link>
          <button type="button" onClick={() => setView('scan')} className="btn btn-quiet min-h-12 px-5">
            Scan more
          </button>
        </div>
      </main>
    );
  }

  if (view === 'review') {
    return (
      <Review
        rows={rows.map((r) => ({ id: r.id, n: r.n, label: r.wine ? wineHitLabel(r.wine) : 'Unknown wine', before: stock.get(r.id) ?? null }))}
        busy={busy}
        error={errorBox}
        onBack={() => setView('scan')}
        onSave={saveCounts}
      />
    );
  }

  return (
    <main className="admin-main pb-28">
      <PageHead
        title="Scan bottles"
        intro="Scan each bottle once. Take it out of the picture before the next one."
        more={
          <>
            Each scan adds one to that wine for this round. A barcode nobody knows yet asks which wine it is, and is saved on that wine for
            next time. Nothing changes in Stock until <b>Check and save</b>: then each scanned wine&apos;s count is set to what you scanned.
            Wines you did not scan keep their count. The round is kept on this device until you save or throw it away.
          </>
        }
      />
      {errorBox}

      <div className="mt-4 grid gap-4 md:grid-cols-2 md:items-start">
        <div className={`grid gap-3 ${panel ? '' : 'md:sticky md:top-4'}`}>
          <CameraView counting paused={!!panel} onCode={onCode} className={`aspect-[4/3] w-full ${panel ? 'hidden md:block' : ''}`} />
          <div ref={panelRef} className="scroll-mt-4 empty:hidden">
          {panel?.kind === 'unknown' && (
              <LinkPanel
                code={panel.code}
                wines={wines}
                busy={busy}
                onPick={(id) => link(id, panel.code)}
                onSkip={() => setPanel(null)}
              />
            )}
            {panel?.kind === 'label' && (
              <LinkPanel
                title="Which wine is this?"
                intro={
                  <>
                    The label reads <b>{labelTitle(panel.read)}</b>.{' '}
                    {panel.hits.length ? 'Pick it below, or search.' : 'No wine on the list matches: search for it.'} The bottle is counted, nothing else is saved.
                  </>
                }
                suggestions={panel.hits}
                wines={wines}
                busy={busy}
                onPick={(id) => {
                  setPanel(null);
                  counted(id);
                }}
                onSkip={() => setPanel(null)}
              />
            )}
            {panel?.kind === 'choose' && (
              <div className="card border-2 border-[var(--st-last)] p-4">
                <h2 className="text-[length:var(--fs-emphasis)] font-semibold">Which one is this bottle?</h2>
                <p className="mt-1 text-[length:var(--fs-label)] text-[var(--text-muted)]">
                  Barcode <span className="font-mono">{panel.code}</span> is on {panel.hits.length} wines. Your pick counts for the rest of this round.
                </p>
                <div className="mt-3 grid gap-2">
                  {panel.hits.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => {
                        const next = { ...session, picks: { ...session.picks, [panel.code]: h.id } };
                        setPanel(null);
                        counted(h.id, next);
                      }}
                      className="btn btn-quiet min-h-12 justify-start px-4 text-left"
                    >
                      {h.label}
                    </button>
                  ))}
                  <button type="button" onClick={() => setPanel(null)} className="btn btn-quiet min-h-11 px-4">
                    Skip this bottle
                  </button>
                </div>
              </div>
            )}
          </div>
          {flash && !panel && (
            <div
              key={flash.at}
              role="status"
              className={`scan-flash flex items-center gap-3 rounded-xl border-2 px-3 py-3 ${flash.tone === 'ok' ? 'border-[var(--st-on)]' : 'border-[var(--st-last)]'}`}
            >
              <span
                aria-hidden
                className={`grid size-12 shrink-0 place-items-center rounded-full text-[length:var(--fs-emphasis)] font-bold text-[var(--surface)] ${flash.tone === 'ok' ? 'bg-[var(--st-on)]' : 'bg-[var(--st-last)]'}`}
              >
                {flash.tone === 'ok' ? '+1' : '!'}
              </span>
              <span className="min-w-0">
                <span className="block font-semibold leading-snug">{flash.title}</span>
                <span className="block text-[length:var(--fs-label)] text-[var(--text-muted)]">{flash.detail}</span>
              </span>
            </div>
          )}
          {!panel && (
            <>
              <LabelPhoto onRead={onLabel} className={LABEL_PHOTO_MAIN} />
              <TypeCode onCode={onCode} />
            </>
          )}
        </div>

        <div className="grid content-start gap-4">
          <div>
            <h2 className="block-title">
              {rows.length ? `${rows.length} wine${rows.length === 1 ? '' : 's'} · ${bottles} bottle${bottles === 1 ? '' : 's'} scanned` : 'Nothing scanned yet'}
            </h2>
            {rows.length > 0 && (
              <ul className="card mt-2 divide-y divide-[var(--surface-edge)] overflow-hidden">
                {rows.map((r) => {
                  const before = stock.get(r.id);
                  return (
                    <li key={r.id} className="flex items-center gap-3 px-4 py-2.5">
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold leading-snug">{r.wine ? wineHitLabel(r.wine) : 'Unknown wine'}</span>
                        <span className="block text-[length:var(--fs-label)] text-[var(--text-muted)]">
                          {before == null ? 'Not counted before' : `In stock now: ${before}`}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        <button type="button" onClick={() => count(r.id, -1)} aria-label={`One less of ${r.wine?.producer ?? 'this wine'}`} className="btn btn-quiet min-h-11 min-w-11 px-0 text-xl">
                          −
                        </button>
                        <span className="w-9 text-center text-[length:var(--fs-emphasis)] font-bold tabular-nums">{r.n}</span>
                        <button type="button" onClick={() => count(r.id, 1)} aria-label={`One more of ${r.wine?.producer ?? 'this wine'}`} className="btn btn-quiet min-h-11 min-w-11 px-0 text-xl">
                          +
                        </button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--surface-edge)] bg-[var(--surface-raised)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex max-w-5xl gap-2">
          <button type="button" disabled={!rows.length} onClick={() => setView('review')} className="btn btn-primary min-h-12 flex-1">
            Check and save{rows.length ? ` (${bottles})` : ''}
          </button>
          {rows.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                if (window.confirm('Throw away this round? Nothing has been saved to Stock yet.')) save(EMPTY);
              }}
              className="btn btn-quiet min-h-12 px-4"
            >
              Throw away
            </button>
          ) : (
            <Link href="/v2/stock" className="btn btn-quiet min-h-12 px-4">
              Back
            </Link>
          )}
        </div>
      </div>
    </main>
  );
}

/**
 * A barcode nobody knows yet: find the wine, save the code on it, count the
 * bottle. Also used after a label photo, with the likely wines on top.
 */
function LinkPanel({
  code,
  title = 'New barcode',
  intro,
  suggestions = [],
  wines,
  busy,
  onPick,
  onSkip,
}: {
  code?: string;
  title?: string;
  intro?: React.ReactNode;
  suggestions?: ScanWine[];
  wines: ScanWine[];
  busy: boolean;
  onPick: (wineId: string) => void;
  onSkip: () => void;
}) {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const found = needle
    ? wines
        .filter((w) => `${w.producer} ${w.name} ${w.vintage ?? ''}`.toLowerCase().includes(needle))
        .sort((a, b) => Number(b.on_menu !== false) - Number(a.on_menu !== false))
        .slice(0, 8)
    : [];
  return (
    <div className="card border-2 border-[var(--st-last)] p-4">
      <h2 className="text-[length:var(--fs-emphasis)] font-semibold">{title}</h2>
      <p className="mt-1 text-[length:var(--fs-label)] text-[var(--text-muted)]">
        {intro ?? (
          <>
            <span className="font-mono">{code}</span> is not on any wine yet. Which wine is it? It is saved on that wine and this bottle is counted.
          </>
        )}
      </p>
      {suggestions.length > 0 && !needle && (
        <ul className="mt-3 grid gap-2">
          {suggestions.map((w) => (
            <li key={w.id}>
              <button type="button" disabled={busy} onClick={() => onPick(w.id)} className="btn btn-quiet min-h-12 w-full justify-start px-4 text-left">
                {wineHitLabel(w)}
                {w.on_menu === false && <span className="ml-2 text-[length:var(--fs-label)] text-[var(--text-muted)]">off the menu</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search a wine…"
        aria-label="Search the wine for this barcode"
        className="field mt-3 min-h-12 w-full"
      />
      {found.length > 0 && (
        <ul className="mt-2 grid gap-2">
          {found.map((w) => (
            <li key={w.id}>
              <button type="button" disabled={busy} onClick={() => onPick(w.id)} className="btn btn-quiet min-h-12 w-full justify-start px-4 text-left">
                {wineHitLabel(w)}
                {w.on_menu === false && <span className="ml-2 text-[length:var(--fs-label)] text-[var(--text-muted)]">off the menu</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {needle && found.length === 0 && <p className="mt-2 text-[var(--text-muted)]">No wine matches.</p>}
      <button type="button" onClick={onSkip} className="btn btn-quiet mt-3 min-h-11 px-4">
        Skip this bottle
      </button>
    </div>
  );
}

/** The last look: what each scanned wine's count becomes. Counts can still be typed over. */
function Review({
  rows,
  busy,
  error,
  onBack,
  onSave,
}: {
  rows: { id: string; n: number; label: string; before: number | null }[];
  busy: boolean;
  error: React.ReactNode;
  onBack: () => void;
  onSave: (rows: { id: string; n: number }[]) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(rows.map((r) => [r.id, String(r.n)])));
  const parsed = rows.map((r) => ({ ...r, value: Number(values[r.id]) }));
  const bad = parsed.some((r) => !Number.isInteger(r.value) || r.value < 0 || values[r.id].trim() === '');
  return (
    <main className="admin-main pb-28">
      <PageHead title="Check and save" intro="Each count below replaces that wine's count in Stock. Wines you did not scan keep theirs." />
      {error}
      <ul className="card mt-4 divide-y divide-[var(--surface-edge)] overflow-hidden">
        {parsed.map((r) => {
          const diff = r.before == null || Number.isNaN(r.value) ? null : r.value - r.before;
          return (
            <li key={r.id} className="flex items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold leading-snug">{r.label}</span>
                <span className="block text-[length:var(--fs-label)] text-[var(--text-muted)]">
                  {r.before == null ? 'Not counted before' : `Was ${r.before}`}
                  {diff === 0 && ' · no change'}
                  {diff != null && diff !== 0 && (
                    <span className={`font-semibold ${diff < 0 ? 'text-[var(--danger)]' : 'text-[var(--st-on)]'}`}> · {diff > 0 ? `+${diff}` : `\u2212${-diff}`}</span>
                  )}
                </span>
              </span>
              <input
                value={values[r.id]}
                onChange={(e) => setValues((v) => ({ ...v, [r.id]: e.target.value }))}
                inputMode="numeric"
                aria-label={`Count of ${r.label}`}
                className="field min-h-11 w-16 shrink-0 text-center text-[length:var(--fs-emphasis)] font-bold tabular-nums"
              />
            </li>
          );
        })}
      </ul>
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--surface-edge)] bg-[var(--surface-raised)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex max-w-5xl gap-2">
          <button
            type="button"
            disabled={busy || bad}
            onClick={() => onSave(parsed.map((r) => ({ id: r.id, n: r.value })))}
            className="btn btn-primary min-h-12 flex-1"
          >
            {busy ? 'Saving…' : `Save ${rows.length} count${rows.length === 1 ? '' : 's'}`}
          </button>
          <button type="button" onClick={onBack} className="btn btn-quiet min-h-12 px-4">
            Keep scanning
          </button>
        </div>
      </div>
    </main>
  );
}

