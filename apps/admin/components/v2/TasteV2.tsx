'use client';

import { useEffect, useMemo, useState } from 'react';
import { cleanVintage } from '@tannin/core';
import { getDb } from '@/lib/supabase';
import { tasteNote } from '@/lib/actions/wine';
import { ScanBarcodeDialog } from '@/components/BarcodeScanner';
import { LABEL_PHOTO_MAIN, LabelPhoto, labelTitle } from '@/components/LabelPhoto';
import { matchLabel } from '@/lib/labelMatch';
import type { LabelFields } from '@/lib/labelScan';
import { noteLines } from '@/lib/tastingNote';
import { euro, glassNote, PageHead } from './ui';

/**
 * Taste (Sacha, 2026-12-08): a selling tool for the floor. Scan a bottle or
 * type its name, then "Get taste note": the note from the wine list when
 * there is one, otherwise an AI note found on the web.
 *
 * Read only, on purpose: nothing here writes to the database. An unknown
 * barcode is not linked to anything and the AI note is not saved.
 */

interface TasteWine {
  key: string;
  /** 'label': not on the list, only what a label photo said. */
  kind: 'bottle' | 'glass' | 'label';
  producer: string;
  name: string;
  vintage: string | null;
  colour: string | null;
  country: string | null;
  region: string | null;
  grapes: string[];
  tasting_note: string | null;
  barcodes: string[];
  price: number | null;
}

type Note = { from: 'list' | 'ai'; text: string } | { from: 'error'; text: string };


function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

function title(w: TasteWine): string {
  return w.name && w.name !== w.producer ? `${w.producer} - ${w.name}` : w.producer;
}

