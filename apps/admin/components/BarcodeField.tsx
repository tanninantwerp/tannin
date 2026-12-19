'use client';

import { useState } from 'react';
import { cleanBarcode, hasBarcode } from '@/lib/barcode';
import { getDb } from '@/lib/supabase';
import { ScanBarcodeDialog, unlockBeep } from './BarcodeScanner';

/**
 * The barcodes of one wine or bar drink: what it carries, a Scan barcode
 * button (the camera) and a box to type one (a torn label, a supplier SKU).
 *
 * `alsoOn` names other items that already carry a code, so a scan that lands
 * on the wrong bottle shows straight away. It is a note, not a refusal: two
 * vintages of one wine share a barcode.
 */
export function BarcodeField({
  codes,
  onAdd,
  onRemove,
  alsoOn,
  itemName,
  secondary = false,
}: {
  codes: readonly string[];
  onAdd: (code: string) => void;
  onRemove: (code: string) => void;
  alsoOn?: (code: string) => string[];
  itemName?: string;
  /** Plain outlined button, for forms where the label photo is the main button (Sacha, 2026-12-19). */
  secondary?: boolean;
}) {
  const [scanning, setScanning] = useState(false);
  const [typed, setTyped] = useState('');

  function add(raw: string) {
    const code = cleanBarcode(raw);
    if (!code || hasBarcode(codes, code)) return;
    onAdd(code);
  }

  return (
    <div className="grid gap-2">
      <span className="text-[length:var(--fs-label)] font-semibold text-[var(--text-muted)]">Barcode</span>
      {codes.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {codes.map((c) => {
            const others = alsoOn?.(c) ?? [];
            return (
              <li key={c} className="grid gap-0.5">
                <span className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-[var(--surface-edge)] pl-3 font-mono tabular-nums">
                  {c}
                  <button
                    type="button"
                    onClick={() => onRemove(c)}
                    aria-label={`Remove barcode ${c}`}
                    className="min-h-11 min-w-11 text-[var(--text-muted)] hover:text-[var(--danger)]"
                  >
                    ×
                  </button>
                </span>
                {others.length > 0 && (
                  <span className="max-w-72 text-[length:var(--fs-label)] text-[var(--st-last)]">Also on {others.join(', ')}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            unlockBeep();
            setScanning(true);
          }}
          className={`btn btn-quiet min-h-12 w-full gap-2 px-5 sm:w-auto ${secondary ? '' : 'border-[var(--accent)] font-semibold text-[var(--accent)]'}`}
        >
          <CameraIcon /> Scan barcode
        </button>
        <span className="flex min-w-0 basis-full gap-2 sm:basis-0 sm:flex-1">
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                add(typed);
                setTyped('');
              }
            }}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="Or type the barcode or SKU"
            aria-label="Type a barcode or SKU"
            className="field min-h-12 w-40 min-w-0 flex-1 tabular-nums"
          />
          <button
            type="button"
            disabled={!typed.trim()}
            onClick={() => {
              add(typed);
              setTyped('');
            }}
            className="btn btn-quiet min-h-12 px-5"
          >
            Add
          </button>
        </span>
      </div>
      {scanning && (
        <ScanBarcodeDialog title="Scan barcode" subtitle={itemName || undefined} onCode={add} onClose={() => setScanning(false)} />
      )}
    </div>
  );
}

export function CameraIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mr-1.5 inline-block align-[-4px]">
      <path d="M3 7h3l2-3h8l2 3h3v13H3z" />
      <circle cx="12" cy="13" r="4" />
    </svg>
  );
}

/**
 * Adds or removes one code on a saved wine or drink (set_barcode in 0067) and
 * returns the list as the database now has it.
 */
export async function saveBarcode(table: 'wines' | 'drinks', id: string, code: string, on = true): Promise<string[]> {
  const { data, error } = await getDb().rpc('set_barcode', { p_table: table, p_id: id, p_code: code, p_on: on });
  if (error) {
    throw new Error(
      /set_barcode|function/i.test(error.message) && /not find|does not exist/i.test(error.message)
        ? 'Barcodes are not switched on yet: run migration 0067 in the Supabase SQL editor first.'
        : error.message.replace(/^.*?ERROR:\s*/i, ''),
    );
  }
  return (data ?? []) as string[];
}