export function TasteV2() {
  const [wines, setWines] = useState<TasteWine[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanned, setScanned] = useState<{ code: string; matches: TasteWine[] } | null>(null);
  const [photo, setPhoto] = useState<{ read: LabelFields; matches: TasteWine[] } | null>(null);
  const [picked, setPicked] = useState<TasteWine | null>(null);

  useEffect(() => {
    const db = getDb();
    void Promise.all([
      db.from('wines').select('*').order('producer'),
      db.from('drinks').select('*, drink_sections!inner(is_wine)').eq('drink_sections.is_wine', true).order('name'),
    ]).then(([w, d]) => {
      const list: TasteWine[] = [];
      for (const r of (w.data ?? []) as Record<string, unknown>[]) {
        if (r.on_menu === false) continue;
        list.push({
          key: `w:${r.id}`,
          kind: 'bottle',
          producer: String(r.producer ?? ''),
          name: String(r.name ?? ''),
          vintage: r.vintage == null ? null : String(r.vintage),
          colour: (r.colour as string | null) ?? null,
          country: (r.country as string | null) ?? null,
          region: (r.region as string | null) ?? null,
          grapes: (r.grapes as string[] | null) ?? [],
          tasting_note: (r.tasting_note as string | null) ?? null,
          barcodes: (r.barcodes as string[] | null) ?? [],
          price: (r.bottle as number | null) ?? null,
        });
      }
      for (const r of (d.data ?? []) as Record<string, unknown>[]) {
        if (r.on_menu === false) continue;
        list.push({
          key: `d:${r.id}`,
          kind: 'glass',
          // Glass wines added before 0064 have only a name ('Producer - Wine').
          producer: String(r.producer || r.name || ''),
          name: r.producer ? String(r.wine_name ?? '') : '',
          vintage: r.vintage == null ? null : String(r.vintage),
          colour: (r.colour as string | null) ?? null,
          country: (r.country as string | null) ?? null,
          region: (r.region as string | null) ?? null,
          grapes: (r.grapes as string[] | null) ?? [],
          tasting_note: (r.tasting_note as string | null) ?? null,
          barcodes: (r.barcodes as string[] | null) ?? [],
          price: (r.price as number | null) ?? null,
        });
      }
      setWines(list);
      setError(w.error?.message ?? null);
      setLoaded(true);
    });
  }, []);

  const results = useMemo(() => {
    const words = fold(q).split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    return wines
      .filter((w) => {
        const hay = fold([w.producer, w.name, w.region, w.country, w.vintage, w.grapes.join(' ')].join(' '));
        return words.every((x) => hay.includes(x));
      })
      .slice(0, 20);
  }, [q, wines]);

  function onLabel(read: LabelFields) {
    const { hits, sure } = matchLabel(read, wines);
    setQ('');
    setScanned(null);
    if (sure) {
      setPhoto(null);
      setPicked(hits[0]);
    } else {
      setPicked(null);
      setPhoto({ read, matches: hits });
    }
  }

  function onCode(code: string) {
    setPhoto(null);
    const c = code.trim();
    const matches = wines.filter((w) => w.barcodes.includes(c));
    setQ('');
    if (matches.length === 1) {
      setScanned(null);
      setPicked(matches[0]);
    } else {
      setPicked(null);
      setScanned({ code: c, matches });
    }
  }

  if (picked) return <TasteCard wine={picked} onBack={() => setPicked(null)} />;

  return (
    <div className="admin-main">
      <PageHead title="Taste" intro="Scan a bottle or type its name, then get its tasting note to help a guest choose." />

      {/* Label photo first: many bottles have no barcode, every bottle has a label (Sacha, 2026-12-19). */}
      <div className="mt-4">
        <LabelPhoto onRead={onLabel} className={LABEL_PHOTO_MAIN} />
      </div>
      <button type="button" onClick={() => setScanning(true)} className="btn btn-quiet mt-2 min-h-12 w-full px-4">
        Scan the barcode or QR code
      </button>

      <label className="mt-4 block">
        <span className="block-title">Or type the wine name</span>
        <input
          type="search"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setScanned(null);
            setPhoto(null);
          }}
          placeholder="Producer, wine, region, grape…"
          className="field mt-2 min-h-12 w-full"
          autoComplete="off"
        />
      </label>

      {error && (
        <p role="alert" className="mt-3 text-[length:var(--fs-body)] text-[var(--danger)]">
          {error}
        </p>
      )}

      {scanned && (
        <div className="mt-4">
          {scanned.matches.length === 0 ? (
            <p className="text-[length:var(--fs-body)] text-[var(--text-muted)]">
              No wine on the list has barcode {scanned.code}. Type the name instead.
            </p>
          ) : (
            <>
              <p className="text-[length:var(--fs-body)] text-[var(--text-muted)]">Barcode {scanned.code} is on more than one wine. Which one?</p>
              <List wines={scanned.matches} onPick={setPicked} />
            </>
          )}
        </div>
      )}

      {photo && (
        <div className="mt-4">
          <p className="text-[length:var(--fs-body)] text-[var(--text-muted)]">
            The label reads <b>{labelTitle(photo.read)}</b>. {photo.matches.length ? 'Which one is it?' : 'It is not on our list.'}
          </p>
          {photo.matches.length > 0 && <List wines={photo.matches} onPick={setPicked} />}
          <button
            type="button"
            onClick={() =>
              setPicked({
                key: 'label',
                kind: 'label',
                producer: photo.read.producer || photo.read.name || '',
                name: photo.read.producer ? (photo.read.name ?? '') : '',
                vintage: cleanVintage(photo.read.vintage) ?? null,
                colour: photo.read.colour ?? null,
                country: photo.read.country ?? null,
                region: photo.read.region ?? null,
                grapes: (photo.read.grapes ?? '').split(',').map((g) => g.trim()).filter(Boolean),
                tasting_note: null,
                barcodes: [],
                price: null,
              })
            }
            className="btn btn-quiet mt-3 min-h-12 w-full px-4"
          >
            {photo.matches.length ? 'None of these: use what the label says' : 'Use what the label says'}
          </button>
        </div>
      )}

      {!scanned && !photo && q.trim() && (
        <div className="mt-4">
          {!loaded ? (
            <p className="text-[length:var(--fs-body)] text-[var(--text-muted)]">Loading…</p>
          ) : results.length === 0 ? (
            <p className="text-[length:var(--fs-body)] text-[var(--text-muted)]">Nothing on the list matches “{q.trim()}”.</p>
          ) : (
            <List wines={results} onPick={setPicked} />
          )}
        </div>
      )}

      {scanning && (
        <ScanBarcodeDialog
          title="Scan the barcode or QR code"
          hint="Point the camera at the barcode or QR code on the label."
          onCode={onCode}
          onClose={() => setScanning(false)}
        />
      )}
    </div>
  );
}

function kindLabel(kind: TasteWine['kind']): string {
  return kind === 'glass' ? 'By the glass' : kind === 'label' ? 'Not on our list' : 'Bottle';
}

function List({ wines, onPick }: { wines: TasteWine[]; onPick: (w: TasteWine) => void }) {
  return (
    <ul className="card divide-y divide-[var(--surface-edge)] overflow-hidden">
      {wines.map((w) => (
        <li key={w.key}>
          <button type="button" onClick={() => onPick(w)} className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[length:var(--fs-emphasis)] font-semibold">{title(w)}</span>
              <span className="block truncate text-[length:var(--fs-label)] text-[var(--text-muted)]">
                {[kindLabel(w.kind), glassNote(w)].filter(Boolean).join(' · ')}
              </span>
            </span>
            <span aria-hidden="true" className="text-[var(--text-muted)]">
              ›
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function TasteCard({ wine, onBack }: { wine: TasteWine; onBack: () => void }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);

  async function get() {
    if (wine.tasting_note?.trim()) return setNote({ from: 'list', text: wine.tasting_note.trim() });
    setBusy(true);
    const { data } = await getDb().auth.getSession();
    const r = await tasteNote(data.session?.access_token ?? '', {
      producer: wine.producer,
      name: wine.name,
      vintage: wine.vintage,
      colour: wine.colour,
      country: wine.country,
      region: wine.region,
      grapes: wine.grapes,
    }).catch(() => ({ ok: false as const, error: 'The AI note failed. Try again.' }));
    setBusy(false);
    setNote(r.ok ? { from: 'ai', text: r.note } : { from: 'error', text: r.error });
  }

  return (
    <div className="admin-main">
      <button type="button" onClick={onBack} className="btn btn-quiet min-h-11 px-4">
        ← Another wine
      </button>
      <h1 className="page-title mt-4">{title(wine)}</h1>
      <p className="mt-1 text-[length:var(--fs-body)] text-[var(--text-muted)]">
        {[kindLabel(wine.kind), wine.colour ? wine.colour[0].toUpperCase() + wine.colour.slice(1) : '', glassNote(wine)]
          .filter(Boolean)
          .join(' · ')}
        {wine.price != null && <> · {euro(wine.price)}</>}
      </p>

      {!note && (
        <button type="button" onClick={get} disabled={busy} className="btn btn-primary mt-5 min-h-14 w-full text-[length:var(--fs-emphasis)]">
          {busy ? 'Looking it up…' : 'Get taste note'}
        </button>
      )}

      {note && note.from !== 'error' && (
        <section className="card mt-5 p-4">
          <h2 className="block-title">{note.from === 'list' ? 'Tasting note from our wine list' : 'AI tasting note, found on the web'}</h2>
          {/* Bullet points, quicker to read out than a paragraph (Sacha, 2026-12-17). */}
          <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 text-[length:var(--fs-emphasis)] leading-relaxed">
            {noteLines(note.text).map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
          {note.from === 'ai' && (
            <p className="mt-3 text-[length:var(--fs-label)] text-[var(--text-muted)]">Only to help a guest. It may be wrong: trust your own taste first.</p>
          )}
        </section>
      )}
      {note?.from === 'error' && (
        <div className="mt-5">
          <p role="alert" className="text-[length:var(--fs-body)] text-[var(--danger)]">
            {note.text}
          </p>
          <button type="button" onClick={get} disabled={busy} className="btn btn-quiet mt-3 min-h-11 px-4">
            {busy ? 'Looking it up…' : 'Try again'}
          </button>
        </div>
      )}
    </div>
  );
}
